//! Stateless keyset cursors and canonical query hashes for batched book
//! views. A cursor is compact JSON `{sort_key, last_book_id, query_hash}`
//! encoded as unpadded base64url, so no server-side cursor state is needed.

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::contracts::{
    BookListField, FilterCondition, FilterExpression, FilterGroup, FilterItem, FilterValueId,
    LibraryBookFilter, LibraryBookQuery,
};

const CURSOR_ERROR: &str = "Cursor does not match query";

#[derive(Serialize, Deserialize)]
struct CursorPayload {
    sort_key: String,
    last_book_id: i32,
    query_hash: String,
}

pub(crate) struct DecodedCursor {
    pub sort_key: String,
    pub last_book_id: i32,
}

pub(crate) fn encode_cursor(sort_key: &str, last_book_id: i32, query_hash: &str) -> String {
    let payload = CursorPayload {
        sort_key: sort_key.to_string(),
        last_book_id,
        query_hash: query_hash.to_string(),
    };
    let json = serde_json::to_vec(&payload).expect("cursor payload serializes");
    URL_SAFE_NO_PAD.encode(json)
}

/// Decodes `raw` and checks its query hash. Any failure is the same
/// user-facing error, so a stale cursor's caller falls back to page 0.
pub(crate) fn decode_cursor(raw: &str, expected_hash: &str) -> Result<DecodedCursor, String> {
    let bytes = URL_SAFE_NO_PAD
        .decode(raw)
        .map_err(|_| CURSOR_ERROR.to_string())?;
    let payload: CursorPayload =
        serde_json::from_slice(&bytes).map_err(|_| CURSOR_ERROR.to_string())?;
    if payload.query_hash != expected_hash {
        return Err(CURSOR_ERROR.to_string());
    }
    Ok(DecodedCursor {
        sort_key: payload.sort_key,
        last_book_id: payload.last_book_id,
    })
}

/// A deterministic hash of a query's canonical filters and sort order,
/// ignoring limit, offset and cursor.
pub(crate) fn query_hash(query: &LibraryBookQuery) -> String {
    let canonical = normalize_query(query);
    let bytes = serde_json::to_vec(&canonical).expect("query filters serialize");
    let digest = Sha256::digest(&bytes);
    let mut out = String::with_capacity(digest.len() * 2);
    for byte in digest {
        out.push_str(&format!("{byte:02x}"));
    }
    out
}

fn normalize_query(query: &LibraryBookQuery) -> LibraryBookQuery {
    let mut out = query.clone();
    out.text = query
        .text
        .as_deref()
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(str::to_string);
    out.author_ids = normalize_text(&query.author_ids);
    out.series_ids = sorted_dedup(query.series_ids.clone());
    out.tag_ids = sorted_dedup(query.tag_ids.clone());
    out.publisher_ids = sorted_dedup(query.publisher_ids.clone());
    out.languages = normalize_codes(&query.languages, false);
    out.formats = normalize_codes(&query.formats, true);
    out.excluded_author_ids = normalize_text(&query.excluded_author_ids);
    out.excluded_series_ids = sorted_dedup(query.excluded_series_ids.clone());
    out.excluded_tag_ids = sorted_dedup(query.excluded_tag_ids.clone());
    out.excluded_publisher_ids = sorted_dedup(query.excluded_publisher_ids.clone());
    out.excluded_languages = normalize_codes(&query.excluded_languages, false);
    out.excluded_formats = normalize_codes(&query.excluded_formats, true);
    out.include_book_ids = normalize_text(&query.include_book_ids);
    out.exclude_book_ids = normalize_text(&query.exclude_book_ids);
    out.source_book_ids = normalize_text(&query.source_book_ids);
    out.source_shelf_id = query
        .source_shelf_id
        .as_deref()
        .map(str::trim)
        .filter(|id| !id.is_empty())
        .map(str::to_string);
    out.draft_source_feeds = {
        let mut feeds: Vec<_> = query
            .draft_source_feeds
            .iter()
            .map(|feed| crate::contracts::SourceFeedRef {
                source: crate::contracts::SourceId(feed.source.0.trim().to_string()),
                feed_id: feed.feed_id.trim().to_string(),
            })
            .filter(|feed| !feed.source.0.is_empty() && !feed.feed_id.is_empty())
            .collect();
        feeds.sort_by(|a, b| {
            a.source
                .0
                .cmp(&b.source.0)
                .then_with(|| a.feed_id.cmp(&b.feed_id))
        });
        feeds.dedup();
        feeds
    };
    out.match_any = normalize_fields(&query.match_any);
    out.empty_fields = normalize_fields(&query.empty_fields);
    out.excluded_empty_fields = normalize_fields(&query.excluded_empty_fields);
    out.narrow = query.narrow.as_ref().map(normalize_filter);
    out.rules = query.rules.as_ref().map(normalize_expression);
    out.limit = None;
    out.offset = 0;
    out
}

