//! Per-user, per-library shelves and their hand-picked include/exclude book ids.
use std::collections::{BTreeSet, HashMap, HashSet};

use diesel::{prelude::*, sqlite::SqliteConnection};
use sha2::{Digest, Sha256};

use super::{
    libraries::known_library,
    schema::{libraries, shelf_books, shelf_defaults, shelves},
    unix_now, CitadelStore, Result, StoreError,
};
use crate::contracts::{FilterExpression, ShelfSortOrder};

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ShelfRecord {
    pub id: String,
    pub library_id: String,
    pub name: String,
    pub position: i32,
    pub rules_json: String,
    pub query: String,
    pub sort_order: String,
    pub hide_read: bool,
    pub include_book_ids: Vec<String>,
    pub exclude_book_ids: Vec<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Clone, Debug)]
pub struct NewShelfRecord {
    pub id: Option<String>,
    pub name: String,
    pub rules_json: String,
    pub query: String,
    pub sort_order: String,
    pub hide_read: bool,
    pub include_book_ids: Vec<String>,
    pub exclude_book_ids: Vec<String>,
}

#[derive(Clone, Debug)]
pub struct ShelfUpdateRecord {
    pub name: String,
    pub rules_json: String,
    pub query: String,
    pub sort_order: String,
    pub hide_read: bool,
    pub include_book_ids: Vec<String>,
    pub exclude_book_ids: Vec<String>,
}

