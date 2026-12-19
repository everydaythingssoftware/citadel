use std::{net::SocketAddr, sync::Arc};

use axum::{
    body::{to_bytes, Body},
    extract::connect_info::MockConnectInfo,
    http::{Request, StatusCode},
    Router,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use citadel_core::store::{CitadelStore, DeviceKeyVerifier, LibraryPermission};
use citadel_core::{
    contracts::LibraryBookQuery, filter_values::FilterValueCache, library::LibraryService,
    HttpUrlBuilder,
};
use citadel_host::InProcessHost;
use citadel_opds::{OpdsBindTarget, OpdsService, OpdsStartConfig};
use citadel_server::{api, CalibreCatalogSource};
use libcalibre::{BookAdd, Library};
use serde_json::{json, Value};
use tower::ServiceExt;

/// The reverse proxy in front of the test server, as its TCP peer.
const PROXY_PEER: ([u8; 4], u16) = ([172, 18, 0, 2], 443);
const PUBLIC_URL: &str = "https://books.example.com";

fn accounts(directory: &std::path::Path) -> Arc<CitadelStore> {
    Arc::new(CitadelStore::open(&directory.join("citadel.db")).unwrap())
}

/// Serves the library `source` already has open and gives "reader" access.
fn access(
    directory: &std::path::Path,
    source: &Arc<CalibreCatalogSource>,
) -> (Arc<CitadelStore>, api::ApiAccess) {
    let accounts = accounts(directory);
    let served = Arc::new(citadel_server::served::ServedLibrary::new(
        accounts.clone(),
        source.clone(),
        directory.join("state"),
    ));
    let library = served.register_open().unwrap();
    if accounts.user("reader").is_err() {
        accounts.create_user("reader", "secret-password").unwrap();
        accounts
            .grant("reader", &library.id, LibraryPermission::Edit)
            .unwrap();
    }
    let access = api::ApiAccess {
        accounts: accounts.clone(),
        served,
        addresses: api::addresses::Addresses::fixed(vec![
            api::PublicUrl::parse(PUBLIC_URL).unwrap()
        ]),
        secrets: Arc::new(
            citadel_core::vault::Vault::open_or_create(&directory.join("state/secrets")).unwrap(),
        ),
        setup_code: None,
        updates: citadel_server::updates::Updates::off(),
        verifier: citadel_opds::verifier::VerifierPool::start(),
    };
    (accounts, access)
}

async fn sign_in(
    router: &Router,
    username: &str,
    password: &str,
) -> (StatusCode, Option<String>, Value) {
    let response = router
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/v0/session")
                .header("content-type", "application/json")
                .header("origin", PUBLIC_URL)
                .body(Body::from(
                    json!({"username": username, "password": password}).to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status();
    let cookie = response.headers().get("set-cookie").map(|value| {
        value
            .to_str()
            .unwrap()
            .split(';')
            .next()
            .unwrap()
            .to_string()
    });
    let body = to_bytes(response.into_body(), 1024 * 1024).await.unwrap();
    (status, cookie, serde_json::from_slice(&body).unwrap())
}

async fn fixture() -> (tempfile::TempDir, OpdsService, Router, String, String) {
    fixture_opened(CalibreCatalogSource::open, api::UploadConfig::default()).await
}

async fn uploads_fixture(
    uploads: api::UploadConfig,
) -> (tempfile::TempDir, OpdsService, Router, String, String) {
    fixture_opened(CalibreCatalogSource::open_writable, uploads).await
}

type Provider = (String, Arc<dyn citadel_core::http::HttpClient>);

/// No provider is reachable unless a test stands one in.
fn metadata() -> Arc<api::Metadata> {
    struct Refused;
    impl citadel_core::http::HttpClient for Refused {
        fn send(
            &self,
            _: citadel_core::http::HttpRequest,
        ) -> citadel_core::http::HttpFuture<'static, citadel_core::http::HttpResponse> {
            Box::pin(async {
                Err(citadel_core::http::HttpError::new(
                    citadel_core::http::HttpErrorKind::Connection,
                    "connection refused",
                ))
            })
        }
    }
    metadata_at(
        ("http://127.0.0.1".into(), Arc::new(Refused)),
        api::MetadataConfig::default(),
    )
}

fn metadata_at((base, http): Provider, config: api::MetadataConfig) -> Arc<api::Metadata> {
    let client = citadel_metadata::MetadataClient::with_endpoints(
        citadel_metadata::ClientOptions {
            version: "test".into(),
            contact: None,
            covers: citadel_metadata::CoverOptions {
                max_image_bytes: config.max_image_bytes,
                ..Default::default()
            },
        },
        citadel_metadata::Endpoints {
            openlibrary: base.clone(),
            hardcover: format!("{base}/graphql"),
            loc: format!("{base}/loc"),
            dnb: format!("{base}/dnb"),
            k10plus: format!("{base}/k10plus"),
            // The stand-in serves Hardcover's images from loopback.
            covers: citadel_metadata::CoverPolicy {
                hosts: vec![(
                    citadel_metadata::MetadataProvider::Hardcover,
                    citadel_metadata::HostRule::Exact("127.0.0.1".into()),
                )],
                https_only: false,
            },
        },
        http,
    )
    .unwrap();
    Arc::new(api::Metadata::with_client(config, client))
}

async fn fixture_opened(
    open: fn(&std::path::Path) -> Result<CalibreCatalogSource, String>,
    uploads: api::UploadConfig,
) -> (tempfile::TempDir, OpdsService, Router, String, String) {
    fixture_with_metadata(open, uploads, metadata()).await
}

async fn fixture_with_metadata(
    open: fn(&std::path::Path) -> Result<CalibreCatalogSource, String>,
    uploads: api::UploadConfig,
    metadata: Arc<api::Metadata>,
) -> (tempfile::TempDir, OpdsService, Router, String, String) {
    fixture_with_host(open, uploads, metadata, InProcessHost::default()).await
}

/// Where the fixture's OPDS serves, through `opds`.
const FIXTURE_OPDS: &str = "127.0.0.1:8080";

async fn fixture_with_host(
    open: fn(&std::path::Path) -> Result<CalibreCatalogSource, String>,
    uploads: api::UploadConfig,
    metadata: Arc<api::Metadata>,
    opds: InProcessHost,
) -> (tempfile::TempDir, OpdsService, Router, String, String) {
    let directory = tempfile::tempdir().unwrap();
    let mut library = Library::create_library_at(directory.path().to_str().unwrap()).unwrap();
    let source = directory.path().join("source.txt");
    std::fs::write(&source, "HTTP contract").unwrap();
    let book = library
        .add_book(BookAdd {
            title: "Shared Contract".into(),
            author_names: vec!["Test Author".into()],
            tags: Some(vec!["Reference".into()]),
            series: Some("Contracts".into()),
            series_index: None,
            publisher: None,
            publication_date: None,
            rating: None,
            description: None,
            identifiers: Default::default(),
            language: None,
            file_paths: vec![source],
        })
        .unwrap();
    let cover = image::RgbImage::from_pixel(600, 900, image::Rgb([40, 80, 120]));
    let mut cover_bytes = Vec::new();
    image::codecs::jpeg::JpegEncoder::new(&mut cover_bytes)
        .encode_image(&cover)
        .unwrap();
    library.set_book_cover(book.id, cover_bytes).unwrap();
    drop(library);
    let source = Arc::new(open(directory.path()).unwrap());
    let (_, access) = access(directory.path(), &source);
    let service = OpdsService::with_ephemeral_credentials(
        source.clone(),
        vec![DeviceKeyVerifier::new("kobo", "reader", "secret")],
        Arc::new(opds),
    );
    service
        .start(OpdsStartConfig {
            port: 8080,
            authentication_enabled: true,
            target: OpdsBindTarget::Addresses {
                addresses: vec!["127.0.0.1".into()],
            },
        })
        .await
        .unwrap();
    let staging = api::Staging::open(directory.path().join("state/uploads"), uploads).unwrap();
    let router = through_proxy(api::router(
        source, &service, access, None, staging, metadata,
    ));
    let (status, cookie, _) = sign_in(&router, "reader", "secret-password").await;
    assert_eq!(status, StatusCode::OK);
    (
        directory,
        service,
        router,
        book.id.as_i32().to_string(),
        cookie.unwrap(),
    )
}

async fn request(
    router: &Router,
    method: &str,
    path: &str,
    body: String,
    cookie: Option<&str>,
) -> (StatusCode, axum::http::HeaderMap, Value) {
    let mut request = Request::builder()
        .method(method)
        .uri(path)
        .header("content-type", "application/json");
    if let Some(cookie) = cookie {
        request = request.header("cookie", cookie);
    }
    let response = router
        .clone()
        .oneshot(request.body(Body::from(body)).unwrap())
        .await
        .unwrap();
    let status = response.status();
    let headers = response.headers().clone();
    let body = to_bytes(response.into_body(), 4 * 1024 * 1024)
        .await
        .unwrap();
    let body = if body.is_empty() {
        Value::Null
    } else {
        serde_json::from_slice(&body).unwrap()
    };
    (status, headers, body)
}

fn query(limit: Value) -> Value {
    json!({"text":null,"hide_read":false,"sort":"TitleAsc","limit":limit,"offset":0})
}

#[tokio::test]
async fn http_reads_match_shared_operations_without_changing_database() {
    let (directory, service, router, id, cookie) = fixture().await;
    let database_path = directory.path().join("metadata.db");
    let before = std::fs::read(&database_path).unwrap();
    let mut library = Library::open_read_only(directory.path()).unwrap();
    let urls = HttpUrlBuilder::new("");
    let core_cache = FilterValueCache::new();
    let mut core = LibraryService::new(&mut library, &urls);
    let input = query(json!(50));
    let expected = core
        .query_books(serde_json::from_value::<LibraryBookQuery>(input.clone()).unwrap())
        .unwrap();
    let (status, _, actual) = request(
        &router,
        "POST",
        "/api/v0/books/query",
        input.to_string(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{actual}");
    assert_eq!(actual, serde_json::to_value(expected).unwrap());
    let mut facet_query = query(Value::Null);
    facet_query["languages"] = json!(["fra"]);
    let expected = core
        .query_book_facets(
            &core_cache,
            serde_json::from_value::<LibraryBookQuery>(facet_query.clone()).unwrap(),
        )
        .unwrap();
    let (status, _, actual) = request(
        &router,
        "POST",
        "/api/v0/books/facets",
        facet_query.to_string(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{actual}");
    assert_eq!(actual, serde_json::to_value(expected).unwrap());
    assert_eq!(actual["total"], 0);
    assert_eq!(actual["formats"], json!([]));
    assert_eq!(actual["tags"], json!([]));
    let mut widened = query(json!(50));
    widened["languages"] = json!(["fra", "eng"]);
    widened["excluded_formats"] = json!(["PDF"]);
    widened["match_any"] = json!(["Languages"]);
    let expected = core
        .query_books(serde_json::from_value::<LibraryBookQuery>(widened.clone()).unwrap())
        .unwrap();
    let (status, _, actual) = request(
        &router,
        "POST",
        "/api/v0/books/query",
        widened.to_string(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{actual}");
    assert_eq!(actual, serde_json::to_value(expected).unwrap());
    let (status, _, actual) = request(
        &router,
        "POST",
        "/api/v0/books/facets",
        query(Value::Null).to_string(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{actual}");
    assert_eq!(actual["total"], 1);
    assert_eq!(actual["formats"], json!([{"value": "TXT", "count": 1}]));
    assert_eq!(actual["in_series"], 1);
    assert_eq!(actual["tags"][0]["name"], "Reference");
    assert_eq!(actual["authors"][0]["name"], "Test Author");
    let (status, _, actual) = request(
        &router,
        "GET",
        &format!("/api/v0/books/{id}"),
        String::new(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        actual,
        serde_json::to_value(core.get_book(&id).unwrap()).unwrap()
    );
    assert!(!actual
        .to_string()
        .contains(directory.path().to_str().unwrap()));
    assert_eq!(std::fs::read(database_path).unwrap(), before);
    service.stop().await;
}

#[tokio::test]
async fn filter_expressions_query_over_http_and_reject_two_levels() {
    let (directory, service, router, _id, cookie) = fixture().await;
    let tag = {
        let mut library = Library::open_read_only(directory.path()).unwrap();
        library.list_tags().unwrap()[0].id
    };
    let condition = |tag: i32| {
        json!({
            "kind": "Condition",
            "field": "List",
            "list": "Tags",
            "operator": "AnyOf",
            "values": [tag],
            "none": false
        })
    };

    let mut any = query(json!(50));
    any["rules"] = json!({
        "match": "Any",
        "items": [condition(tag), condition(999_999)]
    });
    let (status, _, page) = request(
        &router,
        "POST",
        "/api/v0/books/query",
        any.to_string(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{page}");
    assert_eq!(page["total"], 1);
    assert_eq!(page["items"][0]["title"], "Shared Contract");

    let mut grouped = query(json!(50));
    grouped["rules"] = json!({
        "match": "All",
        "items": [{
            "kind": "Group",
            "match": "Any",
            "items": [condition(tag), condition(999_999)]
        }]
    });
    let (status, _, page) = request(
        &router,
        "POST",
        "/api/v0/books/query",
        grouped.to_string(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{page}");
    assert_eq!(page["total"], 1);

    let mut nested = query(json!(50));
    nested["rules"] = json!({
        "match": "All",
        "items": [{
            "kind": "Group",
            "match": "Any",
            "items": [{
                "kind": "Group",
                "match": "All",
                "items": [condition(tag)]
            }]
        }]
    });
    let (status, _, error) = request(
        &router,
        "POST",
        "/api/v0/books/query",
        nested.to_string(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(error["code"], "invalidArgument");
    assert_eq!(error["message"], "A filter group can't hold another group");

    let (status, _, schema) = request(
        &router,
        "GET",
        "/api/v0/openapi.json",
        String::new(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    for name in [
        "FilterMatch",
        "FilterExpression",
        "FilterItem",
        "FilterGroup",
        "FilterCondition",
        "ListOperator",
        "FilterPath",
    ] {
        assert!(
            schema["components"]["schemas"].get(name).is_some(),
            "missing schema {name}"
        );
    }
    service.stop().await;
}

#[tokio::test]
async fn unversioned_api_paths_are_not_found_while_health_stays_unversioned() {
    let (_directory, service, router, _, cookie) = fixture().await;
    for path in ["/api/library", "/api/books/query", "/api/openapi.json"] {
        let (status, _, error) = request(&router, "GET", path, String::new(), Some(&cookie)).await;
        assert_eq!(status, StatusCode::NOT_FOUND, "{path}: {error}");
        assert_eq!(error["code"], "notFound");
    }
    let (status, _, _) = request(&router, "GET", "/api/health", String::new(), Some(&cookie)).await;
    assert_eq!(status, StatusCode::OK);
    service.stop().await;
}

#[tokio::test]
async fn api_auth_errors_bounds_and_schema_are_consistent() {
    let (_directory, service, router, _, cookie) = fixture().await;
    let (status, headers, error) =
        request(&router, "GET", "/api/v0/openapi.json", String::new(), None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    // A Basic challenge would make browsers show their own sign-in dialog.
    assert!(!headers.contains_key("www-authenticate"));
    assert_eq!(error["code"], "unauthorized");
    let basic = router
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/v0/library")
                .header(
                    "authorization",
                    format!("Basic {}", STANDARD.encode("reader:secret-password")),
                )
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(basic.status(), StatusCode::UNAUTHORIZED);
    let (status, _, schema) = request(
        &router,
        "GET",
        "/api/v0/openapi.json",
        String::new(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(schema, serde_json::to_value(api::openapi()).unwrap());
    assert_eq!(
        schema["components"]["securitySchemes"]["session"],
        json!({"type": "apiKey", "in": "cookie", "name": "citadel_session"})
    );
    for (method, path, body, expected, code) in [
        (
            "GET",
            "/api/v0/books/bad",
            String::new(),
            400,
            "invalidArgument",
        ),
        ("GET", "/api/v0/books/99999", String::new(), 404, "notFound"),
        (
            "POST",
            "/api/v0/books/query",
            "{".into(),
            400,
            "invalidArgument",
        ),
        (
            "POST",
            "/api/v0/books/query",
            query(Value::Null).to_string(),
            400,
            "invalidArgument",
        ),
        (
            "POST",
            "/api/v0/books/query",
            query(json!(201)).to_string(),
            400,
            "invalidArgument",
        ),
        (
            "POST",
            "/api/v0/books/facets",
            "{".into(),
            400,
            "invalidArgument",
        ),
        (
            "DELETE",
            "/api/v0/books/1",
            String::new(),
            405,
            "invalidArgument",
        ),
    ] {
        let (status, _, error) = request(&router, method, path, body, Some(&cookie)).await;
        assert_eq!(status.as_u16(), expected, "{error}");
        assert_eq!(error["code"], code);
    }
    let (status, _, count) = request(
        &router,
        "POST",
        "/api/v0/books/query",
        query(json!(0)).to_string(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{count}");
    assert_eq!(count["total"], 1);
    assert_eq!(count["items"], json!([]));
    // JSON bodies are bounded by the API, not by OPDS's catalog limit.
    let mut padded = query(json!(0));
    padded["text"] = json!(" ".repeat(64 * 1024));
    let (status, _, _) = request(
        &router,
        "POST",
        "/api/v0/books/query",
        padded.to_string(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let (status, _, error) = request(
        &router,
        "POST",
        "/api/v0/books/query",
        "x".repeat(1024 * 1024 + 1),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(error["code"], "tooLarge");
    service.stop().await;
}

async fn asset_request(
    router: &Router,
    method: &str,
    path: &str,
    range: Option<&str>,
    cookie: Option<&str>,
) -> (StatusCode, axum::http::HeaderMap, axum::body::Bytes) {
    let mut request = Request::builder().method(method).uri(path);
    if let Some(cookie) = cookie {
        request = request.header("cookie", cookie);
    }
    if let Some(range) = range {
        request = request.header("range", range);
    }
    let response = router
        .clone()
        .oneshot(request.body(Body::empty()).unwrap())
        .await
        .unwrap();
    let status = response.status();
    let headers = response.headers().clone();
    let bytes = to_bytes(response.into_body(), 4 * 1024 * 1024)
        .await
        .unwrap();
    (status, headers, bytes)
}

#[tokio::test]
async fn browser_descriptor_facets_and_thumbnail_reads_are_protected_and_path_free() {
    let (directory, service, router, id, cookie) = fixture().await;
    let before = std::fs::read(directory.path().join("metadata.db")).unwrap();
    for path in [
        "/api/v0/library",
        "/api/v0/authors",
        "/api/v0/series",
        "/api/v0/tags",
        "/api/v0/publishers",
        "/api/v0/custom-columns",
        "/api/v0/covers/thumbnails",
    ] {
        let (status, _, _) = request(&router, "GET", path, String::new(), None).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED, "{path}");
        let (status, _, value) = request(&router, "GET", path, String::new(), Some(&cookie)).await;
        assert_eq!(status, StatusCode::OK, "{path}: {value}");
        assert!(!value
            .to_string()
            .contains(directory.path().to_str().unwrap()));
        match path {
            "/api/v0/library" => {
                assert!(value["id"].as_str().is_some_and(|id| !id.is_empty()));
                assert_eq!(value["readOnly"], true);
            }
            "/api/v0/authors" => assert_eq!(value[0]["name"], "Test Author"),
            "/api/v0/series" => assert_eq!(value[0]["name"], "Contracts"),
            "/api/v0/tags" => assert_eq!(value[0]["name"], "Reference"),
            "/api/v0/publishers" => assert_eq!(value, json!([])),
            _ => {}
        }
    }
    let input = json!({"book_ids": [id, "99999"]});
    let (status, _, thumbnails) = request(
        &router,
        "POST",
        "/api/v0/covers/thumbnails",
        input.to_string(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{thumbnails}");
    assert_eq!(thumbnails.as_array().unwrap().len(), 1);
    assert_eq!(thumbnails[0]["width"], 300);
    assert_eq!(thumbnails[0]["height"], 450);
    let url = thumbnails[0]["url"].as_str().unwrap();
    assert!(
        url.starts_with(&format!("/api/v0/books/{id}/thumbnail?v=")),
        "{url}"
    );
    let (status, _, _) = asset_request(&router, "GET", url, None, None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let (status, headers, bytes) = asset_request(&router, "GET", url, None, Some(&cookie)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(headers["content-type"], "image/jpeg");
    assert_eq!(
        headers["cache-control"],
        "public, max-age=31536000, immutable"
    );
    let image = image::load_from_memory(&bytes).unwrap();
    assert_eq!((image.width(), image.height()), (300, 450));
    let (status, headers, _) = asset_request(
        &router,
        "GET",
        &format!("/api/v0/books/{id}/thumbnail"),
        None,
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(headers["cache-control"], "private, max-age=300");
    let (_, _, cached) = request(
        &router,
        "GET",
        "/api/v0/covers/thumbnails",
        String::new(),
        Some(&cookie),
    )
    .await;
    assert_eq!(cached, thumbnails);
    for input in [
        json!({"book_ids": vec!["1"; 201]}),
        json!({"book_ids": ["../1"]}),
    ] {
        let (status, _, _) = request(
            &router,
            "POST",
            "/api/v0/covers/thumbnails",
            input.to_string(),
            Some(&cookie),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
    }
    let (status, _, values) = request(
        &router,
        "GET",
        &format!("/api/v0/books/{id}/custom-values"),
        String::new(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(values, json!([]));
    let (status, _, _) = request(
        &router,
        "GET",
        "/api/v0/books/99999/custom-values",
        String::new(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(
        std::fs::read(directory.path().join("metadata.db")).unwrap(),
        before
    );
    service.stop().await;
}

#[tokio::test]
async fn returned_browser_asset_urls_support_authenticated_downloads_head_and_range() {
    let (_directory, service, router, id, cookie) = fixture().await;
    let (_, _, book) = request(
        &router,
        "GET",
        &format!("/api/v0/books/{id}"),
        String::new(),
        Some(&cookie),
    )
    .await;
    let url = book["file_list"][0]["Remote"]["url"].as_str().unwrap();
    let (status, _, _) = asset_request(&router, "GET", url, None, None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let (status, headers, bytes) = asset_request(&router, "GET", url, None, Some(&cookie)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(bytes, "HTTP contract");
    assert!(headers["content-disposition"]
        .to_str()
        .unwrap()
        .contains("attachment"));
    let (status, head, bytes) = asset_request(&router, "HEAD", url, None, Some(&cookie)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(head["content-length"], headers["content-length"]);
    assert!(bytes.is_empty());
    let (status, headers, bytes) =
        asset_request(&router, "GET", url, Some("bytes=0-3"), Some(&cookie)).await;
    assert_eq!(status, StatusCode::PARTIAL_CONTENT);
    assert_eq!(headers["content-range"], "bytes 0-3/13");
    assert_eq!(bytes, "HTTP");
    let (status, headers, _) =
        asset_request(&router, "GET", url, Some("bytes=99-100"), Some(&cookie)).await;
    assert_eq!(status, StatusCode::RANGE_NOT_SATISFIABLE);
    assert_eq!(headers["content-range"], "bytes */13");
    let cover_url = book["cover_image"]["url"].as_str().unwrap();
    let (status, headers, bytes) =
        asset_request(&router, "GET", cover_url, None, Some(&cookie)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(headers["content-type"], "image/jpeg");
    assert!(image::load_from_memory(&bytes).is_ok());
    for path in [
        format!("/api/v0/books/{id}/files/%2E%2E/metadata.db"),
        format!("/api/v0/books/{id}/files/epub/metadata.db"),
        "/api/v0/books/99999/cover".into(),
    ] {
        let (status, _, _) = asset_request(&router, "GET", &path, None, Some(&cookie)).await;
        assert!(status.is_client_error(), "{path}: {status}");
    }
    service.stop().await;
}

#[tokio::test]
async fn browser_hosting_serves_the_frontend_publicly_and_only_falls_back_for_html_routes() {
    let (directory, service, _, _, cookie) = fixture().await;
    let web = directory.path().join("web");
    std::fs::create_dir_all(web.join("assets")).unwrap();
    std::fs::write(web.join("index.html"), "<html>Citadel frontend</html>").unwrap();
    std::fs::write(web.join("assets/app.js"), "window.citadel = true;").unwrap();
    let source = Arc::new(CalibreCatalogSource::open(directory.path()).unwrap());
    let (_, access) = access(directory.path(), &source);
    let staging = api::Staging::open(
        directory.path().join("state/uploads"),
        api::UploadConfig::default(),
    )
    .unwrap();
    let router = through_proxy(api::router(
        source,
        &service,
        access,
        Some(&web),
        staging,
        metadata(),
    ));
    // The frontend is public so signed-out browsers can load the sign-in page.
    for (path, accept_html, expected, expected_body) in [
        ("/", true, 200, Some("<html>Citadel frontend</html>")),
        ("/books/1", true, 200, Some("<html>Citadel frontend</html>")),
        ("/assets/app.js", false, 200, Some("window.citadel = true;")),
        ("/assets/missing.js", true, 404, None),
        ("/api/v0/missing", true, 404, None),
        ("/books/1", false, 404, None),
        ("/%2e%2e/metadata.db", true, 404, None),
    ] {
        let mut request = Request::builder().uri(path);
        if accept_html {
            request = request.header("accept", "text/html");
        }
        let response = router
            .clone()
            .oneshot(request.body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(response.status().as_u16(), expected, "{path}");
        assert!(!response.headers().contains_key("www-authenticate"));
        assert_eq!(
            response.headers()["citadel-build"],
            citadel_server::release::BUILD,
            "{path}"
        );
        let body = to_bytes(response.into_body(), 1024 * 1024).await.unwrap();
        if let Some(expected) = expected_body {
            assert_eq!(body, expected, "{path}");
        }
    }
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(directory.path().join("metadata.db"), web.join("outside.db"))
            .unwrap();
        let (status, _, _) =
            asset_request(&router, "GET", "/outside.db", None, Some(&cookie)).await;
        assert_eq!(status, StatusCode::NOT_FOUND);
    }
    service.stop().await;
}

fn book_count(directory: &std::path::Path) -> usize {
    Library::open_read_only(directory)
        .unwrap()
        .books()
        .unwrap()
        .len()
}

#[tokio::test]
async fn read_only_library_refuses_deletes_and_keeps_every_byte() {
    let (directory, service, router, id, cookie) = fixture().await;
    let database_path = directory.path().join("metadata.db");
    let before = std::fs::read(&database_path).unwrap();
    let (status, _, library) = request(
        &router,
        "GET",
        "/api/v0/library",
        String::new(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(library["readOnly"], true);
    assert_eq!(library["canEdit"], false);
    let (status, _, error) = request(
        &router,
        "POST",
        "/api/v0/books/delete",
        json!({"book_ids": [id]}).to_string(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(error["code"], "readOnly");
    let (status, _, error) = request(
        &router,
        "DELETE",
        "/api/v0/authors/1",
        String::new(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(error["code"], "readOnly");
    for (method, path, body) in [
        (
            "PATCH",
            format!("/api/v0/books/{id}"),
            json!({"title": "Changed"}),
        ),
        (
            "POST",
            format!("/api/v0/books/{id}/identifiers"),
            json!({"label": "isbn", "value": "9780000000002"}),
        ),
        (
            "DELETE",
            format!("/api/v0/books/{id}/identifiers/1"),
            Value::Null,
        ),
        (
            "PUT",
            format!("/api/v0/books/{id}/custom-values/1"),
            json!({"value": null}),
        ),
        (
            "POST",
            format!("/api/v0/books/{id}/genres"),
            json!({"genres": ["Fiction"]}),
        ),
        (
            "POST",
            "/api/v0/authors".into(),
            json!({"authors": [{"name": "New", "sortable_name": null}]}),
        ),
        (
            "PATCH",
            "/api/v0/authors/1".into(),
            json!({"full_name": "Changed"}),
        ),
    ] {
        let body = if body.is_null() {
            String::new()
        } else {
            body.to_string()
        };
        let (status, _, error) = request(&router, method, &path, body, Some(&cookie)).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{method} {path}");
        assert_eq!(error["code"], "readOnly", "{method} {path}");
    }
    assert_eq!(std::fs::read(database_path).unwrap(), before);
    assert!(directory.path().join("Test Author").is_dir());
    service.stop().await;
}

/// Every route that changes the library, with a body it would accept.
fn library_writes(id: &str) -> Vec<(&'static str, String, Value)> {
    vec![
        (
            "POST",
            "/api/v0/books/delete".into(),
            json!({"book_ids": [id]}),
        ),
        ("DELETE", "/api/v0/authors/1".into(), Value::Null),
        (
            "PATCH",
            format!("/api/v0/books/{id}"),
            json!({"title": "Changed"}),
        ),
        (
            "POST",
            format!("/api/v0/books/{id}/identifiers"),
            json!({"label": "isbn", "value": "9780000000002"}),
        ),
        (
            "DELETE",
            format!("/api/v0/books/{id}/identifiers/1"),
            Value::Null,
        ),
        (
            "PUT",
            format!("/api/v0/books/{id}/custom-values/1"),
            json!({"value": null}),
        ),
        (
            "POST",
            format!("/api/v0/books/{id}/genres"),
            json!({"genres": ["Fiction"]}),
        ),
        (
            "POST",
            "/api/v0/authors".into(),
            json!({"authors": [{"name": "New", "sortable_name": null}]}),
        ),
        (
            "PATCH",
            "/api/v0/authors/1".into(),
            json!({"full_name": "Changed"}),
        ),
        (
            "POST",
            format!("/api/v0/books/{id}/cover"),
            json!({"coverId": "expired"}),
        ),
        (
            "PUT",
            format!("/api/v0/books/{id}/cover"),
            json!("not an image"),
        ),
        (
            "POST",
            "/api/v0/uploads".into(),
            json!({"fileName": "book.epub", "size": 10}),
        ),
    ]
}

#[tokio::test]
async fn view_only_grants_read_a_writable_library_but_change_nothing() {
    let (directory, service, router, id, editor) =
        fixture_opened(CalibreCatalogSource::open_writable, small_uploads()).await;
    let accounts = accounts(directory.path());
    let library_id = accounts.libraries().unwrap()[0].id.clone();
    accounts.create_user("viewer", "viewer-password").unwrap();
    accounts
        .grant("viewer", &library_id, LibraryPermission::View)
        .unwrap();
    let (_, viewer, _) = sign_in(&router, "viewer", "viewer-password").await;
    let viewer = viewer.unwrap();

    let (_, _, library) = request(
        &router,
        "GET",
        "/api/v0/library",
        String::new(),
        Some(&editor),
    )
    .await;
    assert_eq!(
        (library["readOnly"].clone(), library["canEdit"].clone()),
        (json!(false), json!(true))
    );
    let (status, _, library) = request(
        &router,
        "GET",
        "/api/v0/library",
        String::new(),
        Some(&viewer),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        (library["readOnly"].clone(), library["canEdit"].clone()),
        (json!(false), json!(false))
    );
    assert_eq!(
        book(&router, &viewer, &id).await["title"],
        "Shared Contract"
    );
    let (status, _, page) = request(
        &router,
        "POST",
        "/api/v0/books/query",
        query(json!(10)).to_string(),
        Some(&viewer),
    )
    .await;
    assert_eq!((status, page["total"].clone()), (StatusCode::OK, json!(1)));
    let (status, _, facets) = request(
        &router,
        "POST",
        "/api/v0/books/facets",
        query(Value::Null).to_string(),
        Some(&viewer),
    )
    .await;
    assert_eq!(
        (status, facets["total"].clone()),
        (StatusCode::OK, json!(1))
    );

    let database_path = directory.path().join("metadata.db");
    let before = std::fs::read(&database_path).unwrap();
    for (method, path, body) in library_writes(&id) {
        let (status, error) = send(&router, &viewer, method, &path, body).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{method} {path}: {error}");
        assert_eq!(error["code"], "readOnly", "{method} {path}");
        assert_eq!(
            error["message"], "You can view this library but not change it",
            "{method} {path}"
        );
    }
    assert_eq!(std::fs::read(&database_path).unwrap(), before);
    assert_eq!(book_count(directory.path()), 1);

    // Grants are read per request: an upload staged while the user could
    // edit can't be added once they can't, and can be once they can again.
    let staged = upload_whole(&router, &editor, "whole.epub", &epub_bytes()).await;
    let upload = staged["id"].as_str().unwrap().to_string();
    accounts
        .grant("reader", &library_id, LibraryPermission::View)
        .unwrap();
    let commit = format!("/api/v0/uploads/{upload}/commit");
    let (status, error) = send(&router, &editor, "POST", &commit, json!({"title": "Book"})).await;
    assert_eq!(
        (status, error["code"].as_str()),
        (StatusCode::FORBIDDEN, Some("readOnly"))
    );
    assert_eq!(book_count(directory.path()), 1);
    accounts
        .grant("reader", &library_id, LibraryPermission::Edit)
        .unwrap();
    let (status, added) = send(&router, &editor, "POST", &commit, json!({"title": "Book"})).await;
    assert_eq!(status, StatusCode::CREATED, "{added}");
    assert_eq!(book_count(directory.path()), 2);
    service.stop().await;
}

#[tokio::test]
async fn writable_library_deletes_books_and_their_folders_permanently() {
    let (directory, service, router, id, cookie) = fixture_opened(
        CalibreCatalogSource::open_writable,
        api::UploadConfig::default(),
    )
    .await;
    let (status, _, library) = request(
        &router,
        "GET",
        "/api/v0/library",
        String::new(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(library["readOnly"], false);
    let author_dir = directory.path().join("Test Author");
    assert!(author_dir.is_dir());

    let (status, _, _) = request(
        &router,
        "POST",
        "/api/v0/books/delete",
        json!({"book_ids": [id]}).to_string(),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let cross_origin = Request::builder()
        .method("POST")
        .uri("/api/v0/books/delete")
        .header("content-type", "application/json")
        .header("origin", "https://elsewhere.example.com")
        .header("cookie", &cookie)
        .body(Body::from(json!({"book_ids": [id]}).to_string()))
        .unwrap();
    let response = router.clone().oneshot(cross_origin).await.unwrap();
    assert_eq!(response.status(), StatusCode::FORBIDDEN);

    let (status, _, error) = request(
        &router,
        "POST",
        "/api/v0/books/delete",
        json!({"book_ids": [id, "999999"]}).to_string(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "{error}");
    assert_eq!(book_count(directory.path()), 1);
    assert!(author_dir.is_dir());

    let (status, _, authors) = request(
        &router,
        "GET",
        "/api/v0/authors",
        String::new(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let author_id = authors[0]["id"].as_str().unwrap().to_string();
    let (status, _, error) = request(
        &router,
        "DELETE",
        &format!("/api/v0/authors/{author_id}"),
        String::new(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{error}");

    let (status, _, outcome) = request(
        &router,
        "POST",
        "/api/v0/books/delete",
        json!({"book_ids": [id]}).to_string(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{outcome}");
    assert_eq!(outcome, json!({"deleted": 1, "folder_failures": []}));
    assert_eq!(book_count(directory.path()), 0);
    assert!(!author_dir.exists());
    assert!(!directory.path().join(".caltrash").exists());

    let (status, _, body) = request(
        &router,
        "DELETE",
        &format!("/api/v0/authors/{author_id}"),
        String::new(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{body}");
    let (_, _, authors) = request(
        &router,
        "GET",
        "/api/v0/authors",
        String::new(),
        Some(&cookie),
    )
    .await;
    assert_eq!(authors, json!([]));
    service.stop().await;
}

async fn send(
    router: &Router,
    cookie: &str,
    method: &str,
    path: &str,
    body: Value,
) -> (StatusCode, Value) {
    let body = if body.is_null() {
        String::new()
    } else {
        body.to_string()
    };
    let (status, _, value) = request(router, method, path, body, Some(cookie)).await;
    (status, value)
}

async fn book(router: &Router, cookie: &str, id: &str) -> Value {
    let (status, value) = send(
        router,
        cookie,
        "GET",
        &format!("/api/v0/books/{id}"),
        Value::Null,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{value}");
    value
}

#[tokio::test]
async fn writable_library_edits_books_and_authors_like_the_desktop() {
    let (_directory, service, router, id, cookie) = fixture_opened(
        CalibreCatalogSource::open_writable,
        api::UploadConfig::default(),
    )
    .await;
    let original_author = book(&router, &cookie, &id).await["author_list"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();

    let (status, body) = send(
        &router,
        &cookie,
        "PATCH",
        &format!("/api/v0/books/{id}"),
        json!({"title": "Edited Contract", "tag_list": ["Edited"], "is_read": true, "description": "<p>New</p>"}),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{body}");
    let edited = book(&router, &cookie, &id).await;
    assert_eq!(edited["title"], "Edited Contract");
    assert_eq!(edited["tag_list"], json!(["Edited"]));
    assert_eq!(edited["is_read"], true);
    assert_eq!(edited["description"], "<p>New</p>");
    assert_eq!(
        edited["series"], "Contracts",
        "fields left out stay as they are"
    );

    let (status, created) = send(
        &router,
        &cookie,
        "POST",
        "/api/v0/authors",
        json!({"authors": [{"name": "Second Author", "sortable_name": null}]}),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{created}");
    let second = created[0]["id"].as_str().unwrap().to_owned();
    assert_eq!(created[0]["name"], "Second Author");
    let (status, body) = send(
        &router,
        &cookie,
        "PATCH",
        &format!("/api/v0/books/{id}"),
        json!({"author_id_list": [original_author, second]}),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{body}");
    let names: Vec<_> = book(&router, &cookie, &id).await["author_list"]
        .as_array()
        .unwrap()
        .iter()
        .map(|author| author["name"].clone())
        .collect();
    assert_eq!(names, vec![json!("Test Author"), json!("Second Author")]);

    let (status, body) = send(
        &router,
        &cookie,
        "PATCH",
        &format!("/api/v0/authors/{second}"),
        json!({"full_name": "Renamed Author"}),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{body}");
    let (_, authors) = send(&router, &cookie, "GET", "/api/v0/authors", Value::Null).await;
    assert!(authors
        .as_array()
        .unwrap()
        .iter()
        .any(|author| author["name"] == "Renamed Author"));

    let identifiers = format!("/api/v0/books/{id}/identifiers");
    let (status, body) = send(
        &router,
        &cookie,
        "POST",
        &identifiers,
        json!({"label": "isbn", "value": "9780000000002"}),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{body}");
    let added = book(&router, &cookie, &id).await["identifier_list"][0].clone();
    assert_eq!(added["value"], "9780000000002");
    let (status, body) = send(
        &router,
        &cookie,
        "POST",
        &identifiers,
        json!({"label": "isbn", "value": "9780000000019", "existing_id": added["id"]}),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{body}");
    let replaced = book(&router, &cookie, &id).await["identifier_list"].clone();
    assert_eq!(replaced.as_array().unwrap().len(), 1);
    assert_eq!(replaced[0]["value"], "9780000000019");
    let (status, body) = send(
        &router,
        &cookie,
        "DELETE",
        &format!("{identifiers}/{}", added["id"]),
        Value::Null,
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{body}");
    assert_eq!(
        book(&router, &cookie, &id).await["identifier_list"],
        json!([])
    );

    let (status, body) = send(
        &router,
        &cookie,
        "POST",
        &format!("/api/v0/books/{id}/genres"),
        json!({"genres": ["Fiction"]}),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{body}");
    let (_, columns) = send(
        &router,
        &cookie,
        "GET",
        "/api/v0/custom-columns",
        Value::Null,
    )
    .await;
    let genres = columns
        .as_array()
        .unwrap()
        .iter()
        .find(|column| column["is_multiple"] == true)
        .expect("a genre column")["column_id"]
        .clone();
    let values = format!("/api/v0/books/{id}/custom-values");
    let genre_value = |values: &Value| {
        values
            .as_array()
            .unwrap()
            .iter()
            .find(|value| value["column_id"] == genres)
            .map(|value| value["value"].clone())
    };
    let (_, current) = send(&router, &cookie, "GET", &values, Value::Null).await;
    assert_eq!(
        genre_value(&current),
        Some(json!({"TextMultiple": ["Fiction"]}))
    );
    let (status, body) = send(
        &router,
        &cookie,
        "PUT",
        &format!("{values}/{genres}"),
        json!({"value": {"TextMultiple": ["Fiction", "Drama"]}}),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{body}");
    let (_, current) = send(&router, &cookie, "GET", &values, Value::Null).await;
    assert_eq!(
        genre_value(&current),
        Some(json!({"TextMultiple": ["Fiction", "Drama"]}))
    );
    let (status, body) = send(
        &router,
        &cookie,
        "PUT",
        &format!("{values}/{genres}"),
        json!({"value": null}),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{body}");
    let (_, current) = send(&router, &cookie, "GET", &values, Value::Null).await;
    assert_eq!(genre_value(&current), None);
    service.stop().await;
}

#[tokio::test]
async fn edits_refuse_unknown_books_identifiers_and_authors_without_changing_anything() {
    let (_directory, service, router, id, cookie) = fixture_opened(
        CalibreCatalogSource::open_writable,
        api::UploadConfig::default(),
    )
    .await;
    let (_, columns_before) = send(
        &router,
        &cookie,
        "GET",
        "/api/v0/custom-columns",
        Value::Null,
    )
    .await;
    let before = book(&router, &cookie, &id).await;

    for (method, path, body) in [
        (
            "PATCH",
            "/api/v0/books/999".to_owned(),
            json!({"title": "Ghost"}),
        ),
        (
            "POST",
            "/api/v0/books/999/genres".into(),
            json!({"genres": ["Fiction"]}),
        ),
        (
            "PUT",
            "/api/v0/books/999/custom-values/1".into(),
            json!({"value": null}),
        ),
        (
            "POST",
            "/api/v0/books/999/identifiers".into(),
            json!({"label": "isbn", "value": "1"}),
        ),
        (
            "DELETE",
            "/api/v0/books/999/identifiers/1".into(),
            Value::Null,
        ),
        (
            "POST",
            format!("/api/v0/books/{id}/identifiers"),
            json!({"label": "isbn", "value": "1", "existing_id": 999}),
        ),
        (
            "DELETE",
            format!("/api/v0/books/{id}/identifiers/999"),
            Value::Null,
        ),
        (
            "PATCH",
            "/api/v0/authors/999".into(),
            json!({"full_name": "Ghost"}),
        ),
    ] {
        let (status, error) = send(&router, &cookie, method, &path, body).await;
        assert_eq!(status, StatusCode::NOT_FOUND, "{method} {path}: {error}");
        assert_eq!(error["code"], "notFound", "{method} {path}");
    }

    for author_ids in [json!(["999"]), json!(["-1"]), json!(["not a number"])] {
        let (status, error) = send(
            &router,
            &cookie,
            "PATCH",
            &format!("/api/v0/books/{id}"),
            json!({"title": "Changed", "author_id_list": author_ids}),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{author_ids}: {error}");
        assert_eq!(error["code"], "invalidArgument");
    }

    for (method, path, body) in [
        ("PATCH", format!("/api/v0/books/{id}"), "{\"title\": 3}"),
        ("PATCH", format!("/api/v0/books/{id}"), "not json"),
        (
            "POST",
            format!("/api/v0/books/{id}/genres"),
            "{\"genres\": [], \"extra\": 1}",
        ),
        ("PUT", format!("/api/v0/books/{id}/custom-values/1"), "{}"),
    ] {
        let (status, _, error) = request(&router, method, &path, body.into(), Some(&cookie)).await;
        assert_eq!(
            status,
            StatusCode::BAD_REQUEST,
            "{method} {path} {body}: {error}"
        );
    }

    let (_, columns_after) = send(
        &router,
        &cookie,
        "GET",
        "/api/v0/custom-columns",
        Value::Null,
    )
    .await;
    assert_eq!(
        columns_after, columns_before,
        "no genre column for a missing book"
    );
    assert_eq!(book(&router, &cookie, &id).await, before);
    service.stop().await;
}

#[tokio::test]
async fn author_names_stay_unique_and_blank_names_and_titles_are_refused() {
    let (_directory, service, router, id, cookie) = fixture_opened(
        CalibreCatalogSource::open_writable,
        api::UploadConfig::default(),
    )
    .await;
    let (_, before) = send(&router, &cookie, "GET", "/api/v0/authors", Value::Null).await;
    let existing = before[0].clone();

    // Someone else already added this name: the existing author comes back.
    let (status, created) = send(
        &router,
        &cookie,
        "POST",
        "/api/v0/authors",
        json!({"authors": [{"name": "test author", "sortable_name": null}]}),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{created}");
    assert_eq!(created[0]["id"], existing["id"]);
    assert_eq!(created[0]["name"], existing["name"]);
    assert_eq!(created[0]["book_count"], 1);

    let (_, other) = send(
        &router,
        &cookie,
        "POST",
        "/api/v0/authors",
        json!({"authors": [{"name": "Second Author", "sortable_name": null}]}),
    )
    .await;
    let other = other[0]["id"].as_str().unwrap().to_owned();
    let (status, error) = send(
        &router,
        &cookie,
        "PATCH",
        &format!("/api/v0/authors/{other}"),
        json!({"full_name": "TEST AUTHOR"}),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT, "{error}");
    assert_eq!(
        error["message"],
        "Another author is already called Test Author"
    );
    // A change of case on the author's own name is fine.
    let (status, body) = send(
        &router,
        &cookie,
        "PATCH",
        &format!("/api/v0/authors/{other}"),
        json!({"full_name": "second author"}),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{body}");

    for (method, path, body) in [
        (
            "POST",
            "/api/v0/authors".to_owned(),
            json!({"authors": [{"name": "   ", "sortable_name": null}]}),
        ),
        (
            "PATCH",
            format!("/api/v0/authors/{other}"),
            json!({"full_name": " "}),
        ),
        (
            "PATCH",
            format!("/api/v0/books/{id}"),
            json!({"title": "  "}),
        ),
    ] {
        let (status, error) = send(&router, &cookie, method, &path, body).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{method} {path}: {error}");
        assert_eq!(error["code"], "invalidArgument");
    }

    // Deleting an author that's already gone succeeds.
    let (status, body) = send(
        &router,
        &cookie,
        "DELETE",
        "/api/v0/authors/999999",
        Value::Null,
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{body}");
    let (status, body) = send(
        &router,
        &cookie,
        "DELETE",
        &format!("/api/v0/authors/{other}"),
        Value::Null,
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{body}");
    let (status, body) = send(
        &router,
        &cookie,
        "DELETE",
        &format!("/api/v0/authors/{other}"),
        Value::Null,
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{body}");
    let (_, after) = send(&router, &cookie, "GET", "/api/v0/authors", Value::Null).await;
    assert_eq!(after, before);
    service.stop().await;
}

#[test]
fn committed_openapi_matches_routes() {
    let committed: Value = serde_json::from_str(include_str!("../../../api/openapi.json")).unwrap();
    assert_eq!(
        committed,
        serde_json::to_value(api::openapi()).unwrap(),
        "Run bun api:generate"
    );
}

#[tokio::test]
async fn thumbnail_descriptors_carry_cover_colours_and_thumbhash() {
    use base64::Engine;
    let (_directory, _service, router, id, cookie) = fixture().await;
    let (status, _, thumbnails) = request(
        &router,
        "POST",
        "/api/v0/covers/thumbnails",
        json!({"book_ids": [id]}).to_string(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{thumbnails}");
    let colors = &thumbnails[0]["cover_colors"];
    let palette = &colors["palette"];
    let dominant = &palette["dominant"];
    assert!((dominant["share"].as_f64().unwrap() - 1.0).abs() < 1e-9);
    // The fixture's cover is rgb(40, 80, 120), a blue at OKLab hue ~250°
    // (a few degrees off once it has been through JPEG).
    let hue = dominant["b"]
        .as_f64()
        .unwrap()
        .atan2(dominant["a"].as_f64().unwrap())
        .to_degrees()
        .rem_euclid(360.0);
    assert!((hue - 250.3).abs() < 5.0, "{hue}");
    assert_eq!(palette["secondary"], serde_json::Value::Null);
    let hash = base64::engine::general_purpose::STANDARD
        .decode(colors["thumbhash"].as_str().unwrap())
        .unwrap();
    assert!(!hash.is_empty());
    let (_, _, cached) = request(
        &router,
        "GET",
        "/api/v0/covers/thumbnails",
        String::new(),
        Some(&cookie),
    )
    .await;
    assert_eq!(cached, thumbnails);
}

#[tokio::test]
async fn missing_cover_does_not_fail_other_thumbnails() {
    let (directory, service, router, valid_id, cookie) = fixture().await;
    let mut library = Library::open(directory.path()).unwrap();
    let missing = library
        .add_book(BookAdd {
            title: "Missing cover".into(),
            author_names: vec!["Test Author".into()],
            tags: None,
            series: None,
            series_index: None,
            publisher: None,
            publication_date: None,
            rating: None,
            description: None,
            identifiers: Default::default(),
            language: None,
            file_paths: vec![],
        })
        .unwrap();
    let image = image::RgbImage::from_pixel(10, 10, image::Rgb([40, 80, 120]));
    let mut bytes = Vec::new();
    image::codecs::jpeg::JpegEncoder::new(&mut bytes)
        .encode_image(&image)
        .unwrap();
    library.set_book_cover(missing.id, bytes).unwrap();
    let cover = library.resolve_book_cover(missing.id).unwrap();
    std::fs::remove_file(cover.canonical_path()).unwrap();
    drop(library);
    let (status, _, thumbnails) = request(
        &router,
        "POST",
        "/api/v0/covers/thumbnails",
        json!({"book_ids": [valid_id, missing.id.as_i32().to_string()]}).to_string(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{thumbnails}");
    assert_eq!(thumbnails.as_array().unwrap().len(), 1);
    assert_eq!(thumbnails[0]["book_id"], valid_id);
    service.stop().await;
}

async fn session_request(
    router: &Router,
    method: &str,
    cookie: Option<&str>,
    origin: Option<&str>,
) -> axum::response::Response {
    let mut request = Request::builder().method(method).uri("/api/v0/session");
    if let Some(cookie) = cookie {
        request = request.header("cookie", cookie);
    }
    if let Some(origin) = origin {
        request = request.header("origin", origin);
    }
    router
        .clone()
        .oneshot(request.body(Body::empty()).unwrap())
        .await
        .unwrap()
}

#[tokio::test]
async fn browser_sessions_sign_in_report_the_user_and_sign_out() {
    let (directory, service, router, _, cookie) = fixture().await;
    let response = router
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/v0/session")
                .header("content-type", "application/json")
                .body(Body::from(
                    json!({"username": "Reader", "password": "secret-password"}).to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let set_cookie = response.headers()["set-cookie"].to_str().unwrap();
    for attribute in [
        "HttpOnly",
        "SameSite=Lax",
        "Path=/",
        "Secure",
        "Max-Age=2592000",
    ] {
        assert!(set_cookie.contains(attribute), "{set_cookie}");
    }

    let (status, _, session) = request(
        &router,
        "GET",
        "/api/v0/session",
        String::new(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(session["user"]["username"], "reader");
    assert_eq!(session["libraryAccess"], true);
    let (_, _, library) = request(
        &router,
        "GET",
        "/api/v0/library",
        String::new(),
        Some(&cookie),
    )
    .await;
    let accounts = accounts(directory.path());
    assert_eq!(
        library["id"],
        accounts.active_library().unwrap().unwrap().id
    );

    let (status, _, error) = request(&router, "GET", "/api/v0/session", String::new(), None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert_eq!(error["code"], "unauthorized");
    let (status, _, error) = sign_in(&router, "reader", "wrong-password").await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert_eq!(error["message"], "Incorrect username or password");

    let refused = session_request(
        &router,
        "DELETE",
        Some(&cookie),
        Some("https://evil.example"),
    )
    .await;
    assert_eq!(refused.status(), StatusCode::FORBIDDEN);
    let signed_out = session_request(&router, "DELETE", Some(&cookie), Some(PUBLIC_URL)).await;
    assert_eq!(signed_out.status(), StatusCode::NO_CONTENT);
    assert!(signed_out.headers()["set-cookie"]
        .to_str()
        .unwrap()
        .contains("Max-Age=0"));
    let (status, headers, _) = request(
        &router,
        "GET",
        "/api/v0/library",
        String::new(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert!(headers["set-cookie"]
        .to_str()
        .unwrap()
        .contains("Max-Age=0"));
    drop(accounts);
    service.stop().await;
}

#[tokio::test]
async fn users_without_a_grant_cannot_see_the_library_and_cross_origin_sign_in_is_refused() {
    let (directory, service, router, id, _) = fixture().await;
    let accounts = accounts(directory.path());
    accounts.create_user("kid", "kid-password").unwrap();
    let (status, cookie, session) = sign_in(&router, "kid", "kid-password").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(session["libraryAccess"], false);
    let cookie = cookie.unwrap();
    for path in [
        "/api/v0/library".to_string(),
        format!("/api/v0/books/{id}"),
        format!("/api/v0/books/{id}/cover"),
    ] {
        let (status, _, _) = asset_request(&router, "GET", &path, None, Some(&cookie)).await;
        assert_eq!(status, StatusCode::NOT_FOUND, "{path}");
    }

    let response = router
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/v0/session")
                .header("content-type", "application/json")
                .header("origin", "https://evil.example")
                .body(Body::from(
                    json!({"username": "reader", "password": "secret-password"}).to_string(),
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
    assert!(!response.headers().contains_key("set-cookie"));
    service.stop().await;
}

fn small_uploads() -> api::UploadConfig {
    api::UploadConfig {
        max_file_bytes: 1024 * 1024,
        chunk_bytes: 4096,
        max_staged_bytes: 2 * 1024 * 1024,
        max_uploads_per_user: 2,
        review_hours: 24,
    }
}

/// An EPUB with a title, two authors and a noisy cover, so it spans several
/// small chunks.
fn epub_bytes() -> Vec<u8> {
    use std::io::Write;
    use zip::{write::SimpleFileOptions, CompressionMethod, ZipWriter};
    let mut cover = image::RgbImage::new(240, 360);
    for (x, y, pixel) in cover.enumerate_pixels_mut() {
        *pixel = image::Rgb([((x * 7) ^ (y * 13)) as u8, (x * y) as u8, (y * 3) as u8]);
    }
    let mut cover_bytes = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut cover_bytes, 95)
        .encode_image(&cover)
        .unwrap();
    let mut zip = ZipWriter::new(std::io::Cursor::new(Vec::new()));
    let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    zip.start_file("mimetype", stored).unwrap();
    zip.write_all(b"application/epub+zip").unwrap();
    zip.start_file("META-INF/container.xml", stored).unwrap();
    zip.write_all(br#"<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>"#).unwrap();
    zip.start_file("content.opf", stored).unwrap();
    zip.write_all(br#"<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:isbn:9780000000002</dc:identifier><dc:title>Uploaded Book</dc:title><dc:creator>First Author</dc:creator><dc:creator>Second Author</dc:creator><dc:language>en</dc:language></metadata><manifest><item id="text" href="text.xhtml" media-type="application/xhtml+xml"/><item id="cover" href="cover.jpg" media-type="image/jpeg" properties="cover-image"/></manifest><spine><itemref idref="text"/></spine></package>"#).unwrap();
    zip.start_file("text.xhtml", stored).unwrap();
    zip.write_all(b"<html xmlns=\"http://www.w3.org/1999/xhtml\"><body><p>Text</p></body></html>")
        .unwrap();
    zip.start_file("cover.jpg", stored).unwrap();
    zip.write_all(&cover_bytes).unwrap();
    zip.finish().unwrap().into_inner()
}

async fn send_chunk(
    router: &Router,
    cookie: &str,
    id: &str,
    offset: usize,
    bytes: Vec<u8>,
) -> (StatusCode, Value) {
    let response = router
        .clone()
        .oneshot(
            Request::builder()
                .method("PATCH")
                .uri(format!("/api/v0/uploads/{id}/content"))
                .header("cookie", cookie)
                .header("content-type", "application/octet-stream")
                .header("upload-offset", offset.to_string())
                .body(Body::from(bytes))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status();
    let body = to_bytes(response.into_body(), 1024 * 1024).await.unwrap();
    (status, serde_json::from_slice(&body).unwrap())
}

async fn start_upload(
    router: &Router,
    cookie: &str,
    name: &str,
    size: usize,
) -> (StatusCode, Value) {
    let (status, _, body) = request(
        router,
        "POST",
        "/api/v0/uploads",
        json!({"fileName": name, "size": size}).to_string(),
        Some(cookie),
    )
    .await;
    (status, body)
}

#[tokio::test]
async fn uploads_stream_in_chunks_and_offer_metadata_and_cover_for_review() {
    let (directory, service, router, _, cookie) = uploads_fixture(small_uploads()).await;
    let epub = epub_bytes();
    assert!(epub.len() > 3 * 4096, "fixture spans several chunks");

    let (status, _, limits) = request(
        &router,
        "GET",
        "/api/v0/uploads",
        String::new(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(limits["chunkBytes"], 4096);
    assert_eq!(limits["maxFileBytes"], 1024 * 1024);
    assert_eq!(limits["uploads"], json!([]));

    let (status, upload) =
        start_upload(&router, &cookie, "C:\\Books\\uploaded.EPUB", epub.len()).await;
    assert_eq!(status, StatusCode::CREATED, "{upload}");
    assert_eq!(upload["fileName"], "uploaded.EPUB");
    assert_eq!(upload["receivedBytes"], 0);
    assert_eq!(upload["book"], Value::Null);
    let id = upload["id"].as_str().unwrap().to_string();

    let mut last = Value::Null;
    for (index, chunk) in epub.chunks(4096).enumerate() {
        let (status, body) = send_chunk(&router, &cookie, &id, index * 4096, chunk.to_vec()).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body["receivedBytes"], index * 4096 + chunk.len());
        last = body;
    }
    let book = &last["book"];
    assert_eq!(book["format"], "epub");
    assert_eq!(book["title"], "Uploaded Book");
    assert_eq!(
        book["authorNames"],
        json!(["First Author", "Second Author"])
    );
    assert_eq!(book["identifier"], "urn:isbn:9780000000002");
    assert_eq!(book["coverUrl"], format!("/api/v0/uploads/{id}/cover"));
    assert!(!last
        .to_string()
        .contains(directory.path().to_str().unwrap()));

    let cover = router
        .clone()
        .oneshot(
            Request::builder()
                .uri(format!("/api/v0/uploads/{id}/cover"))
                .header("cookie", &cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(cover.status(), StatusCode::OK);
    assert_eq!(cover.headers()["content-type"], "image/jpeg");
    let preview = to_bytes(cover.into_body(), 1024 * 1024).await.unwrap();
    assert!(image::load_from_memory(&preview).is_ok());

    let (status, done) = send_chunk(&router, &cookie, &id, epub.len(), vec![1]).await;
    assert_eq!(
        (status, done["code"].as_str()),
        (StatusCode::CONFLICT, Some("conflict"))
    );

    let staged = directory.path().join(format!("state/uploads/{id}.epub"));
    assert_eq!(std::fs::read(&staged).unwrap(), epub);
    let (status, _, _) = request(
        &router,
        "DELETE",
        &format!("/api/v0/uploads/{id}"),
        String::new(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert!(!staged.exists());
    let (status, _, _) = request(
        &router,
        "GET",
        &format!("/api/v0/uploads/{id}"),
        String::new(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    service.stop().await;
}

#[tokio::test]
async fn chunks_must_continue_at_the_offset_and_fit_the_chunk_size() {
    let (directory, service, router, _, cookie) = uploads_fixture(small_uploads()).await;
    let epub = epub_bytes();
    let (_, upload) = start_upload(&router, &cookie, "book.epub", epub.len()).await;
    let id = upload["id"].as_str().unwrap().to_string();

    let (status, error) = send_chunk(&router, &cookie, &id, 4096, epub[..4096].to_vec()).await;
    assert_eq!(
        (status, error["code"].as_str()),
        (StatusCode::CONFLICT, Some("conflict"))
    );
    assert!(error["message"].as_str().unwrap().contains("byte 0"));

    let (status, error) = send_chunk(&router, &cookie, &id, 0, epub[..4097].to_vec()).await;
    assert_eq!(
        (status, error["code"].as_str()),
        (StatusCode::PAYLOAD_TOO_LARGE, Some("tooLarge"))
    );

    // A chunk cut off partway leaves nothing behind, so it can be resent.
    let interrupted = futures_util::stream::iter([
        Ok::<_, std::io::Error>(epub[..2048].to_vec()),
        Err(std::io::Error::other("connection reset")),
    ]);
    let response = router
        .clone()
        .oneshot(
            Request::builder()
                .method("PATCH")
                .uri(format!("/api/v0/uploads/{id}/content"))
                .header("cookie", &cookie)
                .header("upload-offset", "0")
                .body(Body::from_stream(interrupted))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    let staged = directory.path().join(format!("state/uploads/{id}.epub"));
    assert_eq!(std::fs::metadata(&staged).unwrap().len(), 0);
    let (_, status_body, current) = request(
        &router,
        "GET",
        &format!("/api/v0/uploads/{id}"),
        String::new(),
        Some(&cookie),
    )
    .await;
    assert_eq!(current["receivedBytes"], 0, "{status_body:?}");

    let (status, body) = send_chunk(&router, &cookie, &id, 0, epub[..4096].to_vec()).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["receivedBytes"], 4096);
    service.stop().await;
}

#[tokio::test]
async fn a_cancelled_chunk_request_still_rolls_back_and_frees_the_upload() {
    use futures_util::StreamExt;

    let (directory, service, router, _, cookie) = uploads_fixture(small_uploads()).await;
    let epub = epub_bytes();
    let (_, upload) = start_upload(&router, &cookie, "book.epub", epub.len()).await;
    let id = upload["id"].as_str().unwrap().to_string();
    let staged = directory.path().join(format!("state/uploads/{id}.epub"));

    // The body stays open after its first half until the client goes away,
    // then fails the way a dropped connection does. The server asks for more
    // only once it has written the first half.
    let (asked_for_more, first_half_written) = tokio::sync::oneshot::channel::<()>();
    let (disconnect, disconnected) = tokio::sync::oneshot::channel::<()>();
    let body = futures_util::stream::iter([Ok::<_, std::io::Error>(epub[..2048].to_vec())]).chain(
        futures_util::stream::once(async move {
            let _ = asked_for_more.send(());
            let _ = disconnected.await;
            Err(std::io::Error::other("connection reset"))
        }),
    );
    let pending = router.clone().oneshot(
        Request::builder()
            .method("PATCH")
            .uri(format!("/api/v0/uploads/{id}/content"))
            .header("cookie", &cookie)
            .header("upload-offset", "0")
            .body(Body::from_stream(body))
            .unwrap(),
    );
    tokio::select! {
        response = pending => panic!("the chunk finished early: {response:?}"),
        written = first_half_written => written.unwrap(),
    }
    // The client gives up on that request and resends at once, before the
    // server has noticed: the resend waits for the rollback, then succeeds.
    drop(disconnect);
    let (status, body) = send_chunk(&router, &cookie, &id, 0, epub[..4096].to_vec()).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["receivedBytes"], 4096);
    assert_eq!(
        std::fs::metadata(&staged).unwrap().len(),
        4096,
        "nothing of the first try is left"
    );
    service.stop().await;
}

#[tokio::test]
async fn uploads_refuse_an_epub_refining_one_element_too_often() {
    let (directory, service, router, _, cookie) = uploads_fixture(small_uploads()).await;
    // 3,900 creators sharing an ID that 120 64,000-byte roles refine: the
    // reader once copied every role to every creator, 30 GB in all.
    let epub = libcalibre::__internals::epub::fixtures::shared_id_refinements(
        "creator", "role", 3_900, 120, 64_000,
    )
    .build();
    let (_, upload) = start_upload(&router, &cookie, "hostile.epub", epub.len()).await;
    let id = upload["id"].as_str().unwrap().to_string();
    let mut last = (StatusCode::OK, Value::Null);
    for (index, chunk) in epub.chunks(4096).enumerate() {
        last = send_chunk(&router, &cookie, &id, index * 4096, chunk.to_vec()).await;
        if last.0 != StatusCode::OK {
            break;
        }
    }
    let (status, error) = last;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{error}");
    assert_eq!(
        error["message"],
        "This EPUB's package file refines one element more than 64 times."
    );
    assert!(!directory
        .path()
        .join(format!("state/uploads/{id}.epub"))
        .exists());

    service.stop().await;
}

#[tokio::test]
async fn uploads_reject_unsupported_mislabelled_and_oversized_files() {
    let (_directory, service, router, _, cookie) = uploads_fixture(small_uploads()).await;
    let (status, error) = start_upload(&router, &cookie, "archive.zip", 10).await;
    assert_eq!(
        (status, error["code"].as_str()),
        (StatusCode::BAD_REQUEST, Some("invalidArgument"))
    );
    let (status, error) = start_upload(&router, &cookie, "huge.pdf", 1024 * 1024 + 1).await;
    assert_eq!(
        (status, error["code"].as_str()),
        (StatusCode::PAYLOAD_TOO_LARGE, Some("tooLarge"))
    );
    let (status, _) = start_upload(&router, &cookie, "empty.txt", 0).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    // A PDF named as an EPUB is refused on its first chunk and discarded.
    let pdf = b"%PDF-1.7 not really an epub".to_vec();
    let (_, upload) = start_upload(&router, &cookie, "book.epub", pdf.len()).await;
    let id = upload["id"].as_str().unwrap().to_string();
    let (status, error) = send_chunk(&router, &cookie, &id, 0, pdf).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(error["message"].as_str().unwrap().contains("EPUB"));
    let (status, _, _) = request(
        &router,
        "GET",
        &format!("/api/v0/uploads/{id}"),
        String::new(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    // A file without readable metadata is still offered, titled by its name.
    let (_, upload) = start_upload(&router, &cookie, "Field Notes.pdf", 9).await;
    let id = upload["id"].as_str().unwrap().to_string();
    let (status, body) = send_chunk(&router, &cookie, &id, 0, b"%PDF-1.7\n".to_vec()).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["book"]["title"], "Field Notes");
    assert_eq!(body["book"]["coverUrl"], Value::Null);

    // Each user may hold two uploads at once.
    let (status, _) = start_upload(&router, &cookie, "second.txt", 5).await;
    assert_eq!(status, StatusCode::CREATED);
    let (status, error) = start_upload(&router, &cookie, "third.txt", 5).await;
    assert_eq!(
        (status, error["code"].as_str()),
        (StatusCode::INSUFFICIENT_STORAGE, Some("storageFull"))
    );
    service.stop().await;
}

#[tokio::test]
async fn staged_space_is_reserved_when_an_upload_starts() {
    let mut uploads = small_uploads();
    uploads.max_uploads_per_user = 10;
    let (_directory, service, router, _, cookie) = uploads_fixture(uploads).await;
    let (status, _) = start_upload(&router, &cookie, "one.pdf", 1024 * 1024).await;
    assert_eq!(status, StatusCode::CREATED);
    let (status, _) = start_upload(&router, &cookie, "two.pdf", 1024 * 1024).await;
    assert_eq!(status, StatusCode::CREATED);
    let (status, error) = start_upload(&router, &cookie, "three.pdf", 1).await;
    assert_eq!(
        (status, error["code"].as_str()),
        (StatusCode::INSUFFICIENT_STORAGE, Some("storageFull"))
    );
    service.stop().await;
}

#[tokio::test]
async fn uploads_belong_to_their_user_and_require_a_same_origin_session() {
    let (directory, service, router, _, cookie) = uploads_fixture(small_uploads()).await;
    let (_, upload) = start_upload(&router, &cookie, "mine.txt", 5).await;
    let id = upload["id"].as_str().unwrap().to_string();

    let accounts = accounts(directory.path());
    let library_id = accounts.libraries().unwrap()[0].id.clone();
    accounts.create_user("other", "other-password").unwrap();
    accounts
        .grant("other", &library_id, LibraryPermission::Edit)
        .unwrap();
    let (_, other, _) = sign_in(&router, "other", "other-password").await;
    let other = other.unwrap();
    for (method, path) in [
        ("GET", format!("/api/v0/uploads/{id}")),
        ("DELETE", format!("/api/v0/uploads/{id}")),
        ("GET", format!("/api/v0/uploads/{id}/cover")),
    ] {
        let (status, _, _) = request(&router, method, &path, String::new(), Some(&other)).await;
        assert_eq!(status, StatusCode::NOT_FOUND, "{method} {path}");
    }
    let (status, _) = send_chunk(&router, &other, &id, 0, b"hello".to_vec()).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (_, _, list) = request(
        &router,
        "GET",
        "/api/v0/uploads",
        String::new(),
        Some(&other),
    )
    .await;
    assert_eq!(list["uploads"], json!([]));

    let (status, _) = send_chunk(&router, "citadel_session=nope", &id, 0, b"hello".to_vec()).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let response = router
        .clone()
        .oneshot(
            Request::builder()
                .method("PATCH")
                .uri(format!("/api/v0/uploads/{id}/content"))
                .header("cookie", &cookie)
                .header("origin", "https://elsewhere.example")
                .header("upload-offset", "0")
                .body(Body::from("hello"))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
    service.stop().await;
}

#[test]
fn opening_the_staging_area_clears_files_from_earlier_runs() {
    let directory = tempfile::tempdir().unwrap();
    let uploads = directory.path().join("uploads");
    std::fs::create_dir_all(uploads.join("nested")).unwrap();
    std::fs::write(uploads.join("0123.epub"), b"left over").unwrap();
    api::Staging::open(uploads.clone(), api::UploadConfig::default()).unwrap();
    assert_eq!(std::fs::read_dir(&uploads).unwrap().count(), 0);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(&uploads).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o700);
    }
}

async fn upload_whole(router: &Router, cookie: &str, name: &str, bytes: &[u8]) -> Value {
    let (status, upload) = start_upload(router, cookie, name, bytes.len()).await;
    assert_eq!(status, StatusCode::CREATED, "{upload}");
    let id = upload["id"].as_str().unwrap().to_string();
    let mut last = upload;
    for (index, chunk) in bytes.chunks(4096).enumerate() {
        let (status, body) = send_chunk(router, cookie, &id, index * 4096, chunk.to_vec()).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        last = body;
    }
    last
}

#[tokio::test]
async fn committing_an_upload_adds_it_to_the_library_with_the_reviewed_metadata() {
    let (directory, service, router, _, cookie) =
        fixture_opened(CalibreCatalogSource::open_writable, small_uploads()).await;
    let staged = upload_whole(&router, &cookie, "uploaded.epub", &epub_bytes()).await;
    let id = staged["id"].as_str().unwrap().to_string();

    let commit = json!({
        "title": "  Reviewed Title ",
        "authorNames": ["First Author", " ", "Third Author"],
        "identifier": "urn:isbn:978-0-00-000000-2",
        "publisher": "Small Press",
        "language": "en",
        "tags": ["Fiction", ""],
        "publicationDate": "2021-03-04"
    });
    let (status, _, book) = request(
        &router,
        "POST",
        &format!("/api/v0/uploads/{id}/commit"),
        commit.to_string(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{book}");
    assert_eq!(book["title"], "Reviewed Title");
    let authors: Vec<&str> = book["author_list"]
        .as_array()
        .unwrap()
        .iter()
        .map(|author| author["name"].as_str().unwrap())
        .collect();
    assert_eq!(authors, ["First Author", "Third Author"]);
    assert!(book.to_string().contains("9780000000002"), "{book}");
    let (_, _, publishers) = request(
        &router,
        "GET",
        "/api/v0/publishers",
        String::new(),
        Some(&cookie),
    )
    .await;
    assert!(
        publishers.to_string().contains("Small Press"),
        "{publishers}"
    );
    assert!(!book
        .to_string()
        .contains(directory.path().to_str().unwrap()));

    // The library now holds the file and its cover; staging is empty.
    let book_id = book["id"].as_str().unwrap();
    let (status, _, fetched) = request(
        &router,
        "GET",
        &format!("/api/v0/books/{book_id}"),
        String::new(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{fetched}");
    assert!(
        fetched.to_string().contains("/files/EPUB/")
            || fetched.to_string().contains("/files/epub/"),
        "{fetched}"
    );
    let cover = router
        .clone()
        .oneshot(
            Request::builder()
                .uri(format!("/api/v0/books/{book_id}/cover"))
                .header("cookie", &cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(cover.status(), StatusCode::OK);
    assert_eq!(
        std::fs::read_dir(directory.path().join("state/uploads"))
            .unwrap()
            .count(),
        0
    );
    let (status, _, _) = request(
        &router,
        "GET",
        &format!("/api/v0/uploads/{id}"),
        String::new(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    service.stop().await;
}

#[tokio::test]
async fn finished_uploads_wait_a_review_window_and_survive_a_restart() {
    let (directory, service, router, _, cookie) =
        fixture_opened(CalibreCatalogSource::open_writable, small_uploads()).await;
    let staged = upload_whole(&router, &cookie, "uploaded.epub", &epub_bytes()).await;
    let id = staged["id"].as_str().unwrap().to_string();
    let expires_at = chrono::DateTime::parse_from_rfc3339(staged["expiresAt"].as_str().unwrap())
        .unwrap()
        .with_timezone(&chrono::Utc);
    let window = expires_at - chrono::Utc::now();
    assert!(
        window > chrono::Duration::hours(24) - chrono::Duration::minutes(1)
            && window <= chrono::Duration::hours(24),
        "{window}"
    );
    let (status, _, list) = request(
        &router,
        "GET",
        "/api/v0/uploads",
        String::new(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(list["reviewSeconds"], 24 * 60 * 60);

    // A new staging area over the same directory stands in for a restart.
    let source = Arc::new(CalibreCatalogSource::open_writable(directory.path()).unwrap());
    let (_, access) = access(directory.path(), &source);
    let staging =
        api::Staging::open(directory.path().join("state/uploads"), small_uploads()).unwrap();
    let restarted = through_proxy(api::router(
        source,
        &service,
        access,
        None,
        staging,
        metadata(),
    ));
    let (status, _, restored) = request(
        &restarted,
        "GET",
        &format!("/api/v0/uploads/{id}"),
        String::new(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{restored}");
    assert_eq!(restored["book"]["title"], "Uploaded Book");
    assert_eq!(restored["expiresAt"], staged["expiresAt"]);
    let (status, _, book) = request(
        &restarted,
        "POST",
        &format!("/api/v0/uploads/{id}/commit"),
        json!({"title": "Uploaded Book"}).to_string(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{book}");
    assert_eq!(
        std::fs::read_dir(directory.path().join("state/uploads"))
            .unwrap()
            .count(),
        0
    );
    service.stop().await;
}

#[tokio::test]
async fn possible_duplicates_are_listed_and_never_refused() {
    let (directory, service, router, _, cookie) =
        fixture_opened(CalibreCatalogSource::open_writable, small_uploads()).await;
    let first = upload_whole(&router, &cookie, "uploaded.epub", &epub_bytes()).await;
    assert_eq!(first["matches"], json!([]));
    assert_eq!(
        first["book"]["matchKeys"],
        json!({"isbn": "9780000000002", "titleAuthors": "uploaded book|author first & author second"})
    );
    let first = format!("/api/v0/uploads/{}/commit", first["id"].as_str().unwrap());
    let reviewed = json!({"title": "Uploaded Book", "authorNames": ["First Author"],
        "identifier": "978-0-00-000000-2"});
    let (status, added) = send(&router, &cookie, "POST", &first, reviewed.clone()).await;
    assert_eq!(status, StatusCode::CREATED, "{added}");
    let existing = added["id"].as_str().unwrap().to_string();

    let staged = upload_whole(&router, &cookie, "uploaded.epub", &epub_bytes()).await;
    let upload = format!("/api/v0/uploads/{}", staged["id"].as_str().unwrap());
    let found = &staged["matches"][0];
    assert_eq!(found["id"], existing.as_str());
    assert_eq!(found["reason"], "isbn");
    assert_eq!(found["formats"], json!(["EPUB"]));
    assert_eq!(found["isbn"], "9780000000002");
    assert_eq!(found["authorNames"], json!(["First Author"]));
    assert!(found["coverUrl"].is_string() && found["added"].is_string());
    let (_, fetched) = send(&router, &cookie, "GET", &upload, Value::Null).await;
    assert_eq!(fetched["matches"][0]["id"], existing.as_str());
    let (_, listed) = send(&router, &cookie, "GET", "/api/v0/uploads", Value::Null).await;
    assert_eq!(listed["uploads"][0]["matches"][0]["reason"], "isbn");

    let (status, found) = send(
        &router,
        &cookie,
        "POST",
        "/api/v0/books/matches",
        json!({"title": "uploaded book!", "authorNames": ["Author, First"]}),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{found}");
    assert_eq!(found[0]["reason"], "titleAndAuthor");
    let (_, found) = send(
        &router,
        &cookie,
        "POST",
        "/api/v0/books/matches",
        json!({"title": "Uploaded Book", "authorNames": ["Somebody Else"]}),
    )
    .await;
    assert_eq!(found, json!([]));
    let (status, _) = send(
        &router,
        &cookie,
        "POST",
        "/api/v0/books/matches",
        json!({"title": "Uploaded Book", "allowDuplicate": true}),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let before = book_count(directory.path());
    let (status, added) = send(
        &router,
        &cookie,
        "POST",
        &format!("{upload}/commit"),
        reviewed,
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{added}");
    assert_eq!(book_count(directory.path()), before + 1);
    service.stop().await;
}

#[tokio::test]
async fn commits_add_several_files_as_one_book_or_to_an_existing_one() {
    let (directory, service, router, _, cookie) =
        fixture_opened(CalibreCatalogSource::open_writable, small_uploads()).await;
    let epub = upload_whole(&router, &cookie, "uploaded.epub", &epub_bytes()).await;
    let text = upload_whole(&router, &cookie, "uploaded.txt", b"Plain text").await;
    let epub = epub["id"].as_str().unwrap().to_string();
    let text = text["id"].as_str().unwrap().to_string();
    let before = book_count(directory.path());

    let (status, _) = send(
        &router,
        &cookie,
        "POST",
        &format!("/api/v0/uploads/{epub}/commit"),
        json!({"title": "Two Formats", "also": [text, "0123456789abcdef0123456789abcdef"]}),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "all are added or none");
    let (status, added) = send(
        &router,
        &cookie,
        "POST",
        &format!("/api/v0/uploads/{epub}/commit"),
        json!({"title": "Two Formats", "also": [text, epub]}),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{added}");
    assert_eq!(added["title"], "Two Formats");
    assert_eq!(added["file_list"].as_array().unwrap().len(), 2);
    assert_eq!(book_count(directory.path()), before + 1);
    let (status, _) = send(
        &router,
        &cookie,
        "GET",
        &format!("/api/v0/uploads/{text}"),
        Value::Null,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "both uploads were added");
    let book_id = added["id"].as_str().unwrap().to_string();

    let pdf_bytes = b"%PDF-1.4 a replacement".to_vec();
    let replacement = upload_whole(&router, &cookie, "replacement.txt", b"Newer text").await;
    let pdf = upload_whole(&router, &cookie, "extra.pdf", &pdf_bytes).await;
    let (status, joined) = send(
        &router,
        &cookie,
        "POST",
        &format!(
            "/api/v0/uploads/{}/commit",
            replacement["id"].as_str().unwrap()
        ),
        json!({"also": [pdf["id"]], "addTo": {"kind": "existingBook", "bookId": book_id}}),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{joined}");
    assert_eq!(joined["id"], book_id.as_str());
    assert_eq!(joined["title"], "Two Formats");
    assert_eq!(joined["file_list"].as_array().unwrap().len(), 3);
    assert_eq!(book_count(directory.path()), before + 1);
    let mut library = Library::open_read_only(directory.path()).unwrap();
    let book = library
        .get_book(book_id.parse::<i32>().unwrap().into())
        .unwrap();
    let text_file = book.files.iter().find(|file| file.format == "TXT").unwrap();
    let text_path = directory
        .path()
        .join(&book.book_dir_path)
        .join(format!("{}.txt", text_file.name));
    assert_eq!(std::fs::read_to_string(text_path).unwrap(), "Newer text");

    let orphan = upload_whole(&router, &cookie, "orphan.txt", b"Orphan").await;
    let (status, _) = send(
        &router,
        &cookie,
        "POST",
        &format!("/api/v0/uploads/{}/commit", orphan["id"].as_str().unwrap()),
        json!({"addTo": {"kind": "existingBook", "bookId": "99999"}}),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = send(
        &router,
        &cookie,
        "GET",
        &format!("/api/v0/uploads/{}", orphan["id"].as_str().unwrap()),
        Value::Null,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "a failed commit keeps the upload");
    service.stop().await;
}

#[tokio::test]
async fn commits_need_a_finished_upload_a_title_its_owner_and_a_writable_library() {
    let (directory, service, router, _, cookie) =
        fixture_opened(CalibreCatalogSource::open_writable, small_uploads()).await;
    let epub = epub_bytes();
    let (_, upload) = start_upload(&router, &cookie, "partial.epub", epub.len()).await;
    let partial = upload["id"].as_str().unwrap().to_string();
    let commit = |title: &str| json!({"title": title}).to_string();
    let (status, _, error) = request(
        &router,
        "POST",
        &format!("/api/v0/uploads/{partial}/commit"),
        commit("Book"),
        Some(&cookie),
    )
    .await;
    assert_eq!(
        (status, error["code"].as_str()),
        (StatusCode::CONFLICT, Some("conflict"))
    );

    let staged = upload_whole(&router, &cookie, "whole.epub", &epub).await;
    let id = staged["id"].as_str().unwrap().to_string();
    let (status, _, _) = request(
        &router,
        "POST",
        &format!("/api/v0/uploads/{id}/commit"),
        commit("  "),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let accounts = accounts(directory.path());
    let library_id = accounts.libraries().unwrap()[0].id.clone();
    accounts.create_user("other", "other-password").unwrap();
    accounts
        .grant("other", &library_id, LibraryPermission::Edit)
        .unwrap();
    let (_, other, _) = sign_in(&router, "other", "other-password").await;
    let (status, _, _) = request(
        &router,
        "POST",
        &format!("/api/v0/uploads/{id}/commit"),
        commit("Book"),
        other.as_deref(),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    // A failed commit leaves the upload in place to try again.
    let (status, _, book) = request(
        &router,
        "POST",
        &format!("/api/v0/uploads/{id}/commit"),
        commit("Book"),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{book}");
    service.stop().await;

    let (_directory, service, router, _, cookie) =
        fixture_opened(CalibreCatalogSource::open, small_uploads()).await;
    let (_, _, library) = request(
        &router,
        "GET",
        "/api/v0/library",
        String::new(),
        Some(&cookie),
    )
    .await;
    assert_eq!(library["readOnly"], true);
    let (status, error) = start_upload(&router, &cookie, "whole.epub", epub.len()).await;
    assert_eq!(
        (status, error["code"].as_str()),
        (StatusCode::FORBIDDEN, Some("readOnly"))
    );
    service.stop().await;
}

/// Stands in for Open Library, counting the requests that reach it.
/// Open Library and Hardcover stand-ins, answered in-process.
async fn fake_openlibrary() -> (Provider, Arc<std::sync::atomic::AtomicUsize>) {
    use axum::{extract::State, routing::get};
    let hits = Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let router = axum::Router::new()
        .route(
            "/search.json",
            get(
                |State(hits): State<Arc<std::sync::atomic::AtomicUsize>>,
                 axum::extract::RawQuery(query): axum::extract::RawQuery| async move {
                    hits.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                    if query.unwrap_or_default().contains("q=broken") {
                        return (StatusCode::BAD_GATEWAY, "upstream down").into_response();
                    }
                    axum::Json(json!({"docs": [{
                        "key": "/works/OL893415W", "title": "Dune", "author_name": ["Frank Herbert"],
                        "first_publish_year": 1965, "cover_i": 11481354, "edition_key": ["OL26242482M"]
                    }]}))
                    .into_response()
                },
            ),
        )
        .route(
            "/api/books",
            get(|State(hits): State<Arc<std::sync::atomic::AtomicUsize>>| async move {
                hits.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                axum::Json(json!({"ISBN:9780553103540": {"title": "A Game of Thrones", "key": "/books/OL7826547M"}}))
            }),
        )
        .route("/graphql", axum::routing::post(fake_hardcover))
        .route(
            "/img/cover.jpg",
            get(|| async {
                (
                    [("content-type", "image/jpeg")],
                    jpeg(Rgb([200, 30, 30]), 800, 1200),
                )
            }),
        )
        .with_state(hits.clone());
    (
        (
            "http://127.0.0.1".to_string(),
            Arc::new(citadel_host::RouterHttp::new(router)),
        ),
        hits,
    )
}

use axum::response::IntoResponse;
use image::Rgb;

fn jpeg(colour: Rgb<u8>, width: u32, height: u32) -> Vec<u8> {
    let mut bytes = Vec::new();
    image::codecs::jpeg::JpegEncoder::new(&mut bytes)
        .encode_image(&image::RgbImage::from_pixel(width, height, colour))
        .unwrap();
    bytes
}

async fn raw(
    router: &Router,
    method: &str,
    path: &str,
    body: Vec<u8>,
    content_type: &str,
    cookie: &str,
) -> (StatusCode, axum::http::HeaderMap, Vec<u8>) {
    let response = router
        .clone()
        .oneshot(
            Request::builder()
                .method(method)
                .uri(path)
                .header("content-type", content_type)
                .header("origin", PUBLIC_URL)
                .header("cookie", cookie)
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status();
    let headers = response.headers().clone();
    let body = to_bytes(response.into_body(), 64 * 1024 * 1024)
        .await
        .unwrap()
        .to_vec();
    (status, headers, body)
}

/// Accepts only the token `good`, the way Hasura reports a bad JWT.
async fn fake_hardcover(
    headers: axum::http::HeaderMap,
    axum::Json(body): axum::Json<Value>,
) -> axum::Json<Value> {
    let host = headers
        .get("host")
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default()
        .to_string();
    if headers
        .get("authorization")
        .and_then(|value| value.to_str().ok())
        != Some("Bearer good")
    {
        return axum::Json(
            json!({"errors": [{"message": "Could not verify JWT: JWSError", "extensions": {"code": "invalid-jwt"}}]}),
        );
    }
    if body["query"].as_str().unwrap_or_default().contains("me {") {
        return axum::Json(json!({"data": {"me": [{"id": 7, "username": "reader-hc"}]}}));
    }
    axum::Json(
        json!({"data": {"search": {"ids": ["1"], "results": {"hits": [
            {"document": {"id": 1, "title": "Dune", "isbns": [], "contributions": [], "genres": [],
            "image": {"url": format!("http://{host}/img/cover.jpg")}}}
        ]}}}}),
    )
}

#[tokio::test]
async fn metadata_lookups_are_signed_in_cached_and_rate_limited_per_user() {
    let (provider, hits) = fake_openlibrary().await;
    let config: api::MetadataConfig =
        serde_json::from_value(json!({"search": {"perUserPerMinute": 3}})).unwrap();
    let (_directory, service, router, _, cookie) = fixture_with_metadata(
        CalibreCatalogSource::open,
        api::UploadConfig::default(),
        metadata_at(provider, config),
    )
    .await;
    let get = |path: &str, cookie: Option<&str>| {
        let path = path.to_string();
        let cookie = cookie.map(String::from);
        let router = router.clone();
        async move { request(&router, "GET", &path, String::new(), cookie.as_deref()).await }
    };

    let (status, _, _) = get("/api/v0/metadata/search?provider=openlibrary&q=dune", None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    let (status, _, books) = get(
        "/api/v0/metadata/search?provider=openlibrary&q=dune",
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{books}");
    assert_eq!(books[0]["title"], "Dune");
    assert_eq!(books[0]["provider"], "openlibrary");
    let (_, _, again) = get(
        "/api/v0/metadata/search?provider=openlibrary&q=%20DUNE%20",
        Some(&cookie),
    )
    .await;
    assert_eq!(again, books);
    assert_eq!(hits.load(std::sync::atomic::Ordering::SeqCst), 1, "cached");

    let (status, _, books) = get(
        "/api/v0/metadata/isbn/0-553-10354-7?provider=openlibrary",
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{books}");
    assert_eq!(books[0]["isbn"], "0553103547");

    for (path, expected) in [
        (
            "/api/v0/metadata/search?provider=nope&q=dune",
            StatusCode::BAD_REQUEST,
        ),
        ("/api/v0/metadata/search?q=dune", StatusCode::BAD_REQUEST),
        (
            "/api/v0/metadata/isbn/not-an-isbn?provider=loc",
            StatusCode::BAD_REQUEST,
        ),
        (
            "/api/v0/metadata/search?provider=hardcover&q=dune",
            StatusCode::BAD_REQUEST,
        ),
    ] {
        let (status, _, error) = get(path, Some(&cookie)).await;
        assert_eq!(status, expected, "{path}: {error}");
        assert_eq!(error["code"], "invalidArgument");
    }

    let (status, _, error) = get(
        "/api/v0/metadata/search?provider=openlibrary&q=broken",
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    assert!(!error["message"].as_str().unwrap().contains("127.0.0.1"));

    let (status, headers, error) = get(
        "/api/v0/metadata/search?provider=openlibrary&q=fourth",
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::TOO_MANY_REQUESTS, "{error}");
    assert_eq!(error["code"], "rateLimited");
    assert_eq!(headers["retry-after"], "20");
    let (status, _, _) = get(
        "/api/v0/metadata/search?provider=openlibrary&q=dune",
        Some(&cookie),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "cached answers don't spend the limit"
    );

    let (status, _, providers) = get("/api/v0/metadata/providers", Some(&cookie)).await;
    assert_eq!(status, StatusCode::OK);
    let hardcover = providers
        .as_array()
        .unwrap()
        .iter()
        .find(|provider| provider["provider"] == "hardcover")
        .unwrap();
    assert_eq!(hardcover["requiresKey"], true);
    assert_eq!(hardcover["available"], false);
    let loc = providers
        .as_array()
        .unwrap()
        .iter()
        .find(|provider| provider["provider"] == "loc")
        .unwrap();
    assert_eq!(loc["available"], true);
    service.stop().await;
}

#[tokio::test]
async fn provider_keys_are_verified_saved_per_user_and_never_returned() {
    let (provider, _) = fake_openlibrary().await;
    let (_directory, service, router, _, cookie) = fixture_with_metadata(
        CalibreCatalogSource::open,
        api::UploadConfig::default(),
        metadata_at(provider, api::MetadataConfig::default()),
    )
    .await;
    let call = |method: &str, path: &str, body: Value| {
        let (method, path, router, cookie) = (
            method.to_string(),
            path.to_string(),
            router.clone(),
            cookie.clone(),
        );
        async move {
            let body = if body.is_null() {
                String::new()
            } else {
                body.to_string()
            };
            request(&router, &method, &path, body, Some(&cookie)).await
        }
    };
    let hardcover = |providers: &Value| {
        providers
            .as_array()
            .unwrap()
            .iter()
            .find(|provider| provider["provider"] == "hardcover")
            .unwrap()
            .clone()
    };

    let (_, _, providers) = call("GET", "/api/v0/metadata/providers", Value::Null).await;
    assert_eq!(hardcover(&providers)["available"], false);
    assert!(hardcover(&providers)["unavailableReason"]
        .as_str()
        .unwrap()
        .contains("under Account in Settings"));
    let (status, _, error) = call(
        "GET",
        "/api/v0/metadata/search?provider=hardcover&q=dune",
        Value::Null,
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{error}");

    let key_path = "/api/v0/account/provider-credentials/hardcover";
    let (status, _, error) = call("PUT", key_path, json!({"secret": "wrong"})).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(error["message"].as_str().unwrap().contains("didn't accept"));
    let (_, _, listed) = call("GET", "/api/v0/account/provider-credentials", Value::Null).await;
    assert_eq!(listed, json!([]));

    let (status, _, saved) = call("PUT", key_path, json!({"secret": " Bearer good "})).await;
    assert_eq!(status, StatusCode::OK, "{saved}");
    assert_eq!(saved["accountName"], "reader-hc");
    assert_eq!(saved["needsReentry"], false);
    let (_, _, listed) = call("GET", "/api/v0/account/provider-credentials", Value::Null).await;
    assert_eq!(listed.as_array().unwrap().len(), 1);
    assert!(!listed.to_string().contains("good"), "{listed}");

    let (_, _, providers) = call("GET", "/api/v0/metadata/providers", Value::Null).await;
    assert_eq!(hardcover(&providers)["available"], true);
    let (status, _, books) = call(
        "GET",
        "/api/v0/metadata/search?provider=hardcover&q=dune",
        Value::Null,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{books}");
    assert_eq!(books[0]["title"], "Dune");
    let (status, _, tested) = call(
        "POST",
        "/api/v0/metadata/providers/hardcover/test",
        Value::Null,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(tested["is_valid"], true);

    let (status, _, _) = call(
        "PUT",
        "/api/v0/account/provider-credentials/loc",
        json!({"secret": "anything"}),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let (status, _, _) = call("DELETE", key_path, Value::Null).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (status, _, _) = call("DELETE", key_path, Value::Null).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _, _) = call(
        "GET",
        "/api/v0/metadata/search?provider=hardcover&q=dune2",
        Value::Null,
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let (status, _, _) = request(
        &router,
        "GET",
        "/api/v0/account/provider-credentials",
        String::new(),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    service.stop().await;
}

#[tokio::test]
async fn covers_are_previewed_and_applied_by_id_never_by_url() {
    let (provider, _) = fake_openlibrary().await;
    let config: api::MetadataConfig =
        serde_json::from_value(json!({"maxImageBytes": 2 * 1024 * 1024})).unwrap();
    let (_directory, service, router, id, cookie) = fixture_with_metadata(
        CalibreCatalogSource::open_writable,
        api::UploadConfig::default(),
        metadata_at(provider.clone(), config.clone()),
    )
    .await;
    let call = |method: &str, path: &str, body: Value| {
        let (method, path, router, cookie) = (
            method.to_string(),
            path.to_string(),
            router.clone(),
            cookie.clone(),
        );
        async move {
            let body = if body.is_null() {
                String::new()
            } else {
                body.to_string()
            };
            request(&router, &method, &path, body, Some(&cookie)).await
        }
    };
    let (status, _, _) = call(
        "PUT",
        "/api/v0/account/provider-credentials/hardcover",
        json!({"secret": "good"}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let (_, _, books) = call(
        "GET",
        "/api/v0/metadata/search?provider=hardcover&q=dune",
        Value::Null,
    )
    .await;
    assert!(!books.to_string().contains("127.0.0.1"), "{books}");
    let cover_id = books[0]["cover_id"].as_str().unwrap().to_string();

    let (status, headers, preview) = raw(
        &router,
        "GET",
        &format!("/api/v0/metadata/covers/{cover_id}/preview"),
        Vec::new(),
        "application/json",
        &cookie,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(headers["content-type"], "image/jpeg");
    assert_eq!(headers["cache-control"], "private, max-age=180");
    let decoded = image::load_from_memory(&preview).unwrap();
    assert_eq!((decoded.width(), decoded.height()), (400, 600));

    let (status, _, _) = call(
        "POST",
        &format!("/api/v0/metadata/covers/{cover_id}/prefetch"),
        Value::Null,
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    let cover_path = format!("/api/v0/books/{id}/cover");
    let (status, _, before) = raw(
        &router,
        "GET",
        &cover_path,
        Vec::new(),
        "application/json",
        &cookie,
    )
    .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "GET still served by the asset route"
    );
    let (status, _, error) = call("POST", &cover_path, json!({"coverId": cover_id})).await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{error}");
    let (_, _, after) = raw(
        &router,
        "GET",
        &cover_path,
        Vec::new(),
        "application/json",
        &cookie,
    )
    .await;
    assert_ne!(before, after);
    let applied = image::load_from_memory(&after).unwrap();
    assert_eq!((applied.width(), applied.height()), (800, 1200));

    for (body, expected) in [
        (
            json!({"coverId": "0123456789abcdef0123456789abcdef"}),
            StatusCode::GONE,
        ),
        (
            json!({"url": "https://example.com/x.jpg"}),
            StatusCode::BAD_REQUEST,
        ),
    ] {
        let (status, _, error) = call("POST", &cover_path, body).await;
        assert_eq!(status, expected, "{error}");
    }

    let mut png = Vec::new();
    image::RgbImage::from_pixel(30, 40, Rgb([10, 200, 10]))
        .write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png)
        .unwrap();
    let (status, _, _) = raw(&router, "PUT", &cover_path, png, "image/png", &cookie).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (_, _, uploaded) = raw(
        &router,
        "GET",
        &cover_path,
        Vec::new(),
        "application/json",
        &cookie,
    )
    .await;
    assert_eq!(&uploaded[..2], &[0xFF, 0xD8], "stored re-encoded as JPEG");
    let (status, _, _) = raw(
        &router,
        "PUT",
        &cover_path,
        b"<svg/>".to_vec(),
        "image/svg+xml",
        &cookie,
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, _, _) = raw(
        &router,
        "PUT",
        &cover_path,
        vec![0; 3 * 1024 * 1024],
        "image/jpeg",
        &cookie,
    )
    .await;
    assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
    service.stop().await;

    let (_directory, service, router, id, cookie) = fixture_with_metadata(
        CalibreCatalogSource::open,
        api::UploadConfig::default(),
        metadata_at(provider, config),
    )
    .await;
    let (status, _, error) = request(
        &router,
        "POST",
        &format!("/api/v0/books/{id}/cover"),
        json!({"coverId": cover_id}).to_string(),
        Some(&cookie),
    )
    .await;
    assert_eq!(
        (status, error["code"].as_str()),
        (StatusCode::FORBIDDEN, Some("readOnly"))
    );
    service.stop().await;
}

#[tokio::test]
async fn a_book_keeps_one_identifier_of_each_type() {
    let (_directory, service, router, id, cookie) = fixture_opened(
        CalibreCatalogSource::open_writable,
        api::UploadConfig::default(),
    )
    .await;
    let identifiers = format!("/api/v0/books/{id}/identifiers");
    for (label, value) in [("isbn", "9780000000002"), ("goodreads", "123")] {
        let (status, body) = send(
            &router,
            &cookie,
            "POST",
            &identifiers,
            json!({"label": label, "value": value}),
        )
        .await;
        assert_eq!(status, StatusCode::NO_CONTENT, "{body}");
    }
    let before = book(&router, &cookie, &id).await["identifier_list"].clone();
    let goodreads = before
        .as_array()
        .unwrap()
        .iter()
        .find(|each| each["label"] == "goodreads")
        .unwrap()["id"]
        .clone();

    let (status, error) = send(
        &router,
        &cookie,
        "POST",
        &identifiers,
        json!({"label": "ISBN", "value": ""}),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT, "{error}");
    assert_eq!(
        error["message"],
        "This book already has an identifier called ISBN"
    );
    let (status, error) = send(
        &router,
        &cookie,
        "POST",
        &identifiers,
        json!({"label": "isbn", "value": "1", "existing_id": goodreads}),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT, "{error}");
    let (status, error) = send(
        &router,
        &cookie,
        "POST",
        &identifiers,
        json!({"label": "  ", "value": "1"}),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{error}");
    assert_eq!(book(&router, &cookie, &id).await["identifier_list"], before);

    // Editing an identifier keeps its own type.
    let (status, body) = send(
        &router,
        &cookie,
        "POST",
        &identifiers,
        json!({"label": "goodreads", "value": "456", "existing_id": goodreads}),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{body}");
    service.stop().await;
}

/// How a browser reaches the test server: through a TLS proxy at
/// `PUBLIC_URL`, which sends `Host` and `X-Forwarded-Proto` on every request.
/// Requests carry the proxy as their peer.
fn through_proxy(router: axum::Router) -> axum::Router {
    router.layer(axum::middleware::map_request(
        |mut request: axum::http::Request<Body>| async move {
            // The proxy is the TCP peer: on a private network, so its scheme
            // and host are believed by default, but not who the client is.
            // A test that stands a different peer up keeps its own.
            if request
                .extensions()
                .get::<MockConnectInfo<SocketAddr>>()
                .is_none()
            {
                request
                    .extensions_mut()
                    .insert(MockConnectInfo(SocketAddr::from(PROXY_PEER)));
            }
            let headers = request.headers_mut();
            let url = PUBLIC_URL.split_once("://").unwrap();
            headers
                .entry("host")
                .or_insert(axum::http::HeaderValue::from_static(url.1));
            headers
                .entry("x-forwarded-proto")
                .or_insert(axum::http::HeaderValue::from_static(url.0));
            request
        },
    ))
}

/// The API router with nothing in front of it, so tests choose each
/// request's peer and headers themselves.
async fn bare() -> (tempfile::TempDir, Router) {
    let (directory, router, _) = bare_with(None).await;
    (directory, router)
}

/// [`bare`], with the verifier pool so tests can count checks, and with no
/// public URLs when `addresses` says so.
async fn bare_with(
    addresses: Option<Arc<api::addresses::Addresses>>,
) -> (
    tempfile::TempDir,
    Router,
    citadel_opds::verifier::VerifierPool,
) {
    let directory = tempfile::tempdir().unwrap();
    drop(Library::create_library_at(directory.path().to_str().unwrap()).unwrap());
    let source = Arc::new(CalibreCatalogSource::open(directory.path()).unwrap());
    let (_, mut access) = access(directory.path(), &source);
    if let Some(addresses) = addresses {
        access.addresses = addresses;
    }
    let verifier = access.verifier.clone();
    let service = OpdsService::with_ephemeral_credentials(
        source.clone(),
        Vec::new(),
        Arc::new(citadel_host::SystemHost),
    );
    let staging = api::Staging::open(
        directory.path().join("state/uploads"),
        api::UploadConfig::default(),
    )
    .unwrap();
    let router = api::router(source, &service, access, None, staging, metadata());
    (directory, router, verifier)
}

fn from_peer(router: &Router, peer: &str) -> Router {
    router
        .clone()
        .layer(MockConnectInfo(peer.parse::<SocketAddr>().unwrap()))
}

#[test]
fn public_urls_need_a_host_name() {
    for value in ["http://:80", "https://:8443", "http://8081"] {
        let error = api::PublicUrl::parse(value).unwrap_err();
        assert!(error.contains(value), "{value}: {error}");
        assert!(error.contains("api.publicUrls"), "{error}");
    }
    assert!(api::PublicUrl::parse("http://192.168.1.20:8081").is_ok());
}

#[tokio::test]
async fn a_request_naming_no_host_is_refused_once_public_urls_are_set() {
    let (_directory, router) = bare().await;
    let without_host = |router: Router| async move {
        router
            .oneshot(
                Request::builder()
                    .version(axum::http::Version::HTTP_10)
                    .uri("/api/v0/session")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap()
    };
    let refused = without_host(from_peer(&router, "192.168.1.20:50000")).await;
    assert_eq!(refused.status(), StatusCode::BAD_REQUEST);
    let body: Value =
        serde_json::from_slice(&to_bytes(refused.into_body(), 4096).await.unwrap()).unwrap();
    assert_eq!(body["message"], "Missing Host");

    for local in ["127.0.0.1:50000", "[::1]:50000"] {
        let answered = without_host(from_peer(&router, local)).await;
        assert_eq!(
            answered.status(),
            StatusCode::UNAUTHORIZED,
            "{local}: this machine works as before"
        );
    }
    let health = from_peer(&router, "192.168.1.20:50000")
        .oneshot(
            Request::builder()
                .version(axum::http::Version::HTTP_10)
                .uri("/api/health")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert!(
        health.status() != StatusCode::BAD_REQUEST,
        "health checks answer anywhere"
    );
}

#[tokio::test]
async fn health_and_version_answer_while_every_admission_slot_is_held() {
    let (directory, service, router, id, cookie) = fixture().await;
    let (_, _, book) = request(
        &router,
        "GET",
        &format!("/api/v0/books/{id}"),
        String::new(),
        Some(&cookie),
    )
    .await;
    let download = book["file_list"][0]["Remote"]["url"]
        .as_str()
        .unwrap()
        .to_string();
    // Clients on a private network: their host is believed, and each is
    // its own client for the per-client caps.
    let from = |client: usize| {
        from_peer(
            &router,
            &format!("10.0.{}.{}:1", client / 200, client % 200 + 1),
        )
    };
    let send = |router: Router, path: String, signed_in: bool| {
        let cookie = cookie.clone();
        async move {
            let mut builder = Request::builder().uri(path);
            if signed_in {
                builder = builder.header("cookie", cookie);
            }
            router
                .oneshot(builder.body(Body::empty()).unwrap())
                .await
                .unwrap()
        }
    };
    let mut held = Vec::new();
    let mut fill = |responses: Vec<axum::response::Response>| {
        for response in responses {
            assert!(response.status().is_success(), "{}", response.status());
            held.push(response);
        }
    };
    let mut publics = Vec::new();
    for client in 0..32 {
        publics.push(send(from(client), "/api/v0/setup".into(), false).await);
    }
    fill(publics);
    let mut shorts = Vec::new();
    for client in 0..64 {
        shorts.push(send(from(100 + client), "/api/v0/session".into(), true).await);
    }
    fill(shorts);
    let mut streams = Vec::new();
    for client in 0..32 {
        streams.push(send(from(200 + client), download.clone(), true).await);
    }
    fill(streams);

    for (path, signed_in) in [
        ("/api/v0/setup".to_string(), false),
        ("/api/v0/session".to_string(), true),
        (download.clone(), true),
    ] {
        let refused = send(from(300), path.clone(), signed_in).await;
        assert_eq!(refused.status(), StatusCode::SERVICE_UNAVAILABLE, "{path}");
    }
    let health = send(from(301), "/api/health".into(), false).await;
    assert_eq!(health.status(), StatusCode::OK);
    let health: Value =
        serde_json::from_slice(&to_bytes(health.into_body(), 64 * 1024).await.unwrap()).unwrap();
    assert!(health["checks"]
        .as_array()
        .is_some_and(|checks| !checks.is_empty()));
    let version = send(from(302), "/api/v0/version".into(), false).await;
    assert_eq!(version.status(), StatusCode::OK);
    let detailed = send(from(303), "/api/health".into(), true).await;
    assert_eq!(
        detailed.status(),
        StatusCode::SERVICE_UNAVAILABLE,
        "a signed-in health check takes the admitted path"
    );

    drop(held);
    let after = send(from(300), "/api/v0/session".into(), true).await;
    assert_eq!(after.status(), StatusCode::OK);
    service.stop().await;
    drop(directory);
}

#[tokio::test]
async fn clients_behind_a_proxy_each_have_their_own_short_request_cap() {
    let (_directory, router) = bare().await;
    // A proxy on this machine is trusted, so X-Forwarded-For names clients.
    let send = |peer: &'static str, client: &'static str| {
        from_peer(&router, peer).oneshot(
            Request::builder()
                .uri("/api/v0/session")
                .header("host", "books.example.com")
                .header("x-forwarded-proto", "https")
                .header("x-forwarded-for", client)
                .body(Body::empty())
                .unwrap(),
        )
    };
    let mut held = Vec::new();
    for _ in 0..16 {
        let response = send("127.0.0.1:1", "198.51.100.9").await.unwrap();
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
        held.push(response);
    }
    let refused = send("127.0.0.1:1", "198.51.100.9").await.unwrap();
    assert_eq!(refused.status(), StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(refused.headers()["retry-after"], "1");
    let other = send("127.0.0.1:1", "198.51.100.10").await.unwrap();
    assert_eq!(
        other.status(),
        StatusCode::UNAUTHORIZED,
        "someone else still gets in"
    );
}

/// A sign-in as a browser at `client` sends it, through a proxy on this
/// machine (trusted by default) that names the client in `X-Forwarded-For`.
fn forwarded_sign_in(client: &str, username: &str, password: &str) -> Request<Body> {
    Request::builder()
        .method("POST")
        .uri("/api/v0/session")
        .header("host", "books.example.com")
        .header("x-forwarded-proto", "https")
        .header("x-forwarded-for", client)
        .header("origin", PUBLIC_URL)
        .header("content-type", "application/json")
        .extension(MockConnectInfo(SocketAddr::from(([127, 0, 0, 1], 40_000))))
        .body(Body::from(
            json!({"username": username, "password": password}).to_string(),
        ))
        .unwrap()
}

#[tokio::test]
async fn resending_one_wrong_password_is_checked_once() {
    let (_directory, router, verifier) = bare_with(None).await;
    for _ in 0..20 {
        let response = router
            .clone()
            .oneshot(forwarded_sign_in("203.0.113.7", "reader", "1234"))
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    }
    assert_eq!(verifier.checked(), 1, "repeats cost no Argon2 check");

    // A different wrong password is a new guess: checked and counted.
    let response = router
        .clone()
        .oneshot(forwarded_sign_in("203.0.113.7", "reader", "5678"))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    assert_eq!(verifier.checked(), 2);
}

#[tokio::test]
async fn a_password_tried_before_a_reset_works_after_it() {
    let (directory, router, _verifier) = bare_with(None).await;
    let sign_in = || {
        router.clone().oneshot(forwarded_sign_in(
            "203.0.113.7",
            "reader",
            "the new password",
        ))
    };
    assert_eq!(sign_in().await.unwrap().status(), StatusCode::UNAUTHORIZED);
    accounts(directory.path())
        .set_password("reader", "the new password")
        .unwrap();
    assert_eq!(sign_in().await.unwrap().status(), StatusCode::OK);
}

#[tokio::test]
async fn a_known_browser_signs_in_while_its_username_is_guessed_at() {
    let (_directory, router, _) = bare_with(None).await;
    let response = router
        .clone()
        .oneshot(forwarded_sign_in(
            "198.51.100.20",
            "reader",
            "secret-password",
        ))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let device = response_cookie(&response, "citadel_device");
    for attempt in 0..12 {
        router
            .clone()
            .oneshot(forwarded_sign_in(
                &format!("203.0.113.{}", attempt + 1),
                "Reader",
                &format!("guess-{attempt}"),
            ))
            .await
            .unwrap();
    }
    let new_device = router
        .clone()
        .oneshot(forwarded_sign_in("192.0.2.1", "reader", "secret-password"))
        .await
        .unwrap();
    assert_eq!(new_device.status(), StatusCode::TOO_MANY_REQUESTS);
    let wait: u64 = new_device.headers()["retry-after"]
        .to_str()
        .unwrap()
        .parse()
        .unwrap();
    assert!((1..=30).contains(&wait), "{wait}");

    let mut known = forwarded_sign_in("192.0.2.1", "reader", "secret-password");
    known
        .headers_mut()
        .insert("cookie", device.parse().unwrap());
    assert_eq!(
        router.clone().oneshot(known).await.unwrap().status(),
        StatusCode::OK,
        "the browser's cookie vouches for it, wherever it is"
    );
}

#[tokio::test]
async fn forwarded_addresses_from_an_untrusted_peer_dont_change_who_is_banned() {
    let (_directory, router, _) =
        bare_with(Some(api::addresses::Addresses::fixed(Vec::new()))).await;
    let attempt = |peer: &str, forwarded: String, username: String, password: String| {
        from_peer(&router, peer).oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/v0/session")
                .header("host", "books.example.com")
                .header("x-forwarded-for", forwarded)
                .header("content-type", "application/json")
                .body(Body::from(
                    json!({"username": username, "password": password}).to_string(),
                ))
                .unwrap(),
        )
    };
    for guess in 0..100 {
        let response = attempt(
            "203.0.113.9:50000",
            format!("198.51.{}.{}", guess / 200, guess % 200 + 1),
            format!("user{guess}"),
            format!("guess{guess}"),
        )
        .await
        .unwrap();
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED, "{guess}");
    }
    let refused = attempt(
        "203.0.113.9:50000",
        "192.0.2.200".into(),
        "reader".into(),
        "secret-password".into(),
    )
    .await
    .unwrap();
    assert_eq!(refused.status(), StatusCode::TOO_MANY_REQUESTS);
    assert_eq!(refused.headers()["retry-after"], "3600");
    let other = attempt(
        "203.0.113.10:50000",
        "203.0.113.9".into(),
        "reader".into(),
        "secret-password".into(),
    )
    .await
    .unwrap();
    assert_eq!(other.status(), StatusCode::OK, "a header names no one");
}

#[tokio::test]
async fn opds_readers_keep_reading_while_their_username_is_guessed_at() {
    let opds = InProcessHost::default();
    let (directory, service, _router, id, _) = fixture_with_host(
        CalibreCatalogSource::open,
        api::UploadConfig::default(),
        metadata(),
        opds.clone(),
    )
    .await;
    let catalog = opds
        .router(FIXTURE_OPDS.parse().unwrap())
        .expect("OPDS serves at the fixture's address");
    // Each request arrives from this machine, a trusted proxy, naming the
    // client it forwards for.
    let get = |path: String, from: &str, key: Option<String>| {
        let mut request = Request::get(path)
            .header("x-forwarded-for", from)
            .extension(MockConnectInfo(SocketAddr::from(([127, 0, 0, 1], 40_000))));
        if let Some(key) = key {
            request = request.header(
                axum::http::header::AUTHORIZATION,
                format!("Basic {}", STANDARD.encode(format!("reader:{key}"))),
            );
        }
        let catalog = catalog.clone();
        async move {
            let response = catalog
                .oneshot(request.body(Body::empty()).unwrap())
                .await
                .unwrap();
            (response.status(), response.headers().clone())
        }
    };
    let status = |path: &str, from: &str, key: &str| {
        let answer = get(path.to_string(), from, Some(key.to_string()));
        async move { answer.await.0 }
    };
    // The reader's address becomes known when it signs in.
    let reader = "192.0.2.50";
    assert_eq!(status("/opds", reader, "secret").await, 200);
    // Someone guesses at the reader's key from all over.
    for guess in 0..30 {
        let guessed = status(
            "/opds",
            &format!("203.0.{guess}.1"),
            &format!("guess-{guess}"),
        )
        .await;
        assert!(guessed == 401 || guessed == 429, "{guessed}");
    }
    let (refused, headers) = get("/opds".into(), "192.0.2.99", Some("secret".into())).await;
    assert_eq!(refused, 429, "a new reader waits for the username");
    let wait: u64 = headers["retry-after"].to_str().unwrap().parse().unwrap();
    assert!((1..=30).contains(&wait));
    assert_eq!(status("/opds", reader, "secret").await, 200);

    // A reader fetching a grid of covers at once is never refused by the
    // guard. Past 16 in flight, admission's per-client cap answers 503.
    let cover = format!("/opds/books/{id}/cover");
    let covers = (0..20).map(|_| status(&cover, reader, "secret"));
    let statuses = futures_util::future::join_all(covers).await;
    assert!(
        statuses
            .iter()
            .all(|status| *status == 200 || *status == 503),
        "{statuses:?}"
    );
    assert!(
        statuses.iter().filter(|status| **status == 200).count() >= 16,
        "{statuses:?}"
    );

    service.stop().await;
    drop(directory);
}

fn response_cookie(response: &axum::response::Response, name: &str) -> String {
    response
        .headers()
        .get_all("set-cookie")
        .iter()
        .map(|value| {
            value
                .to_str()
                .unwrap()
                .split(';')
                .next()
                .unwrap()
                .to_string()
        })
        .find(|cookie| cookie.starts_with(&format!("{name}=")))
        .unwrap()
}

#[tokio::test]
async fn filter_values_follow_the_query_and_the_latest_edit() {
    let (_directory, service, router, id, cookie) = fixture_opened(
        CalibreCatalogSource::open_writable,
        api::UploadConfig::default(),
    )
    .await;
    let values = |field: &str, limit: Value| json!({"query": query(Value::Null), "field": field, "search": null, "limit": limit});
    let (status, body) = send(
        &router,
        &cookie,
        "POST",
        "/api/v0/books/filter-values",
        values("Tags", json!(10)),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(
        body,
        json!({"values": [{"value": body["values"][0]["value"], "name": "Reference"}], "more": false, "has_empty": false})
    );
    assert!(body["values"][0]["value"].is_number());

    // The only book has a series: "no series" doesn't apply, and filters.
    let (status, body) = send(
        &router,
        &cookie,
        "POST",
        "/api/v0/books/filter-values",
        values("Series", json!(10)),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["values"][0]["name"], "Contracts");
    assert_eq!(body["has_empty"], false);
    for (key, total) in [("empty_fields", 0), ("excluded_empty_fields", 1)] {
        let mut by_series = query(json!(10));
        by_series[key] = json!(["Series"]);
        let (status, body) = send(&router, &cookie, "POST", "/api/v0/books/query", by_series).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body["total"], total, "{key}: {body}");
    }
    // The only book, taken in by hand under rules it doesn't match, stays
    // only while the narrowing filters match it.
    for (narrow, total) in [
        (json!({"text": "contract"}), 1),
        (json!({"text": "ghost"}), 0),
        (json!({"excluded_empty_fields": ["Series"]}), 1),
        (json!({"empty_fields": ["Series"]}), 0),
    ] {
        let mut shelf = query(json!(10));
        shelf["text"] = json!("no such book");
        shelf["include_book_ids"] = json!([id]);
        shelf["narrow"] = narrow.clone();
        let (status, body) = send(&router, &cookie, "POST", "/api/v0/books/query", shelf).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body["total"], total, "{narrow}: {body}");
    }
    let (status, body) = send(
        &router,
        &cookie,
        "POST",
        "/api/v0/books/filter-values",
        values("Authors", json!(10)),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["values"][0]["name"], "Test Author");
    assert!(body["values"][0]["value"].is_string());

    // A search that finds no book leaves nothing to choose.
    let mut nothing = query(Value::Null);
    nothing["text"] = json!("no such book");
    let (status, body) = send(
        &router,
        &cookie,
        "POST",
        "/api/v0/books/filter-fields",
        nothing.clone(),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body, json!([]));
    let (status, body) = send(
        &router,
        &cookie,
        "POST",
        "/api/v0/books/filter-fields",
        query(Value::Null),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert!(body.as_array().unwrap().contains(&json!("Tags")));

    for limit in [Value::Null, json!(0), json!(1001)] {
        let (status, body) = send(
            &router,
            &cookie,
            "POST",
            "/api/v0/books/filter-values",
            values("Tags", limit),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    }

    let (status, body) = send(
        &router,
        &cookie,
        "PATCH",
        &format!("/api/v0/books/{id}"),
        json!({"tag_list": ["Edited"]}),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{body}");
    let (status, body) = send(
        &router,
        &cookie,
        "POST",
        "/api/v0/books/filter-values",
        values("Tags", json!(10)),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["values"][0]["name"], "Edited");
    assert_eq!(body["values"].as_array().unwrap().len(), 1);

    let (status, _, _) = request(
        &router,
        "POST",
        "/api/v0/books/filter-values",
        values("Tags", json!(10)).to_string(),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    service.stop().await;
}

#[tokio::test]
async fn concurrent_reads_stay_fresh_and_see_a_mutation_at_once() {
    let (_directory, service, router, id, cookie) = fixture_opened(
        CalibreCatalogSource::open_writable,
        api::UploadConfig::default(),
    )
    .await;
    let filter_values = |field: &str| json!({"query": query(Value::Null), "field": field, "search": null, "limit": 10});
    let checks = vec![
        ("POST", "/api/v0/books/query".to_string(), query(json!(50))),
        (
            "POST",
            "/api/v0/books/facets".to_string(),
            query(Value::Null),
        ),
        (
            "POST",
            "/api/v0/books/filter-values".to_string(),
            filter_values("Tags"),
        ),
        (
            "POST",
            "/api/v0/books/filter-fields".to_string(),
            query(Value::Null),
        ),
        ("GET", format!("/api/v0/books/{id}"), Value::Null),
        ("GET", "/api/v0/tags".to_string(), Value::Null),
    ];

    let read_concurrently = |title: &'static str, tag: &'static str| {
        let router = router.clone();
        let cookie = cookie.clone();
        let checks = checks.clone();
        async move {
            let requests = (0..12).map(|at| {
                let router = router.clone();
                let cookie = cookie.clone();
                let check = checks[at % checks.len()].clone();
                async move {
                    let (status, body) = send(&router, &cookie, check.0, &check.1, check.2).await;
                    assert_eq!(status, StatusCode::OK, "{}: {body}", check.1);
                    match check.1.as_str() {
                        "/api/v0/books/query" => {
                            assert_eq!(body["total"], 1);
                            assert_eq!(body["items"][0]["title"], title);
                        }
                        "/api/v0/books/facets" => {
                            assert_eq!(body["total"], 1);
                            let tags = body["tags"].as_array().unwrap();
                            assert_eq!(tags.len(), 1, "{body}");
                            assert_eq!(tags[0]["name"], tag);
                            assert_eq!(tags[0]["count"], 1);
                        }
                        "/api/v0/books/filter-values" => {
                            let values = body["values"].as_array().unwrap();
                            assert_eq!(values.len(), 1, "{body}");
                            assert_eq!(values[0]["name"], tag);
                        }
                        "/api/v0/books/filter-fields" => {
                            let fields = body.as_array().unwrap();
                            assert!(fields.contains(&json!("Tags")), "{body}");
                        }
                        "/api/v0/tags" => {
                            let tags = body.as_array().unwrap();
                            assert_eq!(tags.len(), 1, "{body}");
                            assert_eq!(tags[0]["name"], tag);
                        }
                        _ => assert_eq!(body["title"], title),
                    }
                }
            });
            futures_util::future::join_all(requests).await;
        }
    };

    // Populate the warm page and filter caches with concurrent reads.
    read_concurrently("Shared Contract", "Reference").await;

    let (status, body) = send(
        &router,
        &cookie,
        "PATCH",
        &format!("/api/v0/books/{id}"),
        json!({"title": "Updated Contract", "tag_list": ["Edited"]}),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{body}");

    // Every concurrent reader, page cache and facet index included, sees the
    // committed change immediately rather than an old snapshot.
    read_concurrently("Updated Contract", "Edited").await;
    service.stop().await;
}

async fn views_fixture() -> (tempfile::TempDir, OpdsService, Router, String) {
    let directory = tempfile::tempdir().unwrap();
    let mut library = Library::create_library_at(directory.path().to_str().unwrap()).unwrap();
    for (title, author, tags, series, publisher, language) in [
        (
            "Alpha",
            "Ann Author",
            vec!["sf", "space"],
            Some("Saga"),
            Some("Orbit"),
            "eng",
        ),
        (
            "Beta",
            "Bob Writer",
            vec!["sf"],
            Some("Saga"),
            Some("Orbit"),
            "fra",
        ),
        ("Gamma", "Ann Author", vec!["fantasy"], None, None, "eng"),
        (
            "Delta",
            "Cara Reader",
            vec!["sf"],
            Some("Other"),
            Some("Penguin"),
            "eng",
        ),
        ("Epsilon", "Dan Writer", vec!["fantasy"], None, None, "fra"),
    ] {
        library
            .add_book(BookAdd {
                title: title.into(),
                author_names: vec![author.into()],
                tags: Some(tags.into_iter().map(String::from).collect()),
                series: series.map(String::from),
                series_index: Some(1.0),
                publisher: publisher.map(String::from),
                publication_date: None,
                rating: None,
                description: None,
                identifiers: Default::default(),
                language: Some(language.into()),
                file_paths: vec![],
            })
            .unwrap();
    }
    drop(library);
    let source = Arc::new(CalibreCatalogSource::open(directory.path()).unwrap());
    let (_, access) = access(directory.path(), &source);
    let service = OpdsService::with_ephemeral_credentials(
        source.clone(),
        vec![DeviceKeyVerifier::new("kobo", "reader", "secret")],
        Arc::new(InProcessHost::default()),
    );
    service
        .start(OpdsStartConfig {
            port: 8080,
            authentication_enabled: true,
            target: OpdsBindTarget::Addresses {
                addresses: vec!["127.0.0.1".into()],
            },
        })
        .await
        .unwrap();
    let staging = api::Staging::open(
        directory.path().join("state/uploads"),
        api::UploadConfig::default(),
    )
    .unwrap();
    let router = through_proxy(api::router(
        source,
        &service,
        access,
        None,
        staging,
        metadata(),
    ));
    let (status, cookie, _) = sign_in(&router, "reader", "secret-password").await;
    assert_eq!(status, StatusCode::OK);
    (directory, service, router, cookie.unwrap())
}

#[tokio::test]
async fn cursor_scroll_omits_facets() {
    let (_directory, service, router, cookie) = views_fixture().await;
    let mut first_query = query(json!(2));
    first_query["offset"] = json!(0);
    let first_body = json!({
        "query": first_query,
        "base_query": null,
        "cursor": null,
        "include": ["Facets", "FilterFields"],
    });
    let (status, _, first) = request(
        &router,
        "POST",
        "/api/v0/views/books",
        first_body.to_string(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{first}");
    assert_eq!(
        first["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|book| book["title"].as_str().unwrap())
            .collect::<Vec<_>>(),
        ["Alpha", "Beta"]
    );
    assert_eq!(first["total"], 2 + 3);
    let next_cursor = first["next_cursor"]
        .as_str()
        .expect("page 0 returns a cursor")
        .to_string();
    assert_eq!(first["facets"]["total"], 5);
    assert!(first["filter_fields"].is_array());
    assert!(first["base_total"].is_null());
    assert!(first["base_facets"].is_null());

    let second_body = json!({
        "query": {
            "text": null,
            "hide_read": false,
            "sort": "TitleAsc",
            "limit": 2,
            "offset": 999,
        },
        "base_query": null,
        "cursor": next_cursor,
        "include": [],
    });
    let (status, _, second) = request(
        &router,
        "POST",
        "/api/v0/views/books",
        second_body.to_string(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{second}");
    assert_eq!(
        second["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|book| book["title"].as_str().unwrap())
            .collect::<Vec<_>>(),
        ["Delta", "Epsilon"]
    );
    assert_eq!(second["total"], 5);
    assert!(second["facets"].is_null());
    assert!(second["filter_fields"].is_null());
    assert!(second["base_total"].is_null());
    assert!(second["base_facets"].is_null());
    assert!(second["next_cursor"].is_string());

    // Changing the filter or sort invalidates the cursor with 400.
    let mut mismatch_query = query(json!(2));
    mismatch_query["tag_ids"] = json!([1]);
    let mismatch_body = json!({
        "query": mismatch_query,
        "base_query": null,
        "cursor": second_body["cursor"].clone(),
        "include": [],
    });
    let (status, _, error) = request(
        &router,
        "POST",
        "/api/v0/views/books",
        mismatch_body.to_string(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{error}");
    assert_eq!(error["code"], "invalidArgument");
    assert_eq!(error["message"], "Cursor does not match query");

    let mut bad_cursor = second_body.clone();
    bad_cursor["cursor"] = json!("not-base64!");
    let (status, _, error) = request(
        &router,
        "POST",
        "/api/v0/views/books",
        bad_cursor.to_string(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{error}");
    assert_eq!(error["message"], "Cursor does not match query");
    service.stop().await;
}

#[tokio::test]
async fn shelf_view_batched_response() {
    let (_directory, service, router, cookie) = views_fixture().await;
    let (status, _, tags) =
        request(&router, "GET", "/api/v0/tags", String::new(), Some(&cookie)).await;
    assert_eq!(status, StatusCode::OK);
    let sf = tags
        .as_array()
        .unwrap()
        .iter()
        .find(|tag| tag["name"] == "sf")
        .unwrap()["id"]
        .as_i64()
        .unwrap();
    let mut base_query = query(json!(10));
    base_query["tag_ids"] = json!([sf]);
    let mut query = query(json!(10));
    query["tag_ids"] = json!([sf]);
    query["narrow"] = json!({ "text": "Alpha" });
    let body = json!({
        "query": query,
        "base_query": base_query,
        "cursor": null,
        "include": ["Facets", "BaseTotal", "BaseFacets", "FilterFields"],
    });
    let (status, _, view) = request(
        &router,
        "POST",
        "/api/v0/views/books",
        body.to_string(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{view}");
    assert_eq!(
        view["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|book| book["title"].as_str().unwrap())
            .collect::<Vec<_>>(),
        ["Alpha"]
    );
    assert_eq!(view["total"], 1);
    assert_eq!(view["base_total"], 3);
    assert_eq!(view["facets"]["total"], 1);
    assert_eq!(view["base_facets"]["total"], 3);
    assert!(view["filter_fields"].is_array());
    assert!(view["next_cursor"].is_null());
    service.stop().await;
}

#[tokio::test]
async fn view_only_readers_keep_their_own_shelves_and_others_cannot_see_them() {
    let (directory, service, router, _id, editor) = fixture().await;
    let accounts = accounts(directory.path());
    let library_id = accounts.libraries().unwrap()[0].id.clone();
    accounts.create_user("viewer", "viewer-password").unwrap();
    accounts
        .grant("viewer", &library_id, LibraryPermission::View)
        .unwrap();
    accounts.create_user("other", "other-password").unwrap();
    accounts
        .grant("other", &library_id, LibraryPermission::View)
        .unwrap();
    let (_, viewer, _) = sign_in(&router, "viewer", "viewer-password").await;
    let viewer = viewer.unwrap();
    let (_, other, _) = sign_in(&router, "other", "other-password").await;
    let other = other.unwrap();

    let (status, _, library) = request(
        &router,
        "GET",
        "/api/v0/library",
        String::new(),
        Some(&viewer),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(library["canEdit"], false);

    let (status, _, _) = request(&router, "GET", "/api/v0/shelves", String::new(), None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let (status, _, _) = request(
        &router,
        "POST",
        "/api/v0/shelves",
        json!({"name": "Signed out"}).to_string(),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    let (status, shelves) = send(&router, &viewer, "GET", "/api/v0/shelves", Value::Null).await;
    assert_eq!((status, shelves), (StatusCode::OK, json!([])));

    let rule = json!({
        "match": "All",
        "items": [{
            "kind": "Condition",
            "field": "ReadState",
            "state": "Unread"
        }]
    });
    let (status, created) = send(
        &router,
        &viewer,
        "POST",
        "/api/v0/shelves",
        json!({
            "name": "To read",
            "rules": rule,
            "query": "",
            "sortOrder": "nameAz",
            "hideRead": false,
            "includeBookIds": ["1"],
            "excludeBookIds": ["2"]
        }),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{created}");
    assert_eq!(created["name"], "To read");
    assert_eq!(created["libraryId"], library_id);
    assert_eq!(created["position"], 0);
    assert_eq!(created["sortOrder"], "nameAz");
    assert_eq!(created["rules"], rule);
    assert_eq!(created["includeBookIds"], json!(["1"]));
    assert_eq!(created["excludeBookIds"], json!(["2"]));
    let first_id = created["id"].as_str().unwrap().to_string();

    let (status, error) = send(
        &router,
        &viewer,
        "POST",
        "/api/v0/shelves",
        json!({"name": "to read"}),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT, "{error}");
    assert_eq!(error["code"], "conflict");

    let nested = json!({
        "match": "All",
        "items": [{
            "kind": "Group",
            "match": "Any",
            "items": [{
                "kind": "Group",
                "match": "All",
                "items": []
            }]
        }]
    });
    let (status, error) = send(
        &router,
        &viewer,
        "POST",
        "/api/v0/shelves",
        json!({"name": "Bad rules", "rules": nested}),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{error}");
    assert_eq!(error["code"], "invalidArgument");
    assert_eq!(error["message"], "A filter group can't hold another group");

    let (status, second) = send(
        &router,
        &viewer,
        "POST",
        "/api/v0/shelves",
        json!({"name": "Finished"}),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{second}");
    assert_eq!(second["position"], 1);
    let second_id = second["id"].as_str().unwrap().to_string();

    let (status, body) = send(
        &router,
        &viewer,
        "PUT",
        "/api/v0/shelves/order",
        json!({"orderedIds": [second_id, first_id]}),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{body}");
    let (status, shelves) = send(&router, &viewer, "GET", "/api/v0/shelves", Value::Null).await;
    assert_eq!(status, StatusCode::OK);
    let shelves = shelves.as_array().unwrap();
    assert_eq!(shelves[0]["id"], second_id);
    assert_eq!(shelves[0]["position"], 0);
    assert_eq!(shelves[1]["id"], first_id);
    assert_eq!(shelves[1]["position"], 1);

    let (status, renamed) = send(
        &router,
        &viewer,
        "PUT",
        &format!("/api/v0/shelves/{first_id}/name"),
        json!({"name": "Reading"}),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{renamed}");
    assert_eq!(renamed["name"], "Reading");

    let (status, updated) = send(
        &router,
        &viewer,
        "PUT",
        &format!("/api/v0/shelves/{first_id}"),
        json!({
            "name": "Reading",
            "rules": {"match": "All", "items": []},
            "query": "dune",
            "sortOrder": "authorAz",
            "hideRead": true,
            "includeBookIds": ["3"],
            "excludeBookIds": []
        }),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{updated}");
    assert_eq!(updated["query"], "dune");
    assert_eq!(updated["hideRead"], true);
    assert_eq!(updated["includeBookIds"], json!(["3"]));
    assert_eq!(updated["excludeBookIds"], json!([]));

    let (status, shelves) = send(&router, &other, "GET", "/api/v0/shelves", Value::Null).await;
    assert_eq!((status, shelves), (StatusCode::OK, json!([])));
    for (method, path, body) in [
        (
            "PUT",
            format!("/api/v0/shelves/{first_id}"),
            json!({"name": "Stolen", "rules": {"match": "All", "items": []}}),
        ),
        (
            "PUT",
            format!("/api/v0/shelves/{first_id}/name"),
            json!({"name": "Stolen"}),
        ),
        ("DELETE", format!("/api/v0/shelves/{first_id}"), Value::Null),
    ] {
        let (status, error) = send(&router, &other, method, &path, body).await;
        assert_eq!(status, StatusCode::NOT_FOUND, "{method} {path}: {error}");
        assert_eq!(error["code"], "notFound");
    }
    let (status, error) = send(
        &router,
        &other,
        "PUT",
        "/api/v0/shelves/order",
        json!({"orderedIds": [first_id]}),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{error}");
    assert_eq!(error["code"], "invalidArgument");

    let (status, _) = send(
        &router,
        &viewer,
        "DELETE",
        &format!("/api/v0/shelves/{second_id}"),
        Value::Null,
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (status, error) = send(
        &router,
        &viewer,
        "DELETE",
        &format!("/api/v0/shelves/{second_id}"),
        Value::Null,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "{error}");
    let (_, shelves) = send(&router, &viewer, "GET", "/api/v0/shelves", Value::Null).await;
    let shelves = shelves.as_array().unwrap();
    assert_eq!(shelves.len(), 1);
    assert_eq!(shelves[0]["position"], 0);
    assert_eq!(shelves[0]["name"], "Reading");

    let (_, editor_shelves) = send(&router, &editor, "GET", "/api/v0/shelves", Value::Null).await;
    assert_eq!(editor_shelves, json!([]));
    service.stop().await;
}

#[tokio::test]
async fn subject_view_returns_subjects() {
    let (_directory, service, router, cookie) = views_fixture().await;
    let (status, _, all) = request(
        &router,
        "POST",
        "/api/v0/views/subjects",
        "{}".to_string(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{all}");
    let ann = all["authors"]
        .as_array()
        .unwrap()
        .iter()
        .find(|author| author["name"] == "Ann Author")
        .expect("Ann Author listed");
    assert_eq!(ann["book_count"], 2);
    assert_eq!(
        all["series"]
            .as_array()
            .unwrap()
            .iter()
            .find(|series| series["name"] == "Saga")
            .unwrap()["book_count"],
        2
    );
    assert_eq!(
        all["tags"]
            .as_array()
            .unwrap()
            .iter()
            .find(|tag| tag["name"] == "sf")
            .unwrap()["book_count"],
        3
    );
    assert_eq!(
        all["publishers"]
            .as_array()
            .unwrap()
            .iter()
            .find(|publisher| publisher["name"] == "Orbit")
            .unwrap()["book_count"],
        2
    );

    // A single kind only fills its own list.
    let (status, _, authors) = request(
        &router,
        "POST",
        "/api/v0/views/subjects",
        json!({"kind": "Authors"}).to_string(),
        Some(&cookie),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{authors}");
    assert_eq!(authors["authors"].as_array().unwrap().len(), 4);
    assert!(authors["series"].as_array().unwrap().is_empty());
    assert!(authors["tags"].as_array().unwrap().is_empty());
    assert!(authors["publishers"].as_array().unwrap().is_empty());
    service.stop().await;
}
