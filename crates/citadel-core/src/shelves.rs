//! Shelves: per-reader, per-library state in `citadel.db` (ADR 0024).
//! Operations are scoped to the caller's user id and never touch the Calibre
//! library, so a view-only reader can still keep shelves.
use crate::{
    contracts::{
        FilterExpression, LegacyShelf, LegacyShelfImportReport, NewShelf, Shelf, ShelfSortOrder,
        ShelfUpdate, SkippedLegacyShelf,
    },
    error::{LibraryError, LibraryErrorCode},
    store::{CitadelStore, LegacyShelfRecord, NewShelfRecord, ShelfRecord, ShelfUpdateRecord},
};

pub struct ShelfService<'a> {
    store: &'a CitadelStore,
}

impl<'a> ShelfService<'a> {
    pub fn new(store: &'a CitadelStore) -> Self {
        Self { store }
    }

    pub fn list_shelves(
        &self,
        user_id: &str,
        library_id: &str,
    ) -> Result<Vec<Shelf>, LibraryError> {
        self.store
            .list_shelves(user_id, library_id)?
            .into_iter()
            .map(shelf_from_record)
            .collect()
    }

    pub fn get_shelf(&self, user_id: &str, shelf_id: &str) -> Result<Shelf, LibraryError> {
        shelf_from_record(self.store.get_shelf(user_id, shelf_id)?)
    }

    pub fn create_shelf(
        &self,
        user_id: &str,
        library_id: &str,
        shelf: NewShelf,
    ) -> Result<Shelf, LibraryError> {
        let record = self.store.create_shelf(
            user_id,
            library_id,
            NewShelfRecord {
                id: shelf.id,
                name: shelf.name,
                rules_json: rules_json(&shelf.rules)?,
                query: shelf.query,
                sort_order: shelf.sort_order.as_str().to_string(),
                hide_read: shelf.hide_read,
                include_book_ids: shelf.include_book_ids,
                exclude_book_ids: shelf.exclude_book_ids,
            },
        )?;
        shelf_from_record(record)
    }

    pub fn update_shelf(
        &self,
        user_id: &str,
        shelf_id: &str,
        update: ShelfUpdate,
    ) -> Result<Shelf, LibraryError> {
        let record = self.store.update_shelf(
            user_id,
            shelf_id,
            ShelfUpdateRecord {
                name: update.name,
                rules_json: rules_json(&update.rules)?,
                query: update.query,
                sort_order: update.sort_order.as_str().to_string(),
                hide_read: update.hide_read,
                include_book_ids: update.include_book_ids,
                exclude_book_ids: update.exclude_book_ids,
            },
        )?;
        shelf_from_record(record)
    }

    pub fn ensure_default_shelf(
        &self,
        user_id: &str,
        library_id: &str,
        shelf: NewShelf,
    ) -> Result<Option<Shelf>, LibraryError> {
        self.store
            .ensure_default_shelf(
                user_id,
                library_id,
                NewShelfRecord {
                    id: shelf.id,
                    name: shelf.name,
                    rules_json: rules_json(&shelf.rules)?,
                    query: shelf.query,
                    sort_order: shelf.sort_order.as_str().to_string(),
                    hide_read: shelf.hide_read,
                    include_book_ids: shelf.include_book_ids,
                    exclude_book_ids: shelf.exclude_book_ids,
                },
            )?
            .map(shelf_from_record)
            .transpose()
    }

    pub fn rename_shelf(
        &self,
        user_id: &str,
        shelf_id: &str,
        name: &str,
    ) -> Result<Shelf, LibraryError> {
        shelf_from_record(self.store.rename_shelf(user_id, shelf_id, name)?)
    }

    pub fn delete_shelf(&self, user_id: &str, shelf_id: &str) -> Result<(), LibraryError> {
        Ok(self.store.delete_shelf(user_id, shelf_id)?)
    }

    pub fn reorder_shelves(
        &self,
        user_id: &str,
        library_id: &str,
        ordered_ids: &[String],
    ) -> Result<(), LibraryError> {
        Ok(self
            .store
            .reorder_shelves(user_id, library_id, ordered_ids)?)
    }

