use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};

use chrono::NaiveDateTime;
use libcalibre::{BookId, BookPage, CalibreError, Library, ResolvedBookAsset};

use citadel_opds::{CatalogBookQuery, CatalogFacet, CatalogSource};

#[derive(Clone)]
pub struct CitadelState {
    inner: Arc<CitadelStateInner>,
}

struct CitadelStateInner {
    library: Mutex<Option<Library>>,
    current_library_path: Mutex<Option<String>>,
    library_switch: Mutex<()>,
    library_transitioning: AtomicBool,
    filter_values: citadel_core::filter_values::FilterValueCache,
    book_pages: citadel_core::library::BookPageCache,
    last_library_token: Mutex<Option<libcalibre::ChangeToken>>,
    library_change_listener: Mutex<Option<Arc<dyn Fn() + Send + Sync>>>,
}

impl CitadelState {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(CitadelStateInner {
                library: Mutex::new(None),
                current_library_path: Mutex::new(None),
                library_switch: Mutex::new(()),
                library_transitioning: AtomicBool::new(false),
                filter_values: Default::default(),
                book_pages: Default::default(),
                last_library_token: Mutex::new(None),
                library_change_listener: Mutex::new(None),
            }),
        }
    }

    pub fn set_library_change_listener(&self, listener: Arc<dyn Fn() + Send + Sync>) {
        *self
            .inner
            .library_change_listener
            .lock()
            .expect("Library change listener mutex poisoned") = Some(listener);
    }

    fn notify_library_changed(&self) {
        let listener = self
            .inner
            .library_change_listener
            .lock()
            .expect("Library change listener mutex poisoned")
            .clone();
        if let Some(listener) = listener {
            listener();
        }
    }

    /// Initialize or switch to a library
    pub fn init_library(&self, library_path: String) -> Result<(), String> {
        let _switch = self
            .inner
            .library_switch
            .lock()
            .expect("Library switch mutex poisoned");
        {
            let _library = self.inner.library.lock().expect("Library mutex poisoned");
            self.inner
                .library_transitioning
                .store(true, Ordering::Release);
        }
        let result = (|| {
            if !libcalibre::is_library(&library_path) {
                return Err(format!("Invalid library path: {}", library_path));
            }
            let mut library = Library::open(&library_path)
                .map_err(|error| format!("Failed to open library: {error}"))?;
            let token = library.change_token().ok();

            *self.inner.library.lock().expect("Library mutex poisoned") = Some(library);
            *self
                .inner
                .last_library_token
                .lock()
                .expect("Library token mutex poisoned") = token;
            self.inner.filter_values.clear();
            self.inner.book_pages.clear();
            *self
                .inner
                .current_library_path
                .lock()
                .expect("Library path mutex poisoned") = Some(library_path);
            Ok(())
        })();
        {
            let _library = self.inner.library.lock().expect("Library mutex poisoned");
            self.inner
                .library_transitioning
                .store(false, Ordering::Release);
        }
        result
    }

    /// Execute a function with mutable access to the library
    pub fn with_library<F, R>(&self, f: F) -> Result<R, String>
    where
        F: FnOnce(&mut Library) -> R,
    {
        let (result, changed) = {
            let mut lib_guard = self.inner.library.lock().expect("Library mutex poisoned");
            match lib_guard.as_mut() {
                Some(lib) => {
                    let before = lib.change_token().ok();
                    let previous = *self
                        .inner
                        .last_library_token
                        .lock()
                        .expect("Library token mutex poisoned");
                    let stale = match (previous, before) {
                        (Some(previous), Some(before)) => !previous.covers(&before),
                        _ => false,
                    };
                    let result = f(lib);
                    let after = lib.change_token().ok();
                    if let Some(after) = after {
                        *self
                            .inner
                            .last_library_token
                            .lock()
                            .expect("Library token mutex poisoned") = Some(after);
                    }
                    let changed = stale || (before.is_some() && before != after);
                    (Ok(result), changed)
                }
                None => (
                    Err("No library initialized. Please load a library first.".to_string()),
                    false,
                ),
            }
        };
        if changed {
            self.notify_library_changed();
        }
        result
    }

    pub fn with_library_service<T>(
        &self,
        operation: impl FnOnce(
            &mut citadel_core::library::LibraryService<'_>,
        ) -> Result<T, citadel_core::error::LibraryError>,
    ) -> Result<T, citadel_core::error::LibraryError> {
        self.with_library(|library| {
            operation(&mut citadel_core::library::LibraryService::new(
                library,
                &citadel_core::AssetUrlBuilder,
            ))
        })
        .map_err(|message| citadel_core::error::LibraryError {
            code: citadel_core::error::LibraryErrorCode::Unavailable,
            message,
        })?
    }

    /// The Filter menu's index of the open library.
    pub fn filter_values(&self) -> &citadel_core::filter_values::FilterValueCache {
        &self.inner.filter_values
    }

    /// The warmed All Books page-0 cache of the open library.
    pub fn book_pages(&self) -> &citadel_core::library::BookPageCache {
        &self.inner.book_pages
    }

    /// Get the current library path
    pub fn get_library_path(&self) -> Option<String> {
        self.inner
            .current_library_path
            .lock()
            .expect("Library path mutex poisoned")
            .clone()
    }

    pub fn is_library_transitioning(&self) -> bool {
        self.inner.library_transitioning.load(Ordering::Acquire)
    }

    pub fn active_library_id(&self) -> Result<String, CalibreError> {
        let mut library = self.inner.library.lock().expect("Library mutex poisoned");
        if self.is_library_transitioning() {
            return Err(CalibreError::LibraryNotInitialized);
        }
        library
            .as_mut()
            .ok_or(CalibreError::LibraryNotInitialized)?
            .library_uuid()
    }

    /// Resolve under the library mutex and return only owned data. Opening and
    /// streaming the file must happen after this method returns.
    pub fn resolve_book_asset(
        &self,
        book_id: BookId,
        format: &str,
    ) -> Result<ResolvedBookAsset, CalibreError> {
        let mut library = self.inner.library.lock().expect("Library mutex poisoned");
        if self.is_library_transitioning() {
            return Err(CalibreError::LibraryNotInitialized);
        }
        library
            .as_mut()
            .ok_or(CalibreError::LibraryNotInitialized)?
            .resolve_book_file(book_id, format)
    }

    pub fn resolve_book_cover(&self, book_id: BookId) -> Result<ResolvedBookAsset, CalibreError> {
        let mut library = self.inner.library.lock().expect("Library mutex poisoned");
        if self.is_library_transitioning() {
            return Err(CalibreError::LibraryNotInitialized);
        }
        library
            .as_mut()
            .ok_or(CalibreError::LibraryNotInitialized)?
            .resolve_book_cover(book_id)
    }

    pub fn opds_book_page(
        &self,
        query: CatalogBookQuery,
    ) -> Result<(String, Option<NaiveDateTime>, BookPage), CalibreError> {
        let mut library = self.inner.library.lock().expect("Library mutex poisoned");
        if self.is_library_transitioning() {
            return Err(CalibreError::LibraryNotInitialized);
        }
        let library = library
            .as_mut()
            .ok_or(CalibreError::LibraryNotInitialized)?;
        let library_uuid = library.library_uuid()?;
        let updated_at = library.catalog_updated_at()?;
        let page = library.query_acquirable_books_with(query.into_calibre())?;
        Ok((library_uuid, updated_at, page))
    }

    fn with_opds_library<T>(
        &self,
        operation: impl FnOnce(&mut Library) -> Result<T, CalibreError>,
    ) -> Result<T, CalibreError> {
        let mut library = self.inner.library.lock().expect("Library mutex poisoned");
        if self.is_library_transitioning() {
            return Err(CalibreError::LibraryNotInitialized);
        }
        operation(
            library
                .as_mut()
                .ok_or(CalibreError::LibraryNotInitialized)?,
        )
    }
}

