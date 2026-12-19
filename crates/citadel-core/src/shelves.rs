//! Shelves: per-reader, per-library state in `citadel.db` (ADR 0024).
//! Operations are scoped to the caller's user id and never touch the Calibre
//! library, so a view-only reader can still keep shelves.
use crate::{
    contracts::{
        BookShelfPlacement, BookShelfSource, FilterExpression, LegacyShelf,
        LegacyShelfImportReport, LibraryBookQuery, NewShelf, Shelf, ShelfSortOrder, ShelfUpdate,
        SkippedLegacyShelf,
    },
    error::{LibraryError, LibraryErrorCode},
    library::LibraryService,
    store::{CitadelStore, LegacyShelfRecord, NewShelfRecord, ShelfRecord, ShelfUpdateRecord},
    AssetUrlBuilder,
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

    /// The shelves holding `book_id`, with the source feed that matched it
    /// when one did, in sidebar order.
    pub fn book_shelves(
        &self,
        user_id: &str,
        library_id: &str,
        book_id: &str,
    ) -> Result<Vec<BookShelfPlacement>, LibraryError> {
        let shelves = self.store.list_shelves(user_id, library_id)?;
        let mut placements = Vec::new();
        let mut library: Option<libcalibre::Library> = None;
        for shelf in shelves {
            if shelf.exclude_book_ids.iter().any(|id| id == book_id) {
                continue;
            }
            let source = self
                .store
                .shelf_source_match_for_book(user_id, &shelf.id, library_id, book_id)?
                .map(|record| BookShelfSource {
                    source: record.source.into(),
                    feed_id: record.feed_id,
                    feed_name: record.feed_name,
                    feed_web_url: record.feed_web_url,
                    entry_title: record.entry_title,
                    entry_web_url: record.entry_web_url,
                });
            let included = shelf.include_book_ids.iter().any(|id| id == book_id);
            let matched_by_rules = if !included && source.is_none() && shelf_has_rules(&shelf) {
                if library.is_none() {
                    let path = self.store.library(library_id)?.path;
                    library = Some(libcalibre::Library::open_read_only(path)?);
                }
                let rules: FilterExpression =
                    serde_json::from_str(&shelf.rules_json).map_err(|error| {
                        LibraryError::new(
                            LibraryErrorCode::Internal,
                            format!("citadel.db: invalid shelf rules: {error}"),
                        )
                    })?;
                let query = LibraryBookQuery {
                    text: if shelf.query.trim().is_empty() {
                        None
                    } else {
                        Some(shelf.query.clone())
                    },
                    include_book_ids: shelf.include_book_ids.clone(),
                    exclude_book_ids: shelf.exclude_book_ids.clone(),
                    source_book_ids: self.store.source_book_ids(user_id, &shelf.id, library_id)?,
                    rules: if rules.items.is_empty() {
                        None
                    } else {
                        Some(rules)
                    },
                    hide_read: shelf.hide_read,
                    limit: None,
                    offset: 0,
                    ..LibraryBookQuery::default()
                };
                let page =
                    LibraryService::new(library.as_mut().expect("opened above"), &AssetUrlBuilder)
                        .query_books(query)?;
                page.items.iter().any(|book| book.id == book_id)
            } else {
                false
            };
            if included || source.is_some() || matched_by_rules {
                placements.push(BookShelfPlacement {
                    shelf_id: shelf.id,
                    shelf_name: shelf.name,
                    position: shelf.position,
                    source,
                });
            }
        }
        Ok(placements)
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

pub fn book_shelves(
    store: &CitadelStore,
    user_id: &str,
    library_id: &str,
    book_id: &str,
) -> Result<Vec<BookShelfPlacement>, LibraryError> {
    ShelfService::new(store).book_shelves(user_id, library_id, book_id)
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

fn shelf_has_rules(shelf: &ShelfRecord) -> bool {
    !shelf.query.trim().is_empty()
        || shelf.hide_read
        || serde_json::from_str::<FilterExpression>(&shelf.rules_json)
            .map_or(true, |rules| !rules.items.is_empty())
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