    pub fn import_legacy_shelves(
        &self,
        user_id: &str,
        shelves: Vec<LegacyShelf>,
    ) -> Result<LegacyShelfImportReport, LibraryError> {
        let records = shelves
            .into_iter()
            .map(|shelf| {
                Ok(LegacyShelfRecord {
                    id: shelf.id,
                    name: shelf.name,
                    library_id: shelf.library_id,
                    rules_json: rules_json(&shelf.rules)?,
                    query: shelf.query,
                    sort_order: shelf.sort_order.as_str().to_string(),
                    hide_read: shelf.hide_read,
                    include_book_ids: shelf.include_book_ids,
                    exclude_book_ids: shelf.exclude_book_ids,
                })
            })
            .collect::<Result<Vec<_>, LibraryError>>()?;
        let result = self.store.import_legacy_shelves(user_id, records)?;
        Ok(LegacyShelfImportReport {
            imported: result
                .imported
                .into_iter()
                .map(shelf_from_record)
                .collect::<Result<Vec<_>, LibraryError>>()?,
            skipped: result
                .skipped
                .into_iter()
                .map(|shelf| SkippedLegacyShelf {
                    id: shelf.id,
                    name: shelf.name,
                    library_id: shelf.library_id,
                })
                .collect(),
        })
    }
}

pub fn list_shelves(
    store: &CitadelStore,
    user_id: &str,
    library_id: &str,
) -> Result<Vec<Shelf>, LibraryError> {
    ShelfService::new(store).list_shelves(user_id, library_id)
}

pub fn get_shelf(
    store: &CitadelStore,
    user_id: &str,
    shelf_id: &str,
) -> Result<Shelf, LibraryError> {
    ShelfService::new(store).get_shelf(user_id, shelf_id)
}

pub fn create_shelf(
    store: &CitadelStore,
    user_id: &str,
    library_id: &str,
    shelf: NewShelf,
) -> Result<Shelf, LibraryError> {
    ShelfService::new(store).create_shelf(user_id, library_id, shelf)
}

pub fn update_shelf(
    store: &CitadelStore,
    user_id: &str,
    shelf_id: &str,
    update: ShelfUpdate,
) -> Result<Shelf, LibraryError> {
    ShelfService::new(store).update_shelf(user_id, shelf_id, update)
}

pub fn ensure_default_shelf(
    store: &CitadelStore,
    user_id: &str,
    library_id: &str,
    shelf: NewShelf,
) -> Result<Option<Shelf>, LibraryError> {
    ShelfService::new(store).ensure_default_shelf(user_id, library_id, shelf)
}

pub fn rename_shelf(
    store: &CitadelStore,
    user_id: &str,
    shelf_id: &str,
    name: &str,
) -> Result<Shelf, LibraryError> {
    ShelfService::new(store).rename_shelf(user_id, shelf_id, name)
}

pub fn delete_shelf(
    store: &CitadelStore,
    user_id: &str,
    shelf_id: &str,
) -> Result<(), LibraryError> {
    ShelfService::new(store).delete_shelf(user_id, shelf_id)
}

pub fn reorder_shelves(
    store: &CitadelStore,
    user_id: &str,
    library_id: &str,
    ordered_ids: &[String],
) -> Result<(), LibraryError> {
    ShelfService::new(store).reorder_shelves(user_id, library_id, ordered_ids)
}

pub fn import_legacy_shelves(
    store: &CitadelStore,
    user_id: &str,
    shelves: Vec<LegacyShelf>,
) -> Result<LegacyShelfImportReport, LibraryError> {
    ShelfService::new(store).import_legacy_shelves(user_id, shelves)
}

fn rules_json(rules: &FilterExpression) -> Result<String, LibraryError> {
    serde_json::to_string(rules)
        .map_err(|error| LibraryError::new(LibraryErrorCode::Internal, error.to_string()))
}

fn shelf_from_record(record: ShelfRecord) -> Result<Shelf, LibraryError> {
    let rules: FilterExpression = serde_json::from_str(&record.rules_json).map_err(|error| {
        LibraryError::new(
            LibraryErrorCode::Internal,
            format!("citadel.db: invalid shelf rules: {error}"),
        )
    })?;
    let sort_order = ShelfSortOrder::parse(&record.sort_order).ok_or_else(|| {
        LibraryError::new(
            LibraryErrorCode::Internal,
            format!(
                "citadel.db: unknown shelf sort order '{}'",
                record.sort_order
            ),
        )
    })?;
    Ok(Shelf {
        id: record.id,
        library_id: record.library_id,
        name: record.name,
        position: record.position,
        rules,
        query: record.query,
        sort_order,
        hide_read: record.hide_read,
        include_book_ids: record.include_book_ids,
        exclude_book_ids: record.exclude_book_ids,
        created_at: record.created_at,
        updated_at: record.updated_at,
    })
}