impl CatalogSource for CitadelState {
    fn active_library_id(&self) -> Result<String, CalibreError> {
        CitadelState::active_library_id(self)
    }

    fn book_page(
        &self,
        query: CatalogBookQuery,
    ) -> Result<(String, Option<NaiveDateTime>, BookPage), CalibreError> {
        self.opds_book_page(query)
    }

    fn authors(&self) -> Result<Vec<CatalogFacet>, CalibreError> {
        self.with_opds_library(|library| {
            library
                .catalog_facets(libcalibre::CatalogFacetKind::Authors)
                .map(|items| {
                    items
                        .into_iter()
                        .map(|item| CatalogFacet {
                            id: item.id,
                            title: item.name,
                            book_count: Some(item.book_count),
                        })
                        .collect()
                })
        })
    }

    fn series(&self) -> Result<Vec<CatalogFacet>, CalibreError> {
        self.with_opds_library(|library| {
            library
                .catalog_facets(libcalibre::CatalogFacetKind::Series)
                .map(|items| {
                    items
                        .into_iter()
                        .map(|item| CatalogFacet {
                            id: item.id,
                            title: item.name,
                            book_count: Some(item.book_count),
                        })
                        .collect()
                })
        })
    }

    fn tags(&self) -> Result<Vec<CatalogFacet>, CalibreError> {
        self.with_opds_library(|library| {
            library
                .catalog_facets(libcalibre::CatalogFacetKind::Tags)
                .map(|items| {
                    items
                        .into_iter()
                        .map(|item| CatalogFacet {
                            id: item.id,
                            title: item.name,
                            book_count: Some(item.book_count),
                        })
                        .collect()
                })
        })
    }