#[derive(Clone, Debug)]
pub struct LegacyShelfRecord {
    pub id: String,
    pub name: String,
    pub library_id: Option<String>,
    pub rules_json: String,
    pub query: String,
    pub sort_order: String,
    pub hide_read: bool,
    pub include_book_ids: Vec<String>,
    pub exclude_book_ids: Vec<String>,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SkippedLegacyShelfRecord {
    pub id: String,
    pub name: String,
    pub library_id: Option<String>,
}

#[derive(Clone, Debug)]
pub struct LegacyShelfImportRecords {
    pub imported: Vec<ShelfRecord>,
    pub skipped: Vec<SkippedLegacyShelfRecord>,
}

type ShelfRow = (
    String,
    String,
    String,
    String,
    i32,
    String,
    String,
    String,
    bool,
    i64,
    i64,
);

fn record_from_row(row: ShelfRow) -> ShelfRecord {
    let (
        id,
        _user_id,
        library_id,
        name,
        position,
        rules_json,
        query,
        sort_order,
        hide_read,
        created_at,
        updated_at,
    ) = row;
    ShelfRecord {
        id,
        library_id,
        name,
        position,
        rules_json,
        query,
        sort_order,
        hide_read,
        include_book_ids: Vec::new(),
        exclude_book_ids: Vec::new(),
        created_at,
        updated_at,
    }
}

fn validate_id(id: &str) -> Result<String> {
    let id = id.trim();
    if id.is_empty() {
        return Err(StoreError::Invalid("Shelf ID cannot be empty.".into()));
    }
    if id.chars().any(char::is_control) {
        return Err(StoreError::Invalid(
            "Shelf IDs can't contain control characters.".into(),
        ));
    }
    Ok(id.to_string())
}

fn validate_name(name: &str) -> Result<String> {
    let name = name.trim();
    if name.is_empty() {
        return Err(StoreError::Invalid("Shelf name cannot be empty".into()));
    }
    if name.chars().any(char::is_control) {
        return Err(StoreError::Invalid(
            "Shelf names can't contain control characters.".into(),
        ));
    }
    Ok(name.to_string())
}

fn validate_rules(rules_json: &str) -> Result<()> {
    let expression: FilterExpression = serde_json::from_str(rules_json)
        .map_err(|error| StoreError::Invalid(format!("Invalid shelf rules: {error}")))?;
    crate::library::validate_filter_expression(&expression)
        .map_err(|error| StoreError::Invalid(error.message))
}

fn validate_sort_order(sort_order: &str) -> Result<String> {
    ShelfSortOrder::parse(sort_order)
        .map(|sort| sort.as_str().to_string())
        .ok_or_else(|| StoreError::Invalid(format!("Unknown shelf sort order '{sort_order}'.")))
}

fn clean_book_ids(ids: &[String]) -> Result<Vec<String>> {
    let mut clean = BTreeSet::new();
    for id in ids {
        if id.trim().is_empty() {
            return Err(StoreError::Invalid("Book IDs can't be empty.".into()));
        }
        clean.insert(id.clone());
    }
    Ok(clean.into_iter().collect())
}

fn validate_members(
    include_book_ids: &[String],
    exclude_book_ids: &[String],
) -> Result<(Vec<String>, Vec<String>)> {
    let include = clean_book_ids(include_book_ids)?;
    let exclude = clean_book_ids(exclude_book_ids)?;
    let excluded: HashSet<&str> = exclude.iter().map(String::as_str).collect();
    if let Some(book_id) = include
        .iter()
        .find(|book_id| excluded.contains(book_id.as_str()))
    {
        return Err(StoreError::Invalid(format!(
            "Book '{book_id}' can't be both included and excluded."
        )));
    }
    Ok((include, exclude))
}

fn write_error(error: diesel::result::Error, name: &str) -> StoreError {
    match error {
        diesel::result::Error::DatabaseError(
            diesel::result::DatabaseErrorKind::UniqueViolation,
            _,
        ) => StoreError::Conflict(format!("A shelf named “{name}” already exists.")),
        diesel::result::Error::DatabaseError(
            diesel::result::DatabaseErrorKind::ForeignKeyViolation,
            _,
        ) => StoreError::NotFound("Shelf owner or library does not exist.".into()),
        error => error.into(),
    }
}

fn ensure_name_free(
    connection: &mut SqliteConnection,
    user_id: &str,
    library_id: &str,
    name: &str,
    except_id: Option<&str>,
) -> Result<()> {
    let rows: Vec<(String, String)> = shelves::table
        .filter(shelves::user_id.eq(user_id))
        .filter(shelves::library_id.eq(library_id))
        .select((shelves::id, shelves::name))
        .load(connection)?;
    let lowered = name.to_lowercase();
    if rows
        .iter()
        .any(|(id, other)| except_id != Some(id.as_str()) && other.to_lowercase() == lowered)
    {
        return Err(StoreError::Conflict(format!(
            "A shelf named “{name}” already exists."
        )));
    }
    Ok(())
}

fn next_position(
    connection: &mut SqliteConnection,
    user_id: &str,
    library_id: &str,
) -> Result<i32> {
    let max: Option<i32> = shelves::table
        .filter(shelves::user_id.eq(user_id))
        .filter(shelves::library_id.eq(library_id))
        .select(diesel::dsl::max(shelves::position))
        .first(connection)?;
    Ok(max.map_or(0, |max| max + 1))
}

fn books_for(
    connection: &mut SqliteConnection,
    shelf_id: &str,
) -> Result<(Vec<String>, Vec<String>)> {
    let rows: Vec<(String, String)> = shelf_books::table
        .filter(shelf_books::shelf_id.eq(shelf_id))
        .order(shelf_books::book_id)
        .select((shelf_books::book_id, shelf_books::kind))
        .load(connection)?;
    let mut include = Vec::new();
    let mut exclude = Vec::new();
    for (book_id, kind) in rows {
        match kind.as_str() {
            "include" => include.push(book_id),
            "exclude" => exclude.push(book_id),
            other => {
                return Err(StoreError::Storage(format!(
                    "citadel.db: unknown shelf book kind '{other}'"
                )))
            }
        }
    }
    Ok((include, exclude))
}

fn load_shelf(
    connection: &mut SqliteConnection,
    user_id: &str,
    shelf_id: &str,
) -> Result<ShelfRecord> {
    let row = shelves::table
        .filter(shelves::id.eq(shelf_id))
        .filter(shelves::user_id.eq(user_id))
        .select(shelves::all_columns)
        .first::<ShelfRow>(connection)
        .optional()?
        .ok_or_else(|| StoreError::NotFound(format!("No shelf with ID '{shelf_id}'.")))?;
    let mut record = record_from_row(row);
    let (include, exclude) = books_for(connection, &record.id)?;
    record.include_book_ids = include;
    record.exclude_book_ids = exclude;
    Ok(record)
}

fn replace_books(
    connection: &mut SqliteConnection,
    shelf_id: &str,
    include: &[String],
    exclude: &[String],
) -> Result<()> {
    diesel::delete(shelf_books::table.filter(shelf_books::shelf_id.eq(shelf_id)))
        .execute(connection)?;
    for (kind, ids) in [("include", include), ("exclude", exclude)] {
        for book_id in ids {
            diesel::insert_into(shelf_books::table)
                .values((
                    shelf_books::shelf_id.eq(shelf_id),
                    shelf_books::book_id.eq(book_id),
                    shelf_books::kind.eq(kind),
                ))
                .execute(connection)?;
        }
    }
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn insert_shelf(
    connection: &mut SqliteConnection,
    id: &str,
    user_id: &str,
    library_id: &str,
    name: &str,
    position: i32,
    rules_json: &str,
    query: &str,
    sort_order: &str,
    hide_read: bool,
    now: i64,
) -> Result<()> {
    diesel::insert_into(shelves::table)
        .values((
            shelves::id.eq(id),
            shelves::user_id.eq(user_id),
            shelves::library_id.eq(library_id),
            shelves::name.eq(name),
            shelves::position.eq(position),
            shelves::rules_json.eq(rules_json),
            shelves::query.eq(query),
            shelves::sort_order.eq(sort_order),
            shelves::hide_read.eq(hide_read),
            shelves::created_at.eq(now),
            shelves::updated_at.eq(now),
        ))
        .execute(connection)
        .map_err(|error| write_error(error, name))?;
    Ok(())
}

fn compact_positions(
    connection: &mut SqliteConnection,
    user_id: &str,
    library_id: &str,
) -> Result<()> {
    let ids: Vec<String> = shelves::table
        .filter(shelves::user_id.eq(user_id))
        .filter(shelves::library_id.eq(library_id))
        .order((shelves::position, shelves::created_at))
        .select(shelves::id)
        .load(connection)?;
    for (index, id) in ids.into_iter().enumerate() {
        let position = i32::try_from(index).unwrap_or(i32::MAX);
        diesel::update(shelves::table.filter(shelves::id.eq(&id)))
            .set(shelves::position.eq(position))
            .execute(connection)?;
    }
    Ok(())
}

fn mark_default_settled(
    connection: &mut SqliteConnection,
    user_id: &str,
    library_id: &str,
    now: i64,
) -> Result<()> {
    diesel::insert_into(shelf_defaults::table)
        .values((
            shelf_defaults::user_id.eq(user_id),
            shelf_defaults::library_id.eq(library_id),
            shelf_defaults::created_at.eq(now),
        ))
        .on_conflict_do_nothing()
        .execute(connection)?;
    Ok(())
}

fn default_settled(
    connection: &mut SqliteConnection,
    user_id: &str,
    library_id: &str,
) -> Result<bool> {
    Ok(diesel::select(diesel::dsl::exists(
        shelf_defaults::table
            .filter(shelf_defaults::user_id.eq(user_id))
            .filter(shelf_defaults::library_id.eq(library_id)),
    ))
    .get_result(connection)?)
}

fn library_has_shelves(
    connection: &mut SqliteConnection,
    user_id: &str,
    library_id: &str,
) -> Result<bool> {
    Ok(diesel::select(diesel::dsl::exists(
        shelves::table
            .filter(shelves::user_id.eq(user_id))
            .filter(shelves::library_id.eq(library_id)),
    ))
    .get_result(connection)?)
}

fn copy_shelf_id(original_id: &str, library_id: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(b"citadel/shelf-copy/v1\0");
    hasher.update(original_id.as_bytes());
    hasher.update(b"\0");
    hasher.update(library_id.as_bytes());
    let digest = hasher.finalize();
    let mut bytes = [0u8; 16];
    bytes.copy_from_slice(&digest[..16]);
    bytes[6] = (bytes[6] & 0x0f) | 0x50;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    uuid::Uuid::from_bytes(bytes).to_string()
}

impl CitadelStore {
    pub fn list_shelves(&self, user_id: &str, library_id: &str) -> Result<Vec<ShelfRecord>> {
        let mut connection = self.connection();
        let rows: Vec<ShelfRow> = shelves::table
            .filter(shelves::user_id.eq(user_id))
            .filter(shelves::library_id.eq(library_id))
            .order((shelves::position, shelves::created_at))
            .select(shelves::all_columns)
            .load(&mut *connection)?;
        let ids: Vec<String> = rows.iter().map(|row| row.0.clone()).collect();
        let mut books: HashMap<String, (Vec<String>, Vec<String>)> = HashMap::new();
        if !ids.is_empty() {
            let book_rows: Vec<(String, String, String)> = shelf_books::table
                .filter(shelf_books::shelf_id.eq_any(&ids))
                .order((shelf_books::shelf_id, shelf_books::book_id))
                .select((
                    shelf_books::shelf_id,
                    shelf_books::book_id,
                    shelf_books::kind,
                ))
                .load(&mut *connection)?;
            for (shelf_id, book_id, kind) in book_rows {
                let entry = books.entry(shelf_id).or_default();
                match kind.as_str() {
                    "include" => entry.0.push(book_id),
                    "exclude" => entry.1.push(book_id),
                    other => {
                        return Err(StoreError::Storage(format!(
                            "citadel.db: unknown shelf book kind '{other}'"
                        )))
                    }
                }
            }
        }
        Ok(rows
            .into_iter()
            .map(|row| {
                let mut record = record_from_row(row);
                if let Some((include, exclude)) = books.remove(&record.id) {
                    record.include_book_ids = include;
                    record.exclude_book_ids = exclude;
                }
                record
            })
            .collect())
    }

    pub fn get_shelf(&self, user_id: &str, shelf_id: &str) -> Result<ShelfRecord> {
        load_shelf(&mut self.connection(), user_id, shelf_id)
    }

    pub fn create_shelf(
        &self,
        user_id: &str,
        library_id: &str,
        input: NewShelfRecord,
    ) -> Result<ShelfRecord> {
        let name = validate_name(&input.name)?;
        validate_rules(&input.rules_json)?;
        let sort_order = validate_sort_order(&input.sort_order)?;
        let (include, exclude) =
            validate_members(&input.include_book_ids, &input.exclude_book_ids)?;
        let id = match input.id {
            Some(id) => validate_id(&id)?,
            None => uuid::Uuid::new_v4().to_string(),
        };
        let mut connection = self.connection();
        connection.immediate_transaction(|connection| {
            known_library(connection, library_id)?;
            let id_taken: bool = diesel::select(diesel::dsl::exists(
                shelves::table.filter(shelves::id.eq(&id)),
            ))
            .get_result(connection)?;
            if id_taken {
                return Err(StoreError::Conflict(format!(
                    "A shelf with ID '{id}' already exists."
                )));
            }
            ensure_name_free(connection, user_id, library_id, &name, None)?;
            let position = next_position(connection, user_id, library_id)?;
            let now = unix_now();
            insert_shelf(
                connection,
                &id,
                user_id,
                library_id,
                &name,
                position,
                &input.rules_json,
                &input.query,
                &sort_order,
                input.hide_read,
                now,
            )?;
            replace_books(connection, &id, &include, &exclude)?;
            mark_default_settled(connection, user_id, library_id, now)?;
            load_shelf(connection, user_id, &id)
        })
    }

    /// Creates a reader's default shelf for a library the first time the
    /// reader has no shelves there and no default has been settled yet.
    /// Returns `None` when shelves already exist or the default was settled,
    /// so deleting every shelf later never recreates it.
    pub fn ensure_default_shelf(
        &self,
        user_id: &str,
        library_id: &str,
        input: NewShelfRecord,
    ) -> Result<Option<ShelfRecord>> {
        let name = validate_name(&input.name)?;
        validate_rules(&input.rules_json)?;
        let sort_order = validate_sort_order(&input.sort_order)?;
        let (include, exclude) =
            validate_members(&input.include_book_ids, &input.exclude_book_ids)?;
        let id = match input.id {
            Some(id) => validate_id(&id)?,
            None => uuid::Uuid::new_v4().to_string(),
        };
        let mut connection = self.connection();
        connection.immediate_transaction(|connection| {
            known_library(connection, library_id)?;
            if default_settled(connection, user_id, library_id)? {
                return Ok(None);
            }
            let now = unix_now();
            if library_has_shelves(connection, user_id, library_id)? {
                mark_default_settled(connection, user_id, library_id, now)?;
                return Ok(None);
            }
            let id_taken: bool = diesel::select(diesel::dsl::exists(
                shelves::table.filter(shelves::id.eq(&id)),
            ))
            .get_result(connection)?;
            if id_taken {
                return Err(StoreError::Conflict(format!(
                    "A shelf with ID '{id}' already exists."
                )));
            }
            ensure_name_free(connection, user_id, library_id, &name, None)?;
            let position = next_position(connection, user_id, library_id)?;
            insert_shelf(
                connection,
                &id,
                user_id,
                library_id,
                &name,
                position,
                &input.rules_json,
                &input.query,
                &sort_order,
                input.hide_read,
                now,
            )?;
            replace_books(connection, &id, &include, &exclude)?;
            mark_default_settled(connection, user_id, library_id, now)?;
            Ok(Some(load_shelf(connection, user_id, &id)?))
        })
    }

    pub fn update_shelf(
        &self,
        user_id: &str,
        shelf_id: &str,
        input: ShelfUpdateRecord,
    ) -> Result<ShelfRecord> {
        let name = validate_name(&input.name)?;
        validate_rules(&input.rules_json)?;
        let sort_order = validate_sort_order(&input.sort_order)?;
        let (include, exclude) =
            validate_members(&input.include_book_ids, &input.exclude_book_ids)?;
        let mut connection = self.connection();
        connection.immediate_transaction(|connection| {
            let existing = load_shelf(connection, user_id, shelf_id)?;
            ensure_name_free(
                connection,
                user_id,
                &existing.library_id,
                &name,
                Some(shelf_id),
            )?;
            let now = unix_now();
            diesel::update(
                shelves::table
                    .filter(shelves::id.eq(shelf_id))
                    .filter(shelves::user_id.eq(user_id)),
            )
            .set((
                shelves::name.eq(&name),
                shelves::rules_json.eq(&input.rules_json),
                shelves::query.eq(&input.query),
                shelves::sort_order.eq(&sort_order),
                shelves::hide_read.eq(input.hide_read),
                shelves::updated_at.eq(now),
            ))
            .execute(connection)
            .map_err(|error| write_error(error, &name))?;
            replace_books(connection, shelf_id, &include, &exclude)?;
            load_shelf(connection, user_id, shelf_id)
        })
    }

    pub fn rename_shelf(&self, user_id: &str, shelf_id: &str, name: &str) -> Result<ShelfRecord> {
        let name = validate_name(name)?;
        let mut connection = self.connection();
        connection.immediate_transaction(|connection| {
            let existing = load_shelf(connection, user_id, shelf_id)?;
            ensure_name_free(
                connection,
                user_id,
                &existing.library_id,
                &name,
                Some(shelf_id),
            )?;
            diesel::update(
                shelves::table
                    .filter(shelves::id.eq(shelf_id))
                    .filter(shelves::user_id.eq(user_id)),
            )
            .set((shelves::name.eq(&name), shelves::updated_at.eq(unix_now())))
            .execute(connection)
            .map_err(|error| write_error(error, &name))?;
            load_shelf(connection, user_id, shelf_id)
        })
    }

    pub fn delete_shelf(&self, user_id: &str, shelf_id: &str) -> Result<()> {
        let mut connection = self.connection();
        connection.immediate_transaction(|connection| {
            let existing = load_shelf(connection, user_id, shelf_id)?;
            diesel::delete(
                shelves::table
                    .filter(shelves::id.eq(shelf_id))
                    .filter(shelves::user_id.eq(user_id)),
            )
            .execute(connection)?;
            super::sources::cleanup_orphan_snapshots(connection, user_id)?;
            compact_positions(connection, user_id, &existing.library_id)
        })
    }

    pub fn reorder_shelves(
        &self,
        user_id: &str,
        library_id: &str,
        ordered_ids: &[String],
    ) -> Result<()> {
        let mut connection = self.connection();
        connection.immediate_transaction(|connection| {
            known_library(connection, library_id)?;
            let existing: Vec<String> = shelves::table
                .filter(shelves::user_id.eq(user_id))
                .filter(shelves::library_id.eq(library_id))
                .order((shelves::position, shelves::created_at))
                .select(shelves::id)
                .load(connection)?;
            let existing_set: HashSet<&str> = existing.iter().map(String::as_str).collect();
            let ordered_set: HashSet<&str> = ordered_ids.iter().map(String::as_str).collect();
            if ordered_ids.len() != existing.len()
                || ordered_set.len() != ordered_ids.len()
                || ordered_set != existing_set
            {
                return Err(StoreError::Invalid(
                    "The new order must list every shelf in this library once.".into(),
                ));
            }
            for (index, id) in ordered_ids.iter().enumerate() {
                let position = i32::try_from(index).unwrap_or(i32::MAX);
                diesel::update(
                    shelves::table
                        .filter(shelves::id.eq(id))
                        .filter(shelves::user_id.eq(user_id)),
                )
                .set(shelves::position.eq(position))
                .execute(connection)?;
            }
            Ok(())
        })
    }

    pub fn import_legacy_shelves(
        &self,
        user_id: &str,
        legacy_shelves: Vec<LegacyShelfRecord>,
    ) -> Result<LegacyShelfImportRecords> {
        let mut connection = self.connection();
        connection.immediate_transaction(|connection| {
            let library_ids: Vec<String> = libraries::table
                .order((libraries::created_at, libraries::id))
                .select(libraries::id)
                .load(connection)?;
            let mut imported = Vec::new();
            let mut skipped = Vec::new();
            for legacy in legacy_shelves {
                let targets: Vec<&str> = match &legacy.library_id {
                    Some(library_id) => {
                        if library_ids.iter().any(|id| id == library_id) {
                            vec![library_id.as_str()]
                        } else {
                            skipped.push(SkippedLegacyShelfRecord {
                                id: legacy.id,
                                name: legacy.name,
                                library_id: Some(library_id.clone()),
                            });
                            continue;
                        }
                    }
                    None if library_ids.is_empty() => {
                        skipped.push(SkippedLegacyShelfRecord {
                            id: legacy.id,
                            name: legacy.name,
                            library_id: None,
                        });
                        continue;
                    }
                    None => library_ids.iter().map(String::as_str).collect(),
                };
                let name = validate_name(&legacy.name)?;
                validate_rules(&legacy.rules_json)?;
                let sort_order = validate_sort_order(&legacy.sort_order)?;
                let (include, exclude) =
                    validate_members(&legacy.include_book_ids, &legacy.exclude_book_ids)?;
                let original_id = validate_id(&legacy.id)?;
                for (index, library_id) in targets.iter().enumerate() {
                    let target_id = if index == 0 {
                        original_id.clone()
                    } else {
                        copy_shelf_id(&original_id, library_id)
                    };
                    let existing: Option<(String, String)> = shelves::table
                        .filter(shelves::id.eq(&target_id))
                        .select((shelves::user_id, shelves::library_id))
                        .first(connection)
                        .optional()?;
                    if let Some((owner, existing_library)) = existing {
                        if owner == user_id && existing_library == *library_id {
                            imported.push(load_shelf(connection, user_id, &target_id)?);
                            continue;
                        }
                        return Err(StoreError::Conflict(format!(
                            "A shelf with ID '{target_id}' already exists."
                        )));
                    }
                    ensure_name_free(connection, user_id, library_id, &name, None)?;
                    let position = next_position(connection, user_id, library_id)?;
                    let now = unix_now();
                    insert_shelf(
                        connection,
                        &target_id,
                        user_id,
                        library_id,
                        &name,
                        position,
                        &legacy.rules_json,
                        &legacy.query,
                        &sort_order,
                        legacy.hide_read,
                        now,
                    )?;
                    replace_books(connection, &target_id, &include, &exclude)?;
                    mark_default_settled(connection, user_id, library_id, now)?;
                    imported.push(load_shelf(connection, user_id, &target_id)?);
                }
                for library_id in &targets {
                    mark_default_settled(connection, user_id, library_id, unix_now())?;
                }
            }
            Ok(LegacyShelfImportRecords { imported, skipped })
        })
    }
}

#[cfg(test)]
mod tests {
    use super::super::test_support::{store, LIBRARY_ID};
    use super::*;

    fn shelf(name: &str) -> NewShelfRecord {
        NewShelfRecord {
            id: None,
            name: name.into(),
            rules_json: r#"{"match":"All","items":[]}"#.into(),
            query: String::new(),
            sort_order: "authorAz".into(),
            hide_read: false,
            include_book_ids: Vec::new(),
            exclude_book_ids: Vec::new(),
        }
    }

    fn legacy(id: &str, name: &str, library_id: Option<&str>) -> LegacyShelfRecord {
        LegacyShelfRecord {
            id: id.into(),
            name: name.into(),
            library_id: library_id.map(Into::into),
            rules_json: r#"{"match":"All","items":[]}"#.into(),
            query: String::new(),
            sort_order: "authorAz".into(),
            hide_read: false,
            include_book_ids: Vec::new(),
            exclude_book_ids: Vec::new(),
        }
    }

    #[test]
    fn validation_trims_names_checks_rules_and_keeps_members_disjoint() {
        let (_directory, store, _library) = store();
        let alice = store.create_user("alice", "alice-password").unwrap();
        let mut input = shelf("  Reading  ");
        input.include_book_ids = vec!["b".into(), "a".into(), "a".into()];
        input.exclude_book_ids = vec!["c".into()];
        let created = store.create_shelf(&alice.id, LIBRARY_ID, input).unwrap();
        assert_eq!(created.name, "Reading");
        assert_eq!(created.include_book_ids, ["a", "b"]);
        assert_eq!(created.exclude_book_ids, ["c"]);
        assert_eq!(created.position, 0);

        assert!(matches!(
            store.create_shelf(&alice.id, LIBRARY_ID, shelf("   ")),
            Err(StoreError::Invalid(_))
        ));
        let mut bad_rules = shelf("Bad rules");
        bad_rules.rules_json = "not json".into();
        assert!(matches!(
            store.create_shelf(&alice.id, LIBRARY_ID, bad_rules),
            Err(StoreError::Invalid(_))
        ));
        let mut nested = shelf("Nested");
        nested.rules_json = r#"{
            "match":"All",
            "items":[{"kind":"Group","match":"Any","items":[
                {"kind":"Group","match":"All","items":[]}
            ]}]
        }"#
        .into();
        assert!(matches!(
            store.create_shelf(&alice.id, LIBRARY_ID, nested),
            Err(StoreError::Invalid(_))
        ));
        let mut overlap = shelf("Overlap");
        overlap.include_book_ids = vec!["1".into()];
        overlap.exclude_book_ids = vec!["1".into()];
        assert!(matches!(
            store.create_shelf(&alice.id, LIBRARY_ID, overlap),
            Err(StoreError::Invalid(_))
        ));
        assert_eq!(store.list_shelves(&alice.id, LIBRARY_ID).unwrap().len(), 1);
    }

    #[test]
    fn names_are_unique_ignoring_unicode_case_and_ids_are_preserved() {
        let (_directory, store, _library) = store();
        let alice = store.create_user("alice", "alice-password").unwrap();
        let bob = store.create_user("bob", "bob-password").unwrap();
        store
            .create_shelf(&alice.id, LIBRARY_ID, shelf("Reading"))
            .unwrap();
        assert!(matches!(
            store.create_shelf(&alice.id, LIBRARY_ID, shelf("reading")),
            Err(StoreError::Conflict(_))
        ));
        store
            .create_shelf(&alice.id, LIBRARY_ID, shelf("Été"))
            .unwrap();
        assert!(matches!(
            store.create_shelf(&alice.id, LIBRARY_ID, shelf("été")),
            Err(StoreError::Conflict(_))
        ));
        store
            .create_shelf(&bob.id, LIBRARY_ID, shelf("Reading"))
            .unwrap();
        let mut with_id = shelf("Kept");
        with_id.id = Some("legacy-id".into());
        let created = store.create_shelf(&alice.id, LIBRARY_ID, with_id).unwrap();
        assert_eq!(created.id, "legacy-id");
        let mut duplicate_id = shelf("Other");
        duplicate_id.id = Some("legacy-id".into());
        assert!(matches!(
            store.create_shelf(&alice.id, LIBRARY_ID, duplicate_id),
            Err(StoreError::Conflict(_))
        ));
    }

    #[test]
    fn update_and_rename_replace_atomically() {
        let (_directory, store, _library) = store();
        let alice = store.create_user("alice", "alice-password").unwrap();
        let created = store
            .create_shelf(&alice.id, LIBRARY_ID, {
                let mut input = shelf("First");
                input.include_book_ids = vec!["1".into()];
                input
            })
            .unwrap();
        store
            .create_shelf(&alice.id, LIBRARY_ID, shelf("Second"))
            .unwrap();

        let updated = store
            .update_shelf(
                &alice.id,
                &created.id,
                ShelfUpdateRecord {
                    name: "Renamed".into(),
                    rules_json: r#"{"match":"Any","items":[{"kind":"Condition","field":"ReadState","state":"Read"}]}"#.into(),
                    query: "dune".into(),
                    sort_order: "nameAz".into(),
                    hide_read: true,
                    include_book_ids: vec!["2".into()],
                    exclude_book_ids: vec!["3".into()],
                },
            )
            .unwrap();
        assert_eq!(updated.name, "Renamed");
        assert_eq!(updated.query, "dune");
        assert_eq!(updated.sort_order, "nameAz");
        assert!(updated.hide_read);
        assert_eq!(updated.include_book_ids, ["2"]);
        assert_eq!(updated.exclude_book_ids, ["3"]);
        assert_eq!(
            updated.rules_json,
            r#"{"match":"Any","items":[{"kind":"Condition","field":"ReadState","state":"Read"}]}"#
        );

        let failed = store.update_shelf(
            &alice.id,
            &created.id,
            ShelfUpdateRecord {
                name: "Second".into(),
                rules_json: r#"{"match":"All","items":[]}"#.into(),
                query: String::new(),
                sort_order: "authorAz".into(),
                hide_read: false,
                include_book_ids: vec!["9".into()],
                exclude_book_ids: vec!["9".into()],
            },
        );
        assert!(matches!(failed, Err(StoreError::Invalid(_))));
        let unchanged = store.get_shelf(&alice.id, &created.id).unwrap();
        assert_eq!(unchanged.name, "Renamed");
        assert_eq!(unchanged.include_book_ids, ["2"]);
        assert_eq!(unchanged.exclude_book_ids, ["3"]);

        let renamed = store.rename_shelf(&alice.id, &created.id, "Fresh").unwrap();
        assert_eq!(renamed.name, "Fresh");
        assert_eq!(
            store
                .rename_shelf(&alice.id, &created.id, "second")
                .unwrap_err(),
            StoreError::Conflict("A shelf named “second” already exists.".into())
        );
    }

    #[test]
    fn deleting_a_user_or_library_cascades_to_shelves_and_books() {
        let (directory, store, _library) = store();
        let alice = store.create_user("alice", "alice-password").unwrap();
        let mut input = shelf("Keep");
        input.include_book_ids = vec!["1".into()];
        store.create_shelf(&alice.id, LIBRARY_ID, input).unwrap();
        store.remove_user("alice").unwrap();
        let shelf_count: i64 = shelves::table
            .count()
            .get_result(&mut *store.connection())
            .unwrap();
        let book_count: i64 = shelf_books::table
            .count()
            .get_result(&mut *store.connection())
            .unwrap();
        assert_eq!((shelf_count, book_count), (0, 0));

        let bob = store.create_user("bob", "bob-password").unwrap();
        let second_folder = directory.path().join("second");
        std::fs::create_dir(&second_folder).unwrap();
        let second = store
            .register_library("second-uuid", &second_folder, None)
            .unwrap();
        let mut in_library = shelf("In library");
        in_library.include_book_ids = vec!["1".into()];
        store.create_shelf(&bob.id, LIBRARY_ID, in_library).unwrap();
        store
            .create_shelf(&bob.id, &second.id, shelf("In second"))
            .unwrap();
        store.remove_library(LIBRARY_ID).unwrap();
        let listed = store.list_shelves(&bob.id, &second.id).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].name, "In second");
        let remaining: Vec<(String, String)> = shelves::table
            .select((shelves::library_id, shelves::name))
            .load(&mut *store.connection())
            .unwrap();
        assert_eq!(remaining, vec![(second.id, "In second".to_string())]);
        let book_count: i64 = shelf_books::table
            .count()
            .get_result(&mut *store.connection())
            .unwrap();
        assert_eq!(book_count, 0);
    }

    #[test]
    fn positions_stay_dense_after_reorder_delete_and_create() {
        let (_directory, store, _library) = store();
        let alice = store.create_user("alice", "alice-password").unwrap();
        let a = store
            .create_shelf(&alice.id, LIBRARY_ID, shelf("A"))
            .unwrap();
        let b = store
            .create_shelf(&alice.id, LIBRARY_ID, shelf("B"))
            .unwrap();
        let c = store
            .create_shelf(&alice.id, LIBRARY_ID, shelf("C"))
            .unwrap();
        assert_eq!(
            store
                .list_shelves(&alice.id, LIBRARY_ID)
                .unwrap()
                .iter()
                .map(|shelf| (shelf.name.clone(), shelf.position))
                .collect::<Vec<_>>(),
            [("A".into(), 0), ("B".into(), 1), ("C".into(), 2)]
        );
        store
            .reorder_shelves(
                &alice.id,
                LIBRARY_ID,
                &[c.id.clone(), a.id.clone(), b.id.clone()],
            )
            .unwrap();
        let ordered = store.list_shelves(&alice.id, LIBRARY_ID).unwrap();
        assert_eq!(
            ordered
                .iter()
                .map(|shelf| (shelf.name.clone(), shelf.position))
                .collect::<Vec<_>>(),
            [("C".into(), 0), ("A".into(), 1), ("B".into(), 2)]
        );
        assert!(matches!(
            store.reorder_shelves(&alice.id, LIBRARY_ID, &[a.id.clone(), b.id.clone()]),
            Err(StoreError::Invalid(_))
        ));
        assert!(matches!(
            store.reorder_shelves(
                &alice.id,
                LIBRARY_ID,
                &[a.id.clone(), a.id.clone(), b.id.clone()]
            ),
            Err(StoreError::Invalid(_))
        ));
        store.delete_shelf(&alice.id, &a.id).unwrap();
        let after_delete = store.list_shelves(&alice.id, LIBRARY_ID).unwrap();
        assert_eq!(
            after_delete
                .iter()
                .map(|shelf| (shelf.name.clone(), shelf.position))
                .collect::<Vec<_>>(),
            [("C".into(), 0), ("B".into(), 1)]
        );
        let d = store
            .create_shelf(&alice.id, LIBRARY_ID, shelf("D"))
            .unwrap();
        assert_eq!(d.position, 2);
        assert!(matches!(
            store.delete_shelf(&alice.id, &a.id),
            Err(StoreError::NotFound(_))
        ));
    }

    #[test]
    fn legacy_import_copies_global_shelves_reports_skips_and_is_idempotent() {
        let (directory, store, _library) = store();
        let alice = store.create_user("alice", "alice-password").unwrap();
        let second_folder = directory.path().join("second");
        std::fs::create_dir(&second_folder).unwrap();
        let second = store
            .register_library("second-uuid", &second_folder, None)
            .unwrap();
        let entries = || {
            let mut specific = legacy("legacy-specific", "Specific", Some(LIBRARY_ID));
            specific.include_book_ids = vec!["10".into()];
            vec![
                specific,
                legacy("legacy-missing", "Missing", Some("unknown-library")),
                legacy("legacy-global", "Global", None),
            ]
        };
        let first = store.import_legacy_shelves(&alice.id, entries()).unwrap();
        assert_eq!(first.skipped.len(), 1);
        assert_eq!(first.skipped[0].id, "legacy-missing");
        assert_eq!(
            first.skipped[0].library_id.as_deref(),
            Some("unknown-library")
        );
        assert_eq!(first.imported.len(), 3);
        assert!(first
            .imported
            .iter()
            .any(|shelf| shelf.id == "legacy-specific" && shelf.library_id == LIBRARY_ID));
        let global_in_first = first
            .imported
            .iter()
            .find(|shelf| shelf.library_id == LIBRARY_ID && shelf.name == "Global")
            .unwrap();
        assert_eq!(global_in_first.id, "legacy-global");
        assert_eq!(global_in_first.position, 1);
        let global_in_second = first
            .imported
            .iter()
            .find(|shelf| shelf.library_id == second.id && shelf.name == "Global")
            .unwrap();
        assert_ne!(global_in_second.id, "legacy-global");
        assert_eq!(global_in_second.position, 0);

        let renamed = store
            .rename_shelf(&alice.id, "legacy-specific", "Renamed")
            .unwrap();
        assert_eq!(renamed.name, "Renamed");
        let second_import = store.import_legacy_shelves(&alice.id, entries()).unwrap();
        assert_eq!(second_import.skipped.len(), 1);
        assert_eq!(second_import.imported.len(), 3);
        let in_first = store.list_shelves(&alice.id, LIBRARY_ID).unwrap();
        assert_eq!(in_first.len(), 2);
        assert_eq!(
            in_first
                .iter()
                .find(|shelf| shelf.id == "legacy-specific")
                .unwrap()
                .name,
            "Renamed"
        );
        assert_eq!(in_first[1].id, "legacy-global");
        let in_second = store.list_shelves(&alice.id, &second.id).unwrap();
        assert_eq!(in_second.len(), 1);
        assert_eq!(in_second[0].id, global_in_second.id);
    }

    #[test]
    fn legacy_global_shelves_are_skipped_when_no_library_is_registered() {
        let directory = tempfile::tempdir().unwrap();
        let store = CitadelStore::open(&directory.path().join("citadel.db")).unwrap();
        let alice = store.create_user("alice", "alice-password").unwrap();
        let imported = store
            .import_legacy_shelves(&alice.id, vec![legacy("global", "Global", None)])
            .unwrap();
        assert!(imported.imported.is_empty());
        assert_eq!(imported.skipped.len(), 1);
        assert_eq!(imported.skipped[0].library_id, None);
        let count: i64 = shelves::table
            .count()
            .get_result(&mut *store.connection())
            .unwrap();
        assert_eq!(count, 0);
    }

    #[test]
    fn default_shelf_is_created_once_and_deleting_it_sticks() {
        let (_directory, store, _library) = store();
        let alice = store.create_user("alice", "alice-password").unwrap();
        let default = || NewShelfRecord {
            id: None,
            name: "Unread".into(),
            rules_json: r#"{"match":"All","items":[]}"#.into(),
            query: String::new(),
            sort_order: "authorAz".into(),
            hide_read: true,
            include_book_ids: Vec::new(),
            exclude_book_ids: Vec::new(),
        };
        let created = store
            .ensure_default_shelf(&alice.id, LIBRARY_ID, default())
            .unwrap()
            .expect("first ensure creates the default");
        assert_eq!(created.name, "Unread");
        assert_eq!(
            store
                .ensure_default_shelf(&alice.id, LIBRARY_ID, default())
                .unwrap(),
            None
        );
        store.delete_shelf(&alice.id, &created.id).unwrap();
        assert_eq!(
            store
                .ensure_default_shelf(&alice.id, LIBRARY_ID, default())
                .unwrap(),
            None,
            "deleting every shelf must not recreate the default"
        );
        assert!(store
            .list_shelves(&alice.id, LIBRARY_ID)
            .unwrap()
            .is_empty());

        // Another reader still gets their own default; creating a shelf
        // settles that reader and library too.
        let bob = store.create_user("bob", "bob-password").unwrap();
        store
            .create_shelf(&bob.id, LIBRARY_ID, shelf("Reading"))
            .unwrap();
        store
            .delete_shelf(
                &bob.id,
                &store.list_shelves(&bob.id, LIBRARY_ID).unwrap()[0].id,
            )
            .unwrap();
        assert_eq!(
            store
                .ensure_default_shelf(&bob.id, LIBRARY_ID, default())
                .unwrap(),
            None
        );
    }

    #[test]
    fn legacy_import_settles_the_default_for_imported_libraries() {
        let (_directory, store, _library) = store();
        let alice = store.create_user("alice", "alice-password").unwrap();
        store
            .import_legacy_shelves(
                &alice.id,
                vec![legacy("legacy-one", "One", Some(LIBRARY_ID))],
            )
            .unwrap();
        let imported = store.list_shelves(&alice.id, LIBRARY_ID).unwrap();
        store.delete_shelf(&alice.id, &imported[0].id).unwrap();
        assert_eq!(
            store
                .ensure_default_shelf(
                    &alice.id,
                    LIBRARY_ID,
                    NewShelfRecord {
                        id: None,
                        name: "Unread".into(),
                        rules_json: r#"{"match":"All","items":[]}"#.into(),
                        query: String::new(),
                        sort_order: "authorAz".into(),
                        hide_read: true,
                        include_book_ids: Vec::new(),
                        exclude_book_ids: Vec::new(),
                    },
                )
                .unwrap(),
            None
        );
    }

    #[test]
    fn shelves_survive_reopening_the_database() {
        let (directory, store, _library) = store();
        let alice = store.create_user("alice", "alice-password").unwrap();
        let created = store
            .create_shelf(&alice.id, LIBRARY_ID, shelf("Reopen"))
            .unwrap();
        drop(store);
        let reopened = CitadelStore::open(&directory.path().join("citadel.db")).unwrap();
        assert_eq!(reopened.get_shelf(&alice.id, &created.id).unwrap(), created);
    }
}