fn normalize_filter(filter: &LibraryBookFilter) -> LibraryBookFilter {
    let mut out = filter.clone();
    out.text = filter
        .text
        .as_deref()
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(str::to_string);
    out.author_ids = normalize_text(&filter.author_ids);
    out.series_ids = sorted_dedup(filter.series_ids.clone());
    out.tag_ids = sorted_dedup(filter.tag_ids.clone());
    out.publisher_ids = sorted_dedup(filter.publisher_ids.clone());
    out.languages = normalize_codes(&filter.languages, false);
    out.formats = normalize_codes(&filter.formats, true);
    out.excluded_author_ids = normalize_text(&filter.excluded_author_ids);
    out.excluded_series_ids = sorted_dedup(filter.excluded_series_ids.clone());
    out.excluded_tag_ids = sorted_dedup(filter.excluded_tag_ids.clone());
    out.excluded_publisher_ids = sorted_dedup(filter.excluded_publisher_ids.clone());
    out.excluded_languages = normalize_codes(&filter.excluded_languages, false);
    out.excluded_formats = normalize_codes(&filter.excluded_formats, true);
    out.match_any = normalize_fields(&filter.match_any);
    out.empty_fields = normalize_fields(&filter.empty_fields);
    out.excluded_empty_fields = normalize_fields(&filter.excluded_empty_fields);
    out.rules = filter.rules.as_ref().map(normalize_expression);
    out
}

fn normalize_text(values: &[String]) -> Vec<String> {
    let mut out: Vec<String> = values
        .iter()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .collect();
    out.sort();
    out.dedup();
    out
}

fn normalize_codes(values: &[String], uppercase: bool) -> Vec<String> {
    let mut out: Vec<String> = values
        .iter()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .map(|value| {
            if uppercase {
                value.to_ascii_uppercase()
            } else {
                value.to_ascii_lowercase()
            }
        })
        .collect();
    out.sort();
    out.dedup();
    out
}

fn sorted_dedup<T: Ord>(mut values: Vec<T>) -> Vec<T> {
    values.sort();
    values.dedup();
    values
}

fn field_key(field: BookListField) -> u8 {
    match field {
        BookListField::Authors => 0,
        BookListField::Series => 1,
        BookListField::Tags => 2,
        BookListField::Publishers => 3,
        BookListField::Languages => 4,
        BookListField::Formats => 5,
    }
}

fn normalize_fields(values: &[BookListField]) -> Vec<BookListField> {
    let mut out = values.to_vec();
    out.sort_by_key(|field| field_key(*field));
    out.dedup();
    out
}

fn normalize_value(list: BookListField, value: &FilterValueId) -> FilterValueId {
    match value {
        FilterValueId::Number(id) => FilterValueId::Number(*id),
        FilterValueId::Text(text) => {
            let text = text.trim();
            match list {
                BookListField::Languages => FilterValueId::Text(text.to_ascii_lowercase()),
                BookListField::Formats => FilterValueId::Text(text.to_ascii_uppercase()),
                _ => FilterValueId::Text(text.to_string()),
            }
        }
    }
}

fn value_key(value: &FilterValueId) -> (u8, String) {
    match value {
        FilterValueId::Number(id) => (0, id.to_string()),
        FilterValueId::Text(text) => (1, text.clone()),
    }
}

fn normalize_expression(expression: &FilterExpression) -> FilterExpression {
    let mut items: Vec<FilterItem> = expression.items.iter().map(normalize_item).collect();
    sort_items(&mut items);
    FilterExpression {
        match_: expression.match_,
        items,
    }
}

fn normalize_group(group: &FilterGroup) -> FilterGroup {
    let mut items: Vec<FilterItem> = group.items.iter().map(normalize_item).collect();
    sort_items(&mut items);
    FilterGroup {
        match_: group.match_,
        items,
    }
}

fn sort_items(items: &mut Vec<FilterItem>) {
    items.sort_by_key(|item| serde_json::to_string(item).expect("filter item serializes"));
    let mut last = None;
    items.retain(|item| {
        let key = serde_json::to_string(item).expect("filter item serializes");
        if last.as_ref() == Some(&key) {
            false
        } else {
            last = Some(key);
            true
        }
    });
}

fn normalize_item(item: &FilterItem) -> FilterItem {
    match item {
        FilterItem::Condition(condition) => FilterItem::Condition(match condition {
            FilterCondition::List {
                list,
                operator,
                values,
                none,
            } => {
                let mut values: Vec<FilterValueId> = values
                    .iter()
                    .map(|value| normalize_value(*list, value))
                    .collect();
                values.sort_by_key(value_key);
                values.dedup();
                FilterCondition::List {
                    list: *list,
                    operator: *operator,
                    values,
                    none: *none,
                }
            }
            FilterCondition::ReadState { state } => FilterCondition::ReadState { state: *state },
            FilterCondition::Sequence { sequence } => FilterCondition::Sequence {
                sequence: *sequence,
            },
        }),
        FilterItem::Group(group) => FilterItem::Group(normalize_group(group)),
    }
}