    fn genres(&self) -> Result<Vec<CatalogFacet>, CalibreError> {
        self.with_opds_library(|library| {
            library
                .catalog_facets(citadel_core::genres::facet())
                .map(|items| {
                    items
                        .into_iter()
                        .map(|item| CatalogFacet {
                            id: item.id,
                            title: item.name,
                            book_count: Some(item.book_count),
                        })
                        .collect()
                })
        })
    }

    fn book_file(&self, book_id: BookId, format: &str) -> Result<ResolvedBookAsset, CalibreError> {
        self.resolve_book_asset(book_id, format)
    }

    fn book_cover(&self, book_id: BookId) -> Result<ResolvedBookAsset, CalibreError> {
        self.resolve_book_cover(book_id)
    }
}

#[cfg(test)]
mod tests {
    use std::{collections::HashMap, path::Path, time::Duration};

    use axum::http::StatusCode;

    use super::*;

    fn extract_empty_library() -> tempfile::TempDir {
        let directory = tempfile::tempdir().unwrap();
        libcalibre::Library::create_library_at(directory.path().to_str().unwrap()).unwrap();
        directory
    }

    fn add_asset(directory: &Path, byte: u8, length: usize) -> BookId {
        let mut library = libcalibre::Library::open(directory).unwrap();
        let source = directory.join(format!("source-{byte}.epub"));
        std::fs::write(&source, vec![byte; length]).unwrap();
        let book = library
            .add_book(libcalibre::BookAdd {
                title: format!("Library {byte}"),
                author_names: vec!["Citadel Test".to_string()],
                tags: None,
                series: None,
                series_index: None,
                publisher: None,
                publication_date: None,
                rating: None,
                description: None,
                identifiers: HashMap::new(),
                language: Some("eng".to_string()),
                file_paths: vec![source],
            })
            .unwrap();
        book.id
    }

    #[test]
    fn shared_queries_use_desktop_assets_and_structured_errors() {
        use citadel_core::{
            contracts::{BookSortOrder, LibraryBookQuery},
            error::LibraryErrorCode,
            BookFile,
        };
        let state = CitadelState::new();
        assert_eq!(
            state
                .with_library_service(|service| service.get_book("1"))
                .err()
                .unwrap()
                .code,
            LibraryErrorCode::Unavailable
        );
        let directory = extract_empty_library();
        let id = add_asset(directory.path(), b'A', 10).as_i32().to_string();
        state
            .init_library(directory.path().to_string_lossy().into_owned())
            .unwrap();
        let book = state
            .with_library_service(|service| service.get_book(&id))
            .unwrap();
        assert!(matches!(book.file_list[0], BookFile::Local(_)));
        let page = state
            .with_library_service(|service| {
                service.query_books(LibraryBookQuery {
                    sort: BookSortOrder::TitleAsc,
                    limit: Some(0),
                    ..LibraryBookQuery::default()
                })
            })
            .unwrap();
        assert_eq!(page.total, 1);
        assert!(page.items.is_empty());
        assert_eq!(
            state
                .with_library_service(|service| service.get_book("bad"))
                .err()
                .unwrap()
                .code,
            LibraryErrorCode::InvalidArgument
        );
    }

