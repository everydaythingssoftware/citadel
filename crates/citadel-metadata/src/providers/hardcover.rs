use std::{collections::HashSet, time::Duration};

use citadel_core::contracts::sources::{
    Capability, Feed, FeedEntry, FeedKind, FeedRef, Identifier, IdentifierKind, ReadingStatus,
};
use citadel_core::http::HttpResponse;
use serde::Deserialize;
use serde_json::json;

use crate::error::{MetadataError, MetadataErrorKind};
use crate::http::{self, Http};
use crate::model::{
    normalize_genre_candidates, pick_preferred_isbn, BookMetadata, GenreCandidate, MetadataProvider,
};

// ---------------------------------------------------------------------------
// Private GraphQL response types (serde deserialization)
// ---------------------------------------------------------------------------

/// Hardcover returns IDs as either strings or integers.
struct FlexibleId(Option<String>);

impl<'de> Deserialize<'de> for FlexibleId {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = serde_json::Value::deserialize(deserializer)?;
        let id = match &value {
            serde_json::Value::String(s) => {
                let trimmed = s.trim();
                (!trimmed.is_empty()).then(|| trimmed.to_string())
            }
            serde_json::Value::Number(n) => n.as_i64().map(|n| n.to_string()),
            _ => None,
        };
        Ok(FlexibleId(id))
    }
}

/// Hardcover returns images as either a string URL or `{"url": "..."}`.
struct FlexibleImage(Option<String>);

impl<'de> Deserialize<'de> for FlexibleImage {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = serde_json::Value::deserialize(deserializer)?;
        let url = match &value {
            serde_json::Value::String(s) => Some(s.clone()),
            serde_json::Value::Object(obj) => {
                obj.get("url").and_then(|u| u.as_str()).map(String::from)
            }
            serde_json::Value::Array(items) => items.iter().find_map(|item| {
                item.as_object()
                    .and_then(|obj| obj.get("url"))
                    .and_then(|u| u.as_str())
                    .map(String::from)
            }),
            _ => None,
        };
        Ok(FlexibleImage(url))
    }
}

#[derive(Deserialize)]
struct GqlAuthor {
    name: String,
}

#[derive(Deserialize)]
struct GqlContribution {
    author: GqlAuthor,
}

#[derive(Deserialize)]
struct GqlBookDocument {
    id: FlexibleId,
    title: Option<String>,
    description: Option<String>,
    image: Option<FlexibleImage>,
    #[serde(default)]
    isbns: Vec<String>,
    release_year: Option<i32>,
    slug: Option<String>,
    #[serde(default)]
    contributions: Vec<GqlContribution>,
    #[serde(default)]
    genres: Vec<String>,
}

#[derive(Deserialize)]
struct GqlSearchHit {
    document: GqlBookDocument,
}

#[derive(Deserialize)]
struct GqlSearchResults {
    hits: Vec<GqlSearchHit>,
}

#[derive(Deserialize)]
struct GqlSearchData {
    #[allow(dead_code)]
    ids: Vec<serde_json::Value>,
    results: GqlSearchResults,
}

// ---------------------------------------------------------------------------
// Private helpers
// ---------------------------------------------------------------------------

pub const API_URL: &str = "https://api.hardcover.app/v1/graphql";
const TIMEOUT: Duration = Duration::from_secs(10);

