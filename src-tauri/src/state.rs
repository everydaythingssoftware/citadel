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
}

impl CitadelState {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(CitadelStateInner {
                library: Mutex::new(None),
                current_library_path: Mutex::new(None),
                library_switch: Mutex::new(()),
                library_transitioning: AtomicBool::new(false),
            }),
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
            let library = Library::open(&library_path)
                .map_err(|error| format!("Failed to open library: {error}"))?;

            *self.inner.library.lock().expect("Library mutex poisoned") = Some(library);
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
        let mut lib_guard = self.inner.library.lock().expect("Library mutex poisoned");
        match lib_guard.as_mut() {
            Some(lib) => Ok(f(lib)),
            None => Err("No library initialized. Please load a library first.".to_string()),
        }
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
    fn opds_facets(
        &self,
        kind: libcalibre::CatalogFacetKind,
    ) -> Result<(String, Vec<CatalogFacet>), CalibreError> {
        self.with_opds_library(|library| {
            let library_uuid = library.library_uuid()?;
            let facets = library
                .catalog_facets(kind)?
                .into_iter()
                .map(|item| CatalogFacet {
                    id: item.id,
                    title: item.name,
                    book_count: Some(item.book_count),
                })
                .collect();
            Ok((library_uuid, facets))
        })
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

    fn authors(&self) -> Result<(String, Vec<CatalogFacet>), CalibreError> {
        self.opds_facets(libcalibre::CatalogFacetKind::Authors)
    }

    fn series(&self) -> Result<(String, Vec<CatalogFacet>), CalibreError> {
        self.opds_facets(libcalibre::CatalogFacetKind::Series)
    }

    fn tags(&self) -> Result<(String, Vec<CatalogFacet>), CalibreError> {
        self.opds_facets(libcalibre::CatalogFacetKind::Tags)
    }

    fn genres(&self) -> Result<(String, Vec<CatalogFacet>), CalibreError> {
        self.opds_facets(citadel_core::genres::facet())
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
                    text: None,
                    author_id: None,
                    series_id: None,
                    tag_id: None,
                    publisher_id: None,
                    hide_read: false,
                    sort: BookSortOrder::TitleAsc,
                    limit: Some(0),
                    offset: 0,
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

    #[tokio::test(flavor = "multi_thread")]
    async fn facet_feeds_stay_consistent_across_library_switch_and_transition() {
        let first = extract_empty_library();
        let second = extract_empty_library();
        for (dir, label) in [(first.path(), "Alpha"), (second.path(), "Beta")] {
            let mut library = libcalibre::Library::open(dir).unwrap();
            let source = dir.join(format!("{label}.epub"));
            std::fs::write(&source, b"epub").unwrap();
            library
                .add_book(libcalibre::BookAdd {
                    title: format!("{label} Book"),
                    author_names: vec![format!("{label} Author")],
                    tags: Some(vec![format!("{label} Tag")]),
                    series: Some(format!("{label} Series")),
                    series_index: Some(1.0),
                    publisher: None,
                    publication_date: None,
                    rating: None,
                    description: None,
                    identifiers: HashMap::new(),
                    language: Some("eng".to_string()),
                    file_paths: vec![source],
                })
                .unwrap();
        }
        let first_path = first.path().to_string_lossy().into_owned();
        let second_path = second.path().to_string_lossy().into_owned();
        libcalibre::Library::open(&second_path)
            .unwrap()
            .randomize_library_uuid()
            .unwrap();

        let state = CitadelState::new();
        state.init_library(first_path.clone()).unwrap();
        let app = citadel_opds::router(
            Arc::new(state.clone()),
            citadel_opds::auth::OpdsBasicAuth::new(),
        );
        let get = |path: &str| {
            let app = app.clone();
            let path = path.to_string();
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

        let routes = [
            ("/opds/authors", "Alpha Author", "Beta Author"),
            ("/opds/series", "Alpha Series", "Beta Series"),
            ("/opds/tags", "Alpha Tag", "Beta Tag"),
        ];

        let mut alpha_ids = HashMap::new();
        let mut beta_ids = HashMap::new();

        for (route, alpha_name, beta_name) in routes {
            let resp = get(route).await;
            assert_eq!(resp.status(), StatusCode::OK);
            let body = axum::body::to_bytes(resp.into_body(), usize::MAX)
                .await
                .unwrap();
            let xml = std::str::from_utf8(&body).unwrap();
            assert!(xml.contains(alpha_name) && !xml.contains(beta_name));
            alpha_ids.insert(route, feed_id(xml));
        }

        state
            .inner
            .library_transitioning
            .store(true, Ordering::Release);
        for (route, _, _) in routes {
            assert_eq!(get(route).await.status(), StatusCode::SERVICE_UNAVAILABLE);
        }
        state
            .inner
            .library_transitioning
            .store(false, Ordering::Release);

        state.init_library(second_path.clone()).unwrap();
        for (route, alpha_name, beta_name) in routes {
            let resp = get(route).await;
            assert_eq!(resp.status(), StatusCode::OK);
            let body = axum::body::to_bytes(resp.into_body(), usize::MAX)
                .await
                .unwrap();
            let xml = std::str::from_utf8(&body).unwrap();
            assert!(xml.contains(beta_name) && !xml.contains(alpha_name));
            let id = feed_id(xml);
            assert_ne!(id, alpha_ids[route]);
            beta_ids.insert(route, id);
        }

        let switcher_state = state.clone();
        let switcher = tokio::spawn(async move {
            for round in 0..8 {
                let target = if round % 2 == 0 {
                    first_path.clone()
                } else {
                    second_path.clone()
                };
                switcher_state.init_library(target).unwrap();
                tokio::task::yield_now().await;
            }
        });

        for _ in 0..16 {
            for (route, alpha_name, beta_name) in routes {
                let resp = get(route).await;
                if resp.status() == StatusCode::SERVICE_UNAVAILABLE {
                    continue;
                }
                assert_eq!(resp.status(), StatusCode::OK);
                let body = axum::body::to_bytes(resp.into_body(), usize::MAX)
                    .await
                    .unwrap();
                let xml = std::str::from_utf8(&body).unwrap();
                let id = feed_id(xml);
                if id == alpha_ids[route] {
                    assert!(
                        xml.contains(alpha_name) && !xml.contains(beta_name),
                        "{route} mixed Alpha feed id with non-Alpha entries"
                    );
                } else if id == beta_ids[route] {
                    assert!(
                        xml.contains(beta_name) && !xml.contains(alpha_name),
                        "{route} mixed Beta feed id with non-Beta entries"
                    );
                } else {
                    panic!("unexpected feed id {id} for {route}");
                }
            }
        }
        switcher.await.unwrap();
    }
}
