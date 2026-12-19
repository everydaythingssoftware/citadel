use std::{
    net::SocketAddr,
    sync::{Arc, Mutex},
};

use axum::{
    body::{to_bytes, Body},
    extract::connect_info::MockConnectInfo,
    extract::State,
    http::{HeaderMap, Request, StatusCode},
    response::{IntoResponse, Response},
    routing::post,
    Json, Router,
};
use citadel_core::store::{CitadelStore, LibraryPermission};
use citadel_host::{InProcessHost, RouterHttp};
use citadel_opds::{OpdsBindTarget, OpdsService, OpdsStartConfig};
use citadel_server::{api, CalibreCatalogSource};
use libcalibre::{BookAdd, Library};
use serde_json::{json, Value};
use tower::ServiceExt;

const PROXY_PEER: ([u8; 4], u16) = ([172, 18, 0, 2], 443);
const PUBLIC_URL: &str = "https://books.example.com";

struct Stub {
    unauthorized: bool,
}

fn through_proxy(router: Router) -> Router {
    router.layer(axum::middleware::map_request(
        |mut request: Request<Body>| async move {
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

async fn graphql(State(stub): State<Arc<Mutex<Stub>>>, Json(body): Json<Value>) -> Response {
    let stub = stub.lock().unwrap();
    if stub.unauthorized {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({
                "error": "invalid_token",
                "error_description": "Token is not associated with a user"
            })),
        )
            .into_response();
    }
    let query = body["query"].as_str().unwrap_or_default();
    if query.contains("HardcoverAccountAndStatuses") {
        Json(
            serde_json::from_str::<Value>(include_str!(
                "../../citadel-metadata/fixtures/hardcover_feeds_account.json"
            ))
            .unwrap(),
        )
        .into_response()
    } else if query.contains("HardcoverLists") {
        Json(
            serde_json::from_str::<Value>(include_str!(
                "../../citadel-metadata/fixtures/hardcover_feeds_lists.json"
            ))
            .unwrap(),
        )
        .into_response()
    } else if query.contains("HardcoverMe") {
        Json(json!({"data": {"me": [{"id": 42}]}})).into_response()
    } else if query.contains("HardcoverStatusEntries") {
        Json(
            serde_json::from_str::<Value>(include_str!(
                "../../citadel-metadata/fixtures/hardcover_feeds_status_entries.json"
            ))
            .unwrap(),
        )
        .into_response()
    } else if query.contains("HardcoverListEntries") {
        Json(
            serde_json::from_str::<Value>(include_str!(
                "../../citadel-metadata/fixtures/hardcover_feeds_list_entries.json"
            ))
            .unwrap(),
        )
        .into_response()
    } else {
        panic!("unexpected query: {query}");
    }
}

fn add_book(library: &mut Library, title: &str, identifiers: &[(&str, &str)]) -> String {
    let book = library
        .add_book(BookAdd {
            title: title.into(),
            author_names: vec!["Author".into()],
            tags: None,
            series: None,
            series_index: None,
            publisher: None,
            publication_date: None,
            rating: None,
            description: None,
            identifiers: identifiers
                .iter()
                .map(|(label, value)| (label.to_string(), value.to_string()))
                .collect(),
            language: None,
            file_paths: Vec::new(),
        })
        .unwrap();
    book.id.as_i32().to_string()
}

struct Fixture {
    _directory: tempfile::TempDir,
    service: OpdsService,
    router: Router,
    reader: String,
    other: String,
    dune: String,
    second: String,
    stub: Arc<Mutex<Stub>>,
}

async fn fixture() -> Fixture {
    let directory = tempfile::tempdir().unwrap();
    let state = directory.path().join("state");
    std::fs::create_dir_all(&state).unwrap();
    let library_path = directory.path().join("library");
    std::fs::create_dir_all(&library_path).unwrap();
    let mut library = Library::create_library_at(&library_path).unwrap();
    let dune = add_book(
        &mut library,
        "Dune all edition",
        &[("isbn", "9780316556347")],
    );
    let second = add_book(&mut library, "Second Book", &[("goodreads", "222")]);
    drop(library);

    let accounts = Arc::new(CitadelStore::open(&state.join("citadel.db")).unwrap());
    let source = Arc::new(CalibreCatalogSource::open(&library_path).unwrap());
    let served = Arc::new(citadel_server::served::ServedLibrary::new(
        accounts.clone(),
        source.clone(),
        state.clone(),
    ));
    let registered = served.register_open().unwrap();
    accounts.create_user("reader", "reader-password").unwrap();
    accounts
        .grant("reader", &registered.id, LibraryPermission::View)
        .unwrap();
    accounts.create_user("other", "other-password").unwrap();
    accounts
        .grant("other", &registered.id, LibraryPermission::View)
        .unwrap();
    let secrets =
        Arc::new(citadel_core::vault::Vault::open_or_create(&state.join("secrets")).unwrap());
    let reader = accounts.user("reader").unwrap();
    let other = accounts.user("other").unwrap();
    accounts
        .save_provider_credential(
            &secrets,
            &reader.id,
            "hardcover",
            "reader-token",
            Some("reader"),
        )
        .unwrap();
    accounts
        .save_provider_credential(
            &secrets,
            &other.id,
            "hardcover",
            "other-token",
            Some("other"),
        )
        .unwrap();

    let stub = Arc::new(Mutex::new(Stub {
        unauthorized: false,
    }));
    let hardcover = Router::new()
        .route("/graphql", post(graphql))
        .with_state(stub.clone());
    let client = citadel_metadata::MetadataClient::with_endpoints(
        citadel_metadata::ClientOptions {
            version: "test".into(),
            ..Default::default()
        },
        citadel_metadata::Endpoints {
            hardcover: "http://127.0.0.1/graphql".into(),
            ..Default::default()
        },
        Arc::new(RouterHttp::new(hardcover)),
    )
    .unwrap();
    let metadata = Arc::new(api::Metadata::with_client(
        api::MetadataConfig::default(),
        client,
    ));

    let service = OpdsService::with_ephemeral_credentials(
        source.clone(),
        Vec::new(),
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
    let access = api::ApiAccess {
        accounts: accounts.clone(),
        served,
        addresses: api::addresses::Addresses::fixed(vec![
            api::PublicUrl::parse(PUBLIC_URL).unwrap()
        ]),
        secrets,
        setup_code: None,
        updates: citadel_server::updates::Updates::off(),
        verifier: citadel_opds::verifier::VerifierPool::start(),
    };
    let staging = api::Staging::open(state.join("uploads"), api::UploadConfig::default()).unwrap();
    let router = through_proxy(api::router(
        source, &service, access, None, staging, metadata,
    ));
    Fixture {
        _directory: directory,
        service,
        router,
        reader: reader.id,
        other: other.id,
        dune,
        second,
        stub,
    }
}

async fn request(
    router: &Router,
    method: &str,
    path: &str,
    body: Value,
    cookie: Option<&str>,
) -> (StatusCode, HeaderMap, Value) {
    let mut builder = Request::builder()
        .method(method)
        .uri(path)
        .header("content-type", "application/json")
        .header("origin", PUBLIC_URL);
    if let Some(cookie) = cookie {
        builder = builder.header("cookie", cookie);
    }
    let body = if body.is_null() {
        String::new()
    } else {
        body.to_string()
    };
    let response = router
        .clone()
        .oneshot(builder.body(Body::from(body)).unwrap())
        .await
        .unwrap();
    let status = response.status();
    let headers = response.headers().clone();
    let bytes = to_bytes(response.into_body(), 1024 * 1024).await.unwrap();
    let value = if bytes.is_empty() {
        Value::Null
    } else {
        serde_json::from_slice(&bytes).unwrap()
    };
    (status, headers, value)
}

async fn sign_in(router: &Router, username: &str, password: &str) -> String {
    let (status, headers, body) = request(
        router,
        "POST",
        "/api/v0/session",
        json!({"username": username, "password": password}),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    headers["set-cookie"]
        .to_str()
        .unwrap()
        .split(';')
        .next()
        .unwrap()
        .to_string()
}

#[tokio::test]
async fn default_shelf_route_creates_once_per_reader_and_library() {
    let f = fixture().await;
    let reader = sign_in(&f.router, "reader", "reader-password").await;
    let (status, _, created) = request(
        &f.router,
        "POST",
        "/api/v0/shelves/default",
        json!({"name": "Unread", "hideRead": true}),
        Some(&reader),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{created}");
    assert_eq!(created["name"], "Unread");
    assert!(created["hideRead"].as_bool().unwrap());
    let shelf_id = created["id"].as_str().unwrap().to_string();
    let (status, _, second) = request(
        &f.router,
        "POST",
        "/api/v0/shelves/default",
        json!({"name": "Unread", "hideRead": true}),
        Some(&reader),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(second, Value::Null);
    let (status, _, _) = request(
        &f.router,
        "DELETE",
        &format!("/api/v0/shelves/{shelf_id}"),
        Value::Null,
        Some(&reader),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (status, _, after_delete) = request(
        &f.router,
        "POST",
        "/api/v0/shelves/default",
        json!({"name": "Unread", "hideRead": true}),
        Some(&reader),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(after_delete, Value::Null);
    let (status, _, list) = request(
        &f.router,
        "GET",
        "/api/v0/shelves",
        Value::Null,
        Some(&reader),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(list, json!([]));
    let _ = (f.reader, f.other, f.dune, f.second);
    f.service.stop().await;
}

#[tokio::test]
async fn source_routes_add_match_query_narrow_and_isolate_readers() {
    let f = fixture().await;
    let reader = sign_in(&f.router, "reader", "reader-password").await;
    let other = sign_in(&f.router, "other", "other-password").await;

    let (status, _, connections) = request(
        &f.router,
        "GET",
        "/api/v0/sources/connections",
        Value::Null,
        Some(&reader),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{connections}");
    assert_eq!(connections.as_array().unwrap().len(), 1);
    assert_eq!(connections[0]["source"], "hardcover");
    assert_eq!(connections[0]["accountName"], "reader");

    let (status, _, feeds) = request(
        &f.router,
        "GET",
        "/api/v0/sources/hardcover/feeds",
        Value::Null,
        Some(&reader),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{feeds}");
    assert_eq!(feeds.as_array().unwrap().len(), 8);

    // Preparing a draft feed fetches and matches it without linking it to a shelf.
    let (status, _, prepared) = request(
        &f.router,
        "POST",
        "/api/v0/sources/hardcover/feeds/status:1/prepare",
        Value::Null,
        Some(&reader),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{prepared}");
    assert_eq!(prepared["status"], "ok");
    assert_eq!(prepared["feedName"], "Want to read");
    let mut prepared_ids: Vec<&str> = prepared["matchedBookIds"]
        .as_array()
        .unwrap()
        .iter()
        .map(|id| id.as_str().unwrap())
        .collect();
    prepared_ids.sort();
    let mut expected_ids = [f.dune.as_str(), f.second.as_str()];
    expected_ids.sort();
    assert_eq!(prepared_ids, expected_ids);
    assert_eq!(prepared["unmatchedCount"], 0);

    let (status, _, draft_page) = request(
        &f.router,
        "POST",
        "/api/v0/books/query",
        json!({
            "text": null,
            "hide_read": false,
            "only_included": true,
            "draft_source_feeds": [{"source": "hardcover", "feedId": "status:1"}],
            "limit": 50,
            "offset": 0,
            "sort": "TitleAsc"
        }),
        Some(&reader),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{draft_page}");
    assert_eq!(draft_page["total"], 2);

    let (status, _, other_draft_page) = request(
        &f.router,
        "POST",
        "/api/v0/books/query",
        json!({
            "text": null,
            "hide_read": false,
            "only_included": true,
            "draft_source_feeds": [{"source": "hardcover", "feedId": "status:1"}],
            "limit": 50,
            "offset": 0,
            "sort": "TitleAsc"
        }),
        Some(&other),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{other_draft_page}");
    assert_eq!(other_draft_page["total"], 0);

    let (status, _, shelf) = request(
        &f.router,
        "POST",
        "/api/v0/shelves",
        json!({"name": "To read next"}),
        Some(&reader),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{shelf}");
    let shelf_id = shelf["id"].as_str().unwrap().to_string();

    let (status, _, other_shelf) = request(
        &f.router,
        "POST",
        "/api/v0/shelves",
        json!({"name": "Other shelf"}),
        Some(&other),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{other_shelf}");
    let other_shelf_id = other_shelf["id"].as_str().unwrap().to_string();

    let (status, _, added) = request(
        &f.router,
        "POST",
        &format!("/api/v0/shelves/{shelf_id}/sources"),
        json!({"source": "hardcover", "feedId": "status:1"}),
        Some(&reader),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{added}");
    assert_eq!(added["status"], "ok");
    assert_eq!(added["feedName"], "Want to read");
    assert_eq!(added["unmatchedEntries"], json!([]));

    let (status, _, list) = request(
        &f.router,
        "GET",
        &format!("/api/v0/shelves/{shelf_id}/sources"),
        Value::Null,
        Some(&reader),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{list}");
    assert_eq!(list.as_array().unwrap().len(), 1);

    // The book drawer's shelf list names the source that put a book there.
    let (status, _, book_shelves) = request(
        &f.router,
        "GET",
        &format!("/api/v0/shelves/by-book/{}", f.dune),
        Value::Null,
        Some(&reader),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{book_shelves}");
    assert_eq!(book_shelves.as_array().unwrap().len(), 1);
    assert_eq!(book_shelves[0]["shelfName"], "To read next");
    assert_eq!(book_shelves[0]["source"]["source"], "hardcover");
    assert_eq!(book_shelves[0]["source"]["feedName"], "Want to read");
    assert_eq!(
        book_shelves[0]["source"]["entryWebUrl"],
        "https://hardcover.app/books/dune"
    );
    let (status, _, other_shelves) = request(
        &f.router,
        "GET",
        &format!("/api/v0/shelves/by-book/{}", f.dune),
        Value::Null,
        Some(&other),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{other_shelves}");
    assert_eq!(other_shelves, json!([]));

    // Server-side query resolution: source_shelf_id returns the matched books.
    let (status, _, page) = request(
        &f.router,
        "POST",
        "/api/v0/books/query",
        json!({
            "text": null,
            "hide_read": false,
            "only_included": true,
            "source_shelf_id": shelf_id,
            "limit": 50,
            "offset": 0,
            "sort": "TitleAsc"
        }),
        Some(&reader),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{page}");
    let mut titles: Vec<&str> = page["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|book| book["title"].as_str().unwrap())
        .collect();
    titles.sort();
    assert_eq!(titles, ["Dune all edition", "Second Book"]);
    assert_eq!(page["total"], 2);

    // Another reader can neither see nor use the shelf or its source.
    for (method, path, body) in [
        (
            "GET",
            format!("/api/v0/shelves/{shelf_id}/sources"),
            Value::Null,
        ),
        (
            "POST",
            format!("/api/v0/shelves/{shelf_id}/sources"),
            json!({"source": "hardcover", "feedId": "status:1"}),
        ),
        (
            "DELETE",
            format!("/api/v0/shelves/{shelf_id}/sources/hardcover/status:1"),
            Value::Null,
        ),
    ] {
        let (status, _, error) = request(&f.router, method, &path, body, Some(&other)).await;
        assert_eq!(status, StatusCode::NOT_FOUND, "{method} {path}: {error}");
    }
    let (status, _, error) = request(
        &f.router,
        "POST",
        "/api/v0/books/query",
        json!({
            "text": null,
            "hide_read": false,
            "only_included": true,
            "source_shelf_id": shelf_id,
            "limit": 50,
            "offset": 0,
            "sort": "TitleAsc"
        }),
        Some(&other),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "{error}");

    // A shelf saved or duplicated from it keeps its feed and books.
    let (status, _, copy) = request(
        &f.router,
        "POST",
        "/api/v0/shelves",
        json!({"name": "To read next copy"}),
        Some(&reader),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{copy}");
    let copy_id = copy["id"].as_str().unwrap().to_string();
    let copy_path = format!("/api/v0/shelves/{copy_id}/sources/copy");
    let (status, _, error) = request(
        &f.router,
        "POST",
        &copy_path,
        json!({"fromShelfId": shelf_id}),
        Some(&other),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "{error}");
    let (status, _, copied) = request(
        &f.router,
        "POST",
        &copy_path,
        json!({"fromShelfId": shelf_id}),
        Some(&reader),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{copied}");
    assert_eq!(copied.as_array().unwrap().len(), 1);
    assert_eq!(copied[0]["shelfId"], copy_id.as_str());
    assert_eq!(copied[0]["feedId"], "status:1");
    let (status, _, copy_page) = request(
        &f.router,
        "POST",
        "/api/v0/books/query",
        json!({
            "text": null,
            "hide_read": false,
            "only_included": true,
            "source_shelf_id": copy_id,
            "limit": 50,
            "offset": 0,
            "sort": "TitleAsc"
        }),
        Some(&reader),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{copy_page}");
    assert_eq!(copy_page["total"], 2);

    // Other's own shelf gets its own snapshot/source.
    let (status, _, other_added) = request(
        &f.router,
        "POST",
        &format!("/api/v0/shelves/{other_shelf_id}/sources"),
        json!({"source": "hardcover", "feedId": "status:1"}),
        Some(&other),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{other_added}");

    // Manual refresh: once ok, then capped with Retry-After after 3 uses.
    let refresh_path = "/api/v0/sources/hardcover/feeds/status:1/refresh";
    let (status, _, refreshed) =
        request(&f.router, "POST", refresh_path, Value::Null, Some(&reader)).await;
    assert_eq!(status, StatusCode::OK, "{refreshed}");
    assert_eq!(refreshed["status"], "ok");
    let (status, _, _) = request(&f.router, "POST", refresh_path, Value::Null, Some(&reader)).await;
    assert_eq!(status, StatusCode::OK);
    let (status, _, _) = request(&f.router, "POST", refresh_path, Value::Null, Some(&reader)).await;
    assert_eq!(status, StatusCode::OK);
    let (status, headers, error) =
        request(&f.router, "POST", refresh_path, Value::Null, Some(&reader)).await;
    assert_eq!(status, StatusCode::TOO_MANY_REQUESTS, "{error}");
    assert!(headers.contains_key("retry-after"));
    assert_eq!(error["code"], "rateLimited");
    assert!(error["message"]
        .as_str()
        .unwrap()
        .starts_with("You can refresh again in about "));

    // A 401 from Hardcover marks the snapshot stale but keeps the shelf's books.
    f.stub.lock().unwrap().unauthorized = true;
    let (status, _, stale) = request(
        &f.router,
        "POST",
        "/api/v0/sources/hardcover/feeds/status:1/refresh",
        Value::Null,
        Some(&other),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{stale}");
    assert_eq!(stale["status"], "stale");
    assert!(stale["errorMessage"]
        .as_str()
        .unwrap()
        .contains("Replace it in Settings"));
    let (_, _, other_list) = request(
        &f.router,
        "GET",
        &format!("/api/v0/shelves/{other_shelf_id}/sources"),
        Value::Null,
        Some(&other),
    )
    .await;
    assert_eq!(other_list[0]["status"], "stale");
    let (_, _, other_page) = request(
        &f.router,
        "POST",
        "/api/v0/books/query",
        json!({
            "text": null,
            "hide_read": false,
            "only_included": true,
            "source_shelf_id": other_shelf_id,
            "limit": 50,
            "offset": 0,
            "sort": "TitleAsc"
        }),
        Some(&other),
    )
    .await;
    assert_eq!(
        other_page["items"].as_array().unwrap().len(),
        2,
        "books are kept after 401"
    );

    let (status, _, _) = request(
        &f.router,
        "DELETE",
        &format!("/api/v0/shelves/{shelf_id}/sources/hardcover/status:1"),
        Value::Null,
        Some(&reader),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (_, _, list) = request(
        &f.router,
        "GET",
        &format!("/api/v0/shelves/{shelf_id}/sources"),
        Value::Null,
        Some(&reader),
    )
    .await;
    assert_eq!(list, json!([]));

    let _ = (f.reader, f.other, f.dune, f.second);
    f.service.stop().await;
}