/// Normalize an API key into a Bearer authorization header value.
fn make_auth_header(api_key: &str) -> String {
    if api_key.starts_with("Bearer ") {
        api_key.to_string()
    } else {
        format!("Bearer {}", api_key)
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct RateLimits {
    pub remaining: Option<u32>,
    pub reset: Option<i64>,
    pub daily_remaining: Option<u32>,
    pub daily_reset: Option<i64>,
    pub window_wait: Option<Duration>,
    pub retry_after: Option<Duration>,
}

impl RateLimits {
    fn from_response(response: &HttpResponse) -> Self {
        Self {
            remaining: response
                .header("x-ratelimit-remaining")
                .and_then(|value| value.trim().parse().ok()),
            reset: response
                .header("x-ratelimit-reset")
                .and_then(|value| value.trim().parse().ok()),
            daily_remaining: response
                .header("x-ratelimit-daily-remaining")
                .and_then(|value| value.trim().parse().ok()),
            daily_reset: response
                .header("x-ratelimit-daily-reset")
                .and_then(|value| value.trim().parse().ok()),
            window_wait: response
                .header("ratelimit")
                .and_then(parse_ratelimit_header),
            retry_after: response
                .header("retry-after")
                .and_then(|value| value.trim().parse::<u64>().ok())
                .map(Duration::from_secs),
        }
    }

    pub(crate) fn suggested_wait(&self, now_unix: i64) -> Option<Duration> {
        let mut waits: Vec<Duration> = Vec::new();
        if let Some(wait) = self.retry_after {
            waits.push(wait);
        }
        if let Some(wait) = self.window_wait {
            waits.push(wait);
        }
        if self.remaining == Some(0) {
            if let Some(reset) = self.reset {
                let delta = reset.saturating_sub(now_unix);
                if delta > 0 {
                    waits.push(Duration::from_secs(delta as u64));
                }
            }
        }
        if self.daily_remaining == Some(0) {
            if let Some(reset) = self.daily_reset {
                let delta = reset.saturating_sub(now_unix);
                if delta > 0 {
                    waits.push(Duration::from_secs(delta as u64));
                }
            }
        }
        waits.into_iter().filter(|wait| !wait.is_zero()).max()
    }
}

fn parse_ratelimit_header(value: &str) -> Option<Duration> {
    let mut waits = Vec::new();
    for segment in value.split(',') {
        let mut remaining = None;
        let mut reset = None;
        for part in segment.split(';') {
            let part = part.trim();
            if let Some(value) = part.strip_prefix("r=") {
                remaining = value.parse::<u32>().ok();
            } else if let Some(value) = part.strip_prefix("t=") {
                reset = value.parse::<u64>().ok();
            }
        }
        if remaining == Some(0) {
            if let Some(seconds) = reset.filter(|seconds| *seconds > 0) {
                waits.push(Duration::from_secs(seconds));
            }
        }
    }
    waits.into_iter().max()
}

pub(crate) async fn execute_query(
    http: &Http,
    api_url: &str,
    api_key: &str,
    body: &serde_json::Value,
) -> Result<(serde_json::Value, RateLimits), MetadataError> {
    let response = http
        .send(
            http.post_json(api_url, TIMEOUT, body)
                .header("authorization", make_auth_header(api_key)),
        )
        .await
        .map_err(|error| match error.kind {
            MetadataErrorKind::Upstream => {
                MetadataError::upstream(format!("Hardcover: {}", error.message))
            }
            MetadataErrorKind::Unauthorized => MetadataError::unauthorized(
                "Hardcover rejected the API key — check it in settings.",
            ),
            _ => error,
        })?;

    let limits = RateLimits::from_response(&response);
    let body = http::text(response).await?;
    log::debug!("Hardcover API: body_len={}", body.len());

    let json: serde_json::Value = serde_json::from_str(&body)
        .map_err(|e| MetadataError::upstream(format!("Failed to parse response: {}", e)))?;

    if let Some(error) = json
        .get("errors")
        .and_then(|errors| errors.as_array())
        .and_then(|errors| errors.first())
    {
        let message = error
            .get("message")
            .and_then(|m| m.as_str())
            .unwrap_or("Unknown error");
        let code = error
            .pointer("/extensions/code")
            .and_then(|code| code.as_str())
            .unwrap_or_default();
        log::warn!("Hardcover GraphQL error: {} ({})", message, code);
        return Err(if is_credential_error(code, message) {
            MetadataError::unauthorized("Hardcover rejected the API key — check it in settings.")
        } else {
            MetadataError::upstream(format!("API error: {}", message))
        });
    }

    let data = json
        .get("data")
        .cloned()
        .ok_or_else(|| MetadataError::upstream("No data in GraphQL response"))?;
    Ok((data, limits))
}

/// POST a GraphQL query with the user's key, check for GraphQL errors, and
/// return the `data` field.
async fn execute_graphql(
    http: &Http,
    api_url: &str,
    api_key: &str,
    body: serde_json::Value,
) -> Result<serde_json::Value, MetadataError> {
    execute_query(http, api_url, api_key, &body)
        .await
        .map(|(data, _)| data)
}

/// Hasura reports a bad or expired token as a GraphQL error, not a 401.
fn is_credential_error(code: &str, message: &str) -> bool {
    matches!(code, "invalid-jwt" | "invalid-headers" | "access-denied")
        || message.to_ascii_lowercase().contains("jwt")
        || message.contains("Authorization")
}

fn parse_search_data(data: &serde_json::Value) -> Result<GqlSearchData, MetadataError> {
    let search = data
        .get("search")
        .ok_or_else(|| MetadataError::upstream("No search data in response"))?;
    serde_json::from_value(search.clone())
        .map_err(|e| MetadataError::upstream(format!("Failed to parse search results: {}", e)))
}

fn document_to_metadata(doc: GqlBookDocument) -> BookMetadata {
    BookMetadata {
        provider: MetadataProvider::Hardcover,
        provider_id: doc.id.0.unwrap_or_default(),
        identifier_label: MetadataProvider::Hardcover.identifier_label().to_string(),
        title: doc.title.unwrap_or_default(),
        subtitle: None,
        authors: doc
            .contributions
            .into_iter()
            .map(|c| c.author.name)
            .collect(),
        isbn: pick_preferred_isbn(&doc.isbns),
        release_year: doc.release_year,
        description: doc.description,
        image_url: doc.image.and_then(|i| i.0),
        cover_id: None,
        publisher: None,
        subjects: Vec::new(),
        genre_candidates: normalize_genre_candidates(doc.genres.into_iter().map(|name| {
            GenreCandidate {
                name,
                source: "hardcover:genre".to_string(),
                vocabulary: Some("hardcover".to_string()),
            }
        })),
        language_code: None,
        slug: doc.slug,
    }
}

async fn run_search(
    http: &Http,
    api_url: &str,
    api_key: &str,
    query: &str,
) -> Result<Vec<BookMetadata>, MetadataError> {
    let graphql_query = r#"
        query SearchBooks($query: String!) {
            search(query: $query, query_type: BOOK) { ids results }
        }
    "#;

    let data = execute_graphql(
        http,
        api_url,
        api_key,
        json!({ "query": graphql_query, "variables": { "query": query } }),
    )
    .await?;
    let search = parse_search_data(&data)?;

    Ok(search
        .results
        .hits
        .into_iter()
        .map(|hit| document_to_metadata(hit.document))
        .collect())
}

// ---------------------------------------------------------------------------
// Provider entry points
// ---------------------------------------------------------------------------

pub async fn search(
    http: &Http,
    api_url: &str,
    api_key: &str,
    query: &str,
) -> Result<Vec<BookMetadata>, MetadataError> {
    run_search(http, api_url, api_key, query).await
}

pub async fn search_by_isbn(
    http: &Http,
    api_url: &str,
    api_key: &str,
    isbn: &str,
) -> Result<Vec<BookMetadata>, MetadataError> {
    run_search(http, api_url, api_key, isbn).await
}

/// Validate an API key by querying the authenticated `me` field. Returns the
/// account's username when Hardcover reports one.
pub async fn test(
    http: &Http,
    api_url: &str,
    api_key: &str,
) -> Result<Option<String>, MetadataError> {
    let query = r#"query { me { id username } }"#;
    let data = execute_graphql(http, api_url, api_key, json!({ "query": query })).await?;
    parse_me(&data)
}

/// `me` is a one-row list in Hardcover's Hasura schema; accept an object too.
fn parse_me(data: &serde_json::Value) -> Result<Option<String>, MetadataError> {
    parse_account(data).map(|account| account.username)
}

pub const SOURCE_ID: &str = citadel_core::sources::HARDCOVER_SOURCE_ID;
pub const CAPABILITIES: &[Capability] = citadel_core::sources::HARDCOVER_CAPABILITIES;
pub const LISTS_PAGE_SIZE: usize = 100;
pub const MAX_FEED_PAGE_SIZE: usize = 1000;
pub const DEFAULT_FEED_PAGE_SIZE: usize = 1000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct FeedFetchOptions {
    /// Fetch ISBNs and ASINs of every edition of each book, not only the
    /// reader's selected edition.
    pub all_editions: bool,
    /// Rows per request, clamped to Hardcover's documented caps.
    pub page_size: usize,
}

impl Default for FeedFetchOptions {
    fn default() -> Self {
        Self {
            all_editions: true,
            page_size: DEFAULT_FEED_PAGE_SIZE,
        }
    }
}

impl FeedFetchOptions {
    pub fn effective_page_size(self) -> usize {
        let page_size = if self.page_size == 0 {
            DEFAULT_FEED_PAGE_SIZE
        } else {
            self.page_size
        };
        page_size.clamp(1, MAX_FEED_PAGE_SIZE)
    }
}

const ACCOUNT_AND_STATUSES_QUERY: &str = r#"
    query HardcoverAccountAndStatuses {
        me { id username }
        user_book_statuses(order_by: {id: asc}) { id slug status }
    }
"#;

const ME_QUERY: &str = r#"
    query HardcoverMe {
        me { id }
    }
"#;

const LISTS_QUERY: &str = r#"
    query HardcoverLists($userId: Int!, $limit: Int!, $offset: Int!) {
        lists(
            where: {user_id: {_eq: $userId}}
            order_by: [{id: asc}]
            limit: $limit
            offset: $offset
        ) {
            id
            name
            books_count
            slug
            updated_at
        }
    }
"#;

const STATUS_ENTRIES_QUERY: &str = r#"
    query HardcoverStatusEntries($userId: Int!, $statusId: Int!, $limit: Int!, $offset: Int!) {
        user_books(
            where: {user_id: {_eq: $userId}, status_id: {_eq: $statusId}}
            order_by: [{id: asc}]
            limit: $limit
            offset: $offset
        ) {
            id
            edition_id
            date_added
            created_at
            book {
                id
                title
                slug
                contributions { author { name } }
                book_mappings(where: {platform: {name: {_in: ["goodreads", "openlibrary"]}}}) {
                    external_id
                    platform { name }
                }
                __EDITIONS__
            }
            edition { id isbn_10 isbn_13 asin }
        }
    }
"#;

const LIST_ENTRIES_QUERY: &str = r#"
    query HardcoverListEntries($listId: Int!, $limit: Int!, $offset: Int!) {
        list_books(
            where: {list_id: {_eq: $listId}}
            order_by: [{position: asc}, {id: asc}]
            limit: $limit
            offset: $offset
        ) {
            id
            edition_id
            position
            date_added
            created_at
            book {
                id
                title
                slug
                contributions { author { name } }
                book_mappings(where: {platform: {name: {_in: ["goodreads", "openlibrary"]}}}) {
                    external_id
                    platform { name }
                }
                __EDITIONS__
            }
            edition { id isbn_10 isbn_13 asin }
        }
    }
"#;

fn entries_query(template: &str, all_editions: bool) -> String {
    let editions = if all_editions {
        "editions { id isbn_10 isbn_13 asin }"
    } else {
        ""
    };
    template.replace("__EDITIONS__", editions)
}

pub(crate) fn me_body() -> serde_json::Value {
    json!({ "query": ME_QUERY })
}

pub(crate) fn account_and_statuses_body() -> serde_json::Value {
    json!({ "query": ACCOUNT_AND_STATUSES_QUERY })
}

pub(crate) fn lists_body(user_id: i32, limit: i32, offset: i32) -> serde_json::Value {
    json!({
        "query": LISTS_QUERY,
        "variables": { "userId": user_id, "limit": limit, "offset": offset }
    })
}

pub(crate) fn status_entries_body(
    user_id: i32,
    status_id: i32,
    limit: i32,
    offset: i32,
    all_editions: bool,
) -> serde_json::Value {
    json!({
        "query": entries_query(STATUS_ENTRIES_QUERY, all_editions),
        "variables": {
            "userId": user_id,
            "statusId": status_id,
            "limit": limit,
            "offset": offset
        }
    })
}

pub(crate) fn list_entries_body(
    list_id: i32,
    limit: i32,
    offset: i32,
    all_editions: bool,
) -> serde_json::Value {
    json!({
        "query": entries_query(LIST_ENTRIES_QUERY, all_editions),
        "variables": { "listId": list_id, "limit": limit, "offset": offset }
    })
}

#[derive(Debug, Clone)]
pub(crate) struct HardcoverAccount {
    pub id: i32,
    pub username: Option<String>,
}

#[derive(Deserialize)]
struct GqlMeRow {
    id: i32,
    username: Option<String>,
}

#[derive(Deserialize)]
struct GqlStatusRow {
    id: i32,
    slug: String,
    #[serde(rename = "status")]
    _status: String,
}

#[derive(Deserialize)]
struct GqlListRow {
    id: i32,
    name: String,
    books_count: Option<i32>,
    slug: Option<String>,
    updated_at: Option<String>,
}

#[derive(Deserialize)]
struct GqlEntryAuthor {
    name: Option<String>,
}

#[derive(Deserialize)]
struct GqlEntryContribution {
    author: Option<GqlEntryAuthor>,
}

#[derive(Deserialize)]
struct GqlMapping {
    external_id: Option<String>,
    platform: Option<GqlPlatform>,
}

#[derive(Deserialize)]
struct GqlPlatform {
    name: Option<String>,
}

#[derive(Deserialize)]
struct GqlEdition {
    id: Option<i32>,
    isbn_10: Option<String>,
    isbn_13: Option<String>,
    asin: Option<String>,
}

#[derive(Deserialize)]
struct GqlBook {
    id: i32,
    title: Option<String>,
    slug: Option<String>,
    #[serde(default)]
    contributions: Vec<GqlEntryContribution>,
    #[serde(default)]
    book_mappings: Vec<GqlMapping>,
    #[serde(default)]
    editions: Vec<GqlEdition>,
}

#[derive(Deserialize)]
struct GqlUserBookRow {
    id: i32,
    edition_id: Option<i32>,
    date_added: Option<String>,
    created_at: Option<String>,
    book: Option<GqlBook>,
    edition: Option<GqlEdition>,
}

#[derive(Deserialize)]
struct GqlListBookRow {
    id: i32,
    edition_id: Option<i32>,
    position: Option<i32>,
    date_added: Option<String>,
    created_at: Option<String>,
    book: Option<GqlBook>,
    edition: Option<GqlEdition>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum FeedTarget {
    Status(i32),
    List(i32),
}

pub(crate) fn feed_target(feed: &FeedRef) -> Result<FeedTarget, MetadataError> {
    match feed.kind {
        FeedKind::ReadingStatus(_) => feed
            .id
            .strip_prefix("status:")
            .and_then(|id| id.parse::<i32>().ok())
            .map(FeedTarget::Status),
        FeedKind::List => feed
            .id
            .strip_prefix("list:")
            .and_then(|id| id.parse::<i32>().ok())
            .map(FeedTarget::List),
    }
    .ok_or_else(|| MetadataError::invalid(format!("Invalid Hardcover feed id: {}", feed.id)))
}

pub(crate) fn parse_account(data: &serde_json::Value) -> Result<HardcoverAccount, MetadataError> {
    let me = data
        .get("me")
        .ok_or_else(|| MetadataError::upstream("Invalid API response format"))?;
    let account = match me {
        serde_json::Value::Array(rows) => rows.first(),
        serde_json::Value::Object(_) => Some(me),
        _ => None,
    }
    .ok_or_else(|| {
        MetadataError::unauthorized("Hardcover rejected the API key — check it in settings.")
    })?;
    let row: GqlMeRow = serde_json::from_value(account.clone())
        .map_err(|e| MetadataError::upstream(format!("Failed to parse me: {e}")))?;
    Ok(HardcoverAccount {
        id: row.id,
        username: row
            .username
            .map(|username| username.trim().to_string())
            .filter(|username| !username.is_empty()),
    })
}

fn clean_value(value: Option<String>) -> Option<String> {
    value
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}

fn reading_status_from_slug(slug: &str) -> Option<ReadingStatus> {
    match slug.trim().to_ascii_lowercase().as_str() {
        "want-to-read" => Some(ReadingStatus::WantToRead),
        "currently-reading" => Some(ReadingStatus::CurrentlyReading),
        "read" => Some(ReadingStatus::Read),
        "paused" => Some(ReadingStatus::Paused),
        "did-not-finish" => Some(ReadingStatus::DidNotFinish),
        "ignored" => Some(ReadingStatus::Ignored),
        _ => None,
    }
}

fn reading_status_from_id(id: i32) -> Option<ReadingStatus> {
    match id {
        1 => Some(ReadingStatus::WantToRead),
        2 => Some(ReadingStatus::CurrentlyReading),
        3 => Some(ReadingStatus::Read),
        4 => Some(ReadingStatus::Paused),
        5 => Some(ReadingStatus::DidNotFinish),
        6 => Some(ReadingStatus::Ignored),
        _ => None,
    }
}

fn reading_status_name(status: ReadingStatus) -> &'static str {
    match status {
        ReadingStatus::WantToRead => "Want to read",
        ReadingStatus::CurrentlyReading => "Currently reading",
        ReadingStatus::Read => "Read",
        ReadingStatus::Paused => "Paused",
        ReadingStatus::DidNotFinish => "Did not finish",
        ReadingStatus::Ignored => "Ignored",
    }
}

fn status_feed(row: GqlStatusRow, username: Option<&str>) -> Option<Feed> {
    let reading_status =
        reading_status_from_slug(&row.slug).or_else(|| reading_status_from_id(row.id))?;
    let slug = row.slug.trim();
    let web_url = username.map(|username| {
        format!(
            "https://hardcover.app/@{username}/books/{}",
            slug.trim_end_matches('/')
        )
    });
    Some(Feed {
        id: format!("status:{}", row.id),
        name: reading_status_name(reading_status).to_string(),
        kind: FeedKind::ReadingStatus(reading_status),
        entry_count: None,
        updated_at: None,
        web_url,
    })
}

fn list_feed(row: GqlListRow, username: Option<&str>) -> Feed {
    let slug = clean_value(row.slug);
    let web_url = username.and_then(|username| {
        slug.as_ref()
            .map(|slug| format!("https://hardcover.app/@{username}/lists/{slug}"))
    });
    Feed {
        id: format!("list:{}", row.id),
        name: row.name,
        kind: FeedKind::List,
        entry_count: row.books_count.and_then(|count| u32::try_from(count).ok()),
        updated_at: clean_value(row.updated_at),
        web_url,
    }
}

pub(crate) fn parse_account_and_statuses(
    data: &serde_json::Value,
) -> Result<(HardcoverAccount, Vec<Feed>), MetadataError> {
    let account = parse_account(data)?;
    let status_rows: Vec<GqlStatusRow> = serde_json::from_value(
        data.get("user_book_statuses")
            .cloned()
            .ok_or_else(|| MetadataError::upstream("No status data in response"))?,
    )
    .map_err(|e| MetadataError::upstream(format!("Failed to parse statuses: {e}")))?;
    let feeds = status_rows
        .into_iter()
        .filter_map(|row| status_feed(row, account.username.as_deref()))
        .collect();
    Ok((account, feeds))
}

pub(crate) fn parse_lists(
    data: &serde_json::Value,
    username: Option<&str>,
) -> Result<Vec<Feed>, MetadataError> {
    let rows: Vec<GqlListRow> = serde_json::from_value(
        data.get("lists")
            .cloned()
            .ok_or_else(|| MetadataError::upstream("No lists in response"))?,
    )
    .map_err(|e| MetadataError::upstream(format!("Failed to parse lists: {e}")))?;
    Ok(rows
        .into_iter()
        .map(|row| list_feed(row, username))
        .collect())
}

fn push_identifier(
    identifiers: &mut Vec<Identifier>,
    seen: &mut HashSet<(IdentifierKind, String)>,
    kind: IdentifierKind,
    value: Option<&str>,
) {
    let Some(value) = value.map(str::trim).filter(|value| !value.is_empty()) else {
        return;
    };
    if seen.insert((kind, value.to_string())) {
        identifiers.push(Identifier {
            kind,
            value: value.to_string(),
        });
    }
}

#[allow(clippy::too_many_arguments)]
fn entry_from_parts(
    entry_id: i32,
    position: Option<i64>,
    date_added: Option<String>,
    created_at: Option<String>,
    book: GqlBook,
    edition: Option<GqlEdition>,
    edition_id: Option<i32>,
    all_editions: bool,
) -> FeedEntry {
    let GqlBook {
        id: book_id,
        title,
        slug,
        contributions,
        book_mappings,
        editions,
    } = book;
    let slug = clean_value(slug);
    let title = title.unwrap_or_default();
    let authors = contributions
        .into_iter()
        .filter_map(|contribution| contribution.author.and_then(|author| author.name))
        .map(|name| name.trim().to_string())
        .filter(|name| !name.is_empty())
        .collect();

    let mut identifiers = Vec::new();
    let mut seen = HashSet::new();
    let book_id_value = book_id.to_string();
    push_identifier(
        &mut identifiers,
        &mut seen,
        IdentifierKind::HardcoverId,
        Some(&book_id_value),
    );
    push_identifier(
        &mut identifiers,
        &mut seen,
        IdentifierKind::HardcoverSlug,
        slug.as_deref(),
    );
    if let Some(id) = edition
        .as_ref()
        .and_then(|edition| edition.id)
        .or(edition_id)
    {
        push_identifier(
            &mut identifiers,
            &mut seen,
            IdentifierKind::HardcoverEditionId,
            Some(&id.to_string()),
        );
    }
    if let Some(edition) = &edition {
        push_identifier(
            &mut identifiers,
            &mut seen,
            IdentifierKind::Isbn,
            edition.isbn_10.as_deref(),
        );
        push_identifier(
            &mut identifiers,
            &mut seen,
            IdentifierKind::Isbn,
            edition.isbn_13.as_deref(),
        );
        push_identifier(
            &mut identifiers,
            &mut seen,
            IdentifierKind::Asin,
            edition.asin.as_deref(),
        );
    }
    if all_editions {
        for edition in &editions {
            push_identifier(
                &mut identifiers,
                &mut seen,
                IdentifierKind::Isbn,
                edition.isbn_10.as_deref(),
            );
            push_identifier(
                &mut identifiers,
                &mut seen,
                IdentifierKind::Isbn,
                edition.isbn_13.as_deref(),
            );
            push_identifier(
                &mut identifiers,
                &mut seen,
                IdentifierKind::Asin,
                edition.asin.as_deref(),
            );
        }
    }
    for mapping in book_mappings {
        let platform = mapping
            .platform
            .and_then(|platform| platform.name)
            .unwrap_or_default();
        let external_id = mapping.external_id.as_deref();
        match platform.trim().to_ascii_lowercase().as_str() {
            "goodreads" => push_identifier(
                &mut identifiers,
                &mut seen,
                IdentifierKind::Goodreads,
                external_id,
            ),
            "openlibrary" => push_identifier(
                &mut identifiers,
                &mut seen,
                IdentifierKind::OpenLibrary,
                external_id,
            ),
            _ => {}
        }
    }

    FeedEntry {
        id: entry_id.to_string(),
        title,
        authors,
        identifiers,
        added_at: clean_value(date_added).or_else(|| clean_value(created_at)),
        position,
        web_url: slug.map(|slug| format!("https://hardcover.app/books/{slug}")),
    }
}

pub(crate) fn parse_status_entries(
    data: &serde_json::Value,
    all_editions: bool,
) -> Result<Vec<FeedEntry>, MetadataError> {
    let rows: Vec<GqlUserBookRow> = serde_json::from_value(
        data.get("user_books")
            .cloned()
            .ok_or_else(|| MetadataError::upstream("No user_books in response"))?,
    )
    .map_err(|e| MetadataError::upstream(format!("Failed to parse user_books: {e}")))?;
    Ok(rows
        .into_iter()
        .filter_map(|row| {
            let book = row.book?;
            Some(entry_from_parts(
                row.id,
                None,
                row.date_added,
                row.created_at,
                book,
                row.edition,
                row.edition_id,
                all_editions,
            ))
        })
        .collect())
}

pub(crate) fn parse_list_entries(
    data: &serde_json::Value,
    all_editions: bool,
) -> Result<Vec<FeedEntry>, MetadataError> {
    let rows: Vec<GqlListBookRow> = serde_json::from_value(
        data.get("list_books")
            .cloned()
            .ok_or_else(|| MetadataError::upstream("No list_books in response"))?,
    )
    .map_err(|e| MetadataError::upstream(format!("Failed to parse list_books: {e}")))?;
    Ok(rows
        .into_iter()
        .filter_map(|row| {
            let book = row.book?;
            Some(entry_from_parts(
                row.id,
                row.position.map(i64::from),
                row.date_added,
                row.created_at,
                book,
                row.edition,
                row.edition_id,
                all_editions,
            ))
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn search_fixture_maps_to_metadata() {
        let data: serde_json::Value =
            serde_json::from_str(include_str!("../../fixtures/hardcover_search_dune.json"))
                .unwrap();
        let search = parse_search_data(&data["data"]).unwrap();
        let books: Vec<_> = search
            .results
            .hits
            .into_iter()
            .map(|hit| document_to_metadata(hit.document))
            .collect();
        assert_eq!(books.len(), 2);
        let dune = &books[0];
        assert_eq!(dune.provider_id, "312460");
        assert_eq!(dune.title, "Dune");
        assert_eq!(dune.authors, ["Frank Herbert"]);
        assert_eq!(dune.isbn.as_deref(), Some("9780441172719"));
        assert_eq!(dune.release_year, Some(1965));
        assert_eq!(dune.slug.as_deref(), Some("dune"));
        assert_eq!(
            dune.image_url.as_deref(),
            Some("https://assets.hardcover.app/edition/30405274/d41d8cd98f00b204e9800998ecf8427e.jpeg")
        );
        assert_eq!(books[1].image_url, None);
    }

    #[test]
    fn me_reports_the_account_or_rejects_an_empty_list() {
        assert_eq!(
            parse_me(&serde_json::json!({"me": [{"id": 1, "username": "reader"}]})).unwrap(),
            Some("reader".to_string())
        );
        assert_eq!(
            parse_me(&serde_json::json!({"me": {"id": 1, "username": "reader"}})).unwrap(),
            Some("reader".to_string())
        );
        assert_eq!(
            parse_me(&serde_json::json!({"me": []})).unwrap_err().kind,
            crate::MetadataErrorKind::Unauthorized
        );
    }

    fn top_level_field_count(query: &str) -> usize {
        let Some(start) = query.find('{') else {
            return 0;
        };
        let mut depth = 0i32;
        let mut parens = 0i32;
        let mut fields = Vec::new();
        let mut identifier = String::new();
        let flush = |identifier: &mut String, depth: i32, parens: i32, fields: &mut Vec<String>| {
            if !identifier.is_empty() {
                if depth == 1 && parens == 0 {
                    fields.push(identifier.clone());
                }
                identifier.clear();
            }
        };
        for ch in query[start..].chars() {
            match ch {
                '{' => {
                    flush(&mut identifier, depth, parens, &mut fields);
                    depth += 1;
                }
                '}' => {
                    flush(&mut identifier, depth, parens, &mut fields);
                    depth -= 1;
                }
                '(' => {
                    flush(&mut identifier, depth, parens, &mut fields);
                    parens += 1;
                }
                ')' => {
                    flush(&mut identifier, depth, parens, &mut fields);
                    parens -= 1;
                }
                c if c.is_ascii_alphanumeric() || c == '_' => identifier.push(c),
                _ => flush(&mut identifier, depth, parens, &mut fields),
            }
        }
        fields.len()
    }

    #[test]
    fn every_feed_query_has_at_most_five_top_level_fields() {
        for query in [
            ACCOUNT_AND_STATUSES_QUERY.to_string(),
            ME_QUERY.to_string(),
            LISTS_QUERY.to_string(),
            entries_query(STATUS_ENTRIES_QUERY, false),
            entries_query(STATUS_ENTRIES_QUERY, true),
            entries_query(LIST_ENTRIES_QUERY, false),
            entries_query(LIST_ENTRIES_QUERY, true),
        ] {
            assert!(top_level_field_count(&query) <= 5, "{query}");
        }
        assert_eq!(top_level_field_count(ACCOUNT_AND_STATUSES_QUERY), 2);
        assert_eq!(
            top_level_field_count(&entries_query(STATUS_ENTRIES_QUERY, true)),
            1
        );
        assert!(entries_query(STATUS_ENTRIES_QUERY, true)
            .contains("editions { id isbn_10 isbn_13 asin }"));
        assert!(!entries_query(STATUS_ENTRIES_QUERY, false).contains("editions {"));
    }

    #[test]
    fn hasura_token_errors_are_credential_errors() {
        assert!(is_credential_error("invalid-jwt", "Could not verify JWT"));
        assert!(is_credential_error("", "Malformed Authorization header"));
        assert!(!is_credential_error("validation-failed", "field not found"));
    }

    #[test]
    fn search_document_genres_are_normalized_with_provenance() {
        let document: GqlBookDocument = serde_json::from_value(serde_json::json!({
            "id": 42,
            "title": "Book",
            "genres": [" Science   Fiction ", "science fiction", "Fantasy"]
        }))
        .unwrap();
        let metadata = document_to_metadata(document);
        let names: Vec<_> = metadata
            .genre_candidates
            .iter()
            .map(|genre| genre.name.as_str())
            .collect();
        assert_eq!(names, ["Science Fiction", "Fantasy"]);
        assert!(metadata
            .genre_candidates
            .iter()
            .all(|genre| genre.source == "hardcover:genre"));
    }
}