    #[test]
    fn filter_values_say_when_no_value_applies_and_follow_edits() {
        use citadel_core::contracts::{
            BookListField, FilterValueId, FilterValuesQuery, LibraryBookQuery,
        };
        let directory = extract_empty_library();
        let id = add_asset(directory.path(), b'A', 10).as_i32().to_string();
        let state = CitadelState::new();
        state
            .init_library(directory.path().to_string_lossy().into_owned())
            .unwrap();
        let values = |field| {
            state
                .with_library_service(|service| {
                    service.list_filter_values(
                        state.filter_values(),
                        FilterValuesQuery {
                            query: LibraryBookQuery::default(),
                            field,
                            search: None,
                            limit: Some(10),
                            at: None,
                        },
                    )
                })
                .unwrap()
        };
        let series = values(BookListField::Series);
        assert!(series.values.is_empty());
        assert!(series.has_empty);
        let languages = values(BookListField::Languages);
        assert_eq!(languages.values[0].name, "English");
        assert_eq!(languages.values[0].value, FilterValueId::Text("eng".into()));
        let without_series = state
            .with_library_service(|service| {
                service.query_books(LibraryBookQuery {
                    empty_fields: vec![BookListField::Series],
                    ..LibraryBookQuery::default()
                })
            })
            .unwrap();
        assert_eq!(without_series.total, 1);

        // An edit through the shared library is applied to the index.
        state
            .with_library_service(|service| {
                service.update_book(
                    &citadel_core::Actor::User { id: "local".into() },
                    &id,
                    citadel_core::contracts::BookUpdate {
                        author_id_list: None,
                        tag_list: None,
                        title: None,
                        timestamp: None,
                        publication_date: None,
                        is_read: None,
                        description: None,
                        series: Some("Saga".into()),
                        series_index: None,
                        language_list: None,
                    },
                )
            })
            .unwrap();
        let series = values(BookListField::Series);
        assert_eq!(series.values[0].name, "Saga");
        assert!(!series.has_empty);
        assert_eq!(state.filter_values().refreshes().deltas, 1);
    }

    fn feed_id(xml: &str) -> String {
        let mut reader = quick_xml::Reader::from_str(xml);
        loop {
            match reader.read_event().unwrap() {
                quick_xml::events::Event::Start(element) if element.name().as_ref() == b"id" => {
                    return reader.read_text(element.name()).unwrap().into_owned();
                }
                quick_xml::events::Event::Eof => panic!("feed has no identity"),
                _ => {}
            }
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn running_router_switches_library_at_same_url_and_is_unavailable_during_transition() {
        let first = extract_empty_library();
        let second = extract_empty_library();
        let first_book = add_asset(first.path(), b'A', 2 * 1024 * 1024);
        let second_book = add_asset(second.path(), b'B', 2 * 1024 * 1024);
        assert_eq!(first_book, second_book);
        let second_path = second.path().to_string_lossy().into_owned();
        libcalibre::Library::open(&second_path)
            .unwrap()
            .randomize_library_uuid()
            .unwrap();

        let state = CitadelState::new();
        state
            .init_library(first.path().to_string_lossy().into_owned())
            .unwrap();
        let first_id = state.active_library_id().unwrap();
        let app = citadel_opds::router(
            Arc::new(state.clone()),
            citadel_opds::auth::OpdsBasicAuth::new(),
        );
        // Requests go straight to the router; a response's body is read only
        // when the test reads it, as a slow reader would.
        let get = |path: String| {
            let app = app.clone();
            async move {
                use tower::ServiceExt;
                app.oneshot(
                    axum::http::Request::get(path)
                        .body(axum::body::Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap()
            }
        };
        let read = |response: axum::response::Response| async move {
            axum::body::to_bytes(response.into_body(), usize::MAX)
                .await
                .unwrap()
        };

        let first_response = get("/opds".into()).await;
        assert_eq!(first_response.status(), StatusCode::OK);
        let first_feed_id = feed_id(std::str::from_utf8(&read(first_response).await).unwrap());
        assert!(!first_feed_id.is_empty());

        let asset_path = format!("/opds/books/{}/files/EPUB/book.epub", first_book.as_i32());
        let old_download = get(asset_path.clone()).await;
        assert_eq!(old_download.status(), StatusCode::OK);
        let responsive_feed = tokio::time::timeout(Duration::from_secs(1), get("/opds".into()))
            .await
            .expect("a stalled large download must not block feed requests");
        assert_eq!(responsive_feed.status(), StatusCode::OK);

        state
            .inner
            .library_transitioning
            .store(true, Ordering::Release);
        let transition_response = get("/opds".into()).await;
        assert_eq!(
            transition_response.status(),
            StatusCode::SERVICE_UNAVAILABLE
        );
        state
            .inner
            .library_transitioning
            .store(false, Ordering::Release);

        state.init_library(second_path).unwrap();
        let second_id = state.active_library_id().unwrap();
        assert_ne!(first_id, second_id);
        let second_response = get("/opds".into()).await;
        assert_eq!(second_response.status(), StatusCode::OK);
        let second_feed_id = feed_id(std::str::from_utf8(&read(second_response).await).unwrap());
        assert_ne!(first_feed_id, second_feed_id);
        let new_bytes = read(get(asset_path).await).await;
        assert_eq!(new_bytes.len(), 2 * 1024 * 1024);
        assert!(new_bytes.iter().all(|byte| *byte == b'B'));
        let old_bytes = read(old_download).await;
        assert_eq!(old_bytes.len(), 2 * 1024 * 1024);
        assert!(old_bytes.iter().all(|byte| *byte == b'A'));
    }
}
