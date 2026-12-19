use std::{
    collections::HashMap,
    path::Path,
    sync::{Arc, Mutex},
};

use axum::{
    extract::State,
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::post,
    Json, Router,
};
use citadel_core::{
    contracts::{IdentifierKind, NewShelf, SnapshotStatus},
    shelves::ShelfService,
    sources::{resolve_query_sources, SourceService},
    store::CitadelStore,
    vault::Vault,
};
use citadel_host::RouterHttp;
use citadel_metadata::{ClientOptions, Endpoints, MetadataClient};
use libcalibre::{BookAdd, Library};
use serde_json::{json, Value};

struct Stub {
    status_entries: Value,
    unauthorized: bool,
    fail: bool,
    status_fetches: usize,
    feed_listings: usize,
}

type SharedStub = Arc<Mutex<Stub>>;

struct Fixture {
    directory: tempfile::TempDir,
    db_path: std::path::PathBuf,
    store: CitadelStore,
    vault: Vault,
    library_id: String,
    dune: String,
    second: String,
    alice: String,
    bob: String,
    shelf: String,
    stub: SharedStub,
    client: MetadataClient,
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

fn library(directory: &Path) -> (String, String, String) {
    let path = directory.join("library");
    std::fs::create_dir_all(&path).unwrap();
    let mut library = Library::create_library_at(&path).unwrap();
    let library_id = library.library_uuid().unwrap();
    let dune = add_book(
        &mut library,
        "Dune all edition",
        &[("isbn", "9780316556347")],
    );
    let second = add_book(&mut library, "Second Book", &[("goodreads", "222")]);
    (library_id, dune, second)
}

async fn graphql(State(stub): State<SharedStub>, Json(body): Json<Value>) -> Response {
    let mut state = stub.lock().unwrap();
    if state.unauthorized {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({
                "error": "invalid_token",
                "error_description": "Token is not associated with a user"
            })),
        )
            .into_response();
    }
    if state.fail {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({"errors": [{"message": "unavailable"}]})),
        )
            .into_response();
    }
    let query = body["query"].as_str().unwrap_or_default();
    if query.contains("HardcoverAccountAndStatuses") {
        state.feed_listings += 1;
        Json(
            serde_json::from_str::<Value>(include_str!("../fixtures/hardcover_feeds_account.json"))
                .unwrap(),
        )
        .into_response()
    } else if query.contains("HardcoverLists") {
        Json(
            serde_json::from_str::<Value>(include_str!("../fixtures/hardcover_feeds_lists.json"))
                .unwrap(),
        )
        .into_response()
    } else if query.contains("HardcoverMe") {
        Json(json!({"data": {"me": [{"id": 42}]}})).into_response()
    } else if query.contains("HardcoverStatusEntries") {
        state.status_fetches += 1;
        Json(state.status_entries.clone()).into_response()
    } else if query.contains("HardcoverListEntries") {
        Json(
            serde_json::from_str::<Value>(include_str!(
                "../fixtures/hardcover_feeds_list_entries.json"
            ))
            .unwrap(),
        )
        .into_response()
    } else {
        panic!("unexpected query: {query}");
    }
}

fn fixture() -> Fixture {
    let directory = tempfile::tempdir().unwrap();
    let (library_id, dune, second) = library(directory.path());
    let db_path = directory.path().join("citadel.db");
    let store = CitadelStore::open(&db_path).unwrap();
    store
        .register_library(&library_id, &directory.path().join("library"), None)
        .unwrap();
    let vault = Vault::from_key([9; 32]);
    let alice = store.create_user("alice", "alice-password").unwrap();
    let bob = store.create_user("bob", "bob-password").unwrap();
    store
        .save_provider_credential(&vault, &alice.id, "hardcover", "alice-token", Some("alice"))
        .unwrap();
    store
        .save_provider_credential(&vault, &bob.id, "hardcover", "bob-token", Some("bob"))
        .unwrap();
    let shelf = ShelfService::new(&store)
        .create_shelf(
            &alice.id,
            &library_id,
            NewShelf {
                name: "To read next".into(),
                ..NewShelf::default()
            },
        )
        .unwrap();
    let status_entries = serde_json::from_str::<Value>(include_str!(
        "../fixtures/hardcover_feeds_status_entries.json"
    ))
    .unwrap();
    let stub = Arc::new(Mutex::new(Stub {
        status_entries,
        unauthorized: false,
        fail: false,
        status_fetches: 0,
        feed_listings: 0,
    }));
    let router = Router::new()
        .route("/graphql", post(graphql))
        .with_state(stub.clone());
    let client = MetadataClient::with_endpoints(
        ClientOptions {
            version: "test".into(),
            ..ClientOptions::default()
        },
        Endpoints {
            hardcover: "http://127.0.0.1/graphql".into(),
            ..Endpoints::default()
        },
        Arc::new(RouterHttp::new(router)),
    )
    .unwrap();
    Fixture {
        directory,
        db_path,
        store,
        vault,
        library_id,
        dune,
        second,
        alice: alice.id,
        bob: bob.id,
        shelf: shelf.id,
        stub,
        client,
    }
}

#[tokio::test(start_paused = true)]
async fn connections_feeds_and_add_source_match_all_editions() {
    let f = fixture();
    let service = SourceService::new(&f.store, &f.vault, &f.client);
    let connections = service.list_connections(&f.alice).unwrap();
    assert_eq!(connections.len(), 1);
    assert_eq!(connections[0].source.0, "hardcover");
    assert_eq!(connections[0].account_name.as_deref(), Some("alice"));
    assert!(connections[0]
        .capabilities
        .contains(&citadel_core::contracts::Capability::ShelfFeeds));

    let feeds = service.list_feeds(&f.alice, "hardcover").await.unwrap();
    assert_eq!(feeds.len(), 8);
    assert_eq!(feeds[0].id, "status:1");

    let status = service
        .add_shelf_source(&f.alice, &f.shelf, "hardcover", "status:1", 1_000)
        .await
        .unwrap();
    assert_eq!(status.status, SnapshotStatus::Ok);
    assert_eq!(status.feed_name, "Want to read");
    assert!(status.unmatched_entries.is_empty());
    let mut matched = service
        .source_book_ids(&f.alice, &f.shelf, &f.library_id)
        .unwrap();
    matched.sort();
    let mut expected = vec![f.dune.clone(), f.second.clone()];
    expected.sort();
    assert_eq!(matched, expected);
    let mut status_matched = status.matched_book_ids.clone();
    status_matched.sort();
    assert_eq!(status_matched, expected);

    // The ISBN from Dune's *second* edition (not the selected edition) is
    // stored, proving every edition is fetched and matched.
    let snapshot = f
        .store
        .snapshot(&f.alice, "hardcover", "status:1")
        .unwrap()
        .unwrap();
    let isbn_values: Vec<String> = f
        .store
        .snapshot_identifiers_by_kind(snapshot.id, IdentifierKind::Isbn.as_str())
        .unwrap()
        .into_iter()
        .map(|(_, value)| value)
        .collect();
    assert!(isbn_values.contains(&"0316556343".to_string()));
    assert!(isbn_values.contains(&"9780316556347".to_string()));
    assert!(isbn_values.contains(&"9780441172719".to_string()));

    // A query can resolve the shelf's source ids server-side.
    let mut query = citadel_core::contracts::LibraryBookQuery {
        source_shelf_id: Some(f.shelf.clone()),
        ..Default::default()
    };
    resolve_query_sources(&f.store, &f.alice, &f.library_id, &mut query).unwrap();
    assert!(query.source_shelf_id.is_none());
    let mut query_ids = query.source_book_ids.clone();
    query_ids.sort();
    assert_eq!(query_ids, expected);

    // Another reader can neither see nor use Alice's shelf or snapshot.
    let bob_shelf = ShelfService::new(&f.store)
        .create_shelf(
            &f.bob,
            &f.library_id,
            NewShelf {
                name: "Bob's shelf".into(),
                ..NewShelf::default()
            },
        )
        .unwrap();
    assert!(service.shelf_source_status(&f.bob, &f.shelf).is_err());
    assert!(service
        .add_shelf_source(&f.bob, &f.shelf, "hardcover", "status:1", 1_000)
        .await
        .is_err());
    assert!(service
        .source_book_ids(&f.bob, &f.shelf, &f.library_id)
        .is_err());
    assert_eq!(
        f.store.snapshot(&f.bob, "hardcover", "status:1").unwrap(),
        None
    );
    // Bob's own shelf gets his own snapshot.
    service
        .add_shelf_source(&f.bob, &bob_shelf.id, "hardcover", "status:1", 1_001)
        .await
        .unwrap();
    let bob_snapshot = f
        .store
        .snapshot(&f.bob, "hardcover", "status:1")
        .unwrap()
        .unwrap();
    assert_ne!(bob_snapshot.id, snapshot.id);
}

#[tokio::test(start_paused = true)]
async fn refresh_with_changed_feed_updates_matches_and_unmatched_entries() {
    let f = fixture();
    let service = SourceService::new(&f.store, &f.vault, &f.client);
    service
        .add_shelf_source(&f.alice, &f.shelf, "hardcover", "status:1", 1_000)
        .await
        .unwrap();

    {
        let mut stub = f.stub.lock().unwrap();
        let mut entries = stub.status_entries.clone();
        let rows = entries["data"]["user_books"].as_array_mut().unwrap();
        for row in rows {
            if row["id"] == json!(102) {
                row["book"]["book_mappings"] = json!([]);
            }
        }
        stub.status_entries = entries;
    }
    let refreshed = service
        .refresh(&f.alice, "hardcover", "status:1", 2_000)
        .await
        .unwrap();
    assert_eq!(refreshed.status, SnapshotStatus::Ok);
    assert_eq!(refreshed.fetched_at, Some(2_000));
    assert_eq!(
        service
            .source_book_ids(&f.alice, &f.shelf, &f.library_id)
            .unwrap(),
        vec![f.dune.clone()]
    );
    let statuses = service.shelf_source_status(&f.alice, &f.shelf).unwrap();
    assert_eq!(statuses.len(), 1);
    assert_eq!(statuses[0].matched_book_ids, vec![f.dune.clone()]);
    assert_eq!(statuses[0].unmatched_entries.len(), 1);
    assert_eq!(statuses[0].unmatched_entries[0].title, "Second Book");
}

#[tokio::test(start_paused = true)]
async fn unauthorized_refresh_marks_stale_and_keeps_books_across_reopen() {
    let f = fixture();
    let shelf = f.shelf.clone();
    let alice = f.alice.clone();
    let library_id = f.library_id.clone();
    let dune = f.dune.clone();
    let second = f.second.clone();
    {
        let service = SourceService::new(&f.store, &f.vault, &f.client);
        service
            .add_shelf_source(&alice, &shelf, "hardcover", "status:1", 1_000)
            .await
            .unwrap();
        f.stub.lock().unwrap().unauthorized = true;
        let refreshed = service
            .refresh(&alice, "hardcover", "status:1", 2_000)
            .await
            .unwrap();
        assert_eq!(refreshed.status, SnapshotStatus::Stale);
        assert_eq!(refreshed.error_code.as_deref(), Some("unauthorized"));
        assert!(refreshed
            .error_message
            .as_deref()
            .unwrap()
            .contains("Replace it in Settings"));
    }

    drop(f.store);
    let reopened = CitadelStore::open(&f.db_path).unwrap();
    let service = SourceService::new(&reopened, &f.vault, &f.client);
    let statuses = service.shelf_source_status(&alice, &shelf).unwrap();
    assert_eq!(statuses[0].status, SnapshotStatus::Stale);
    assert_eq!(statuses[0].fetched_at, Some(1_000));
    let mut matched = service
        .source_book_ids(&alice, &shelf, &library_id)
        .unwrap();
    matched.sort();
    let mut expected = vec![dune, second];
    expected.sort();
    assert_eq!(matched, expected);
}

#[tokio::test(start_paused = true)]
async fn network_failure_marks_failed_and_keeps_books() {
    let f = fixture();
    let service = SourceService::new(&f.store, &f.vault, &f.client);
    service
        .add_shelf_source(&f.alice, &f.shelf, "hardcover", "status:1", 1_000)
        .await
        .unwrap();
    f.stub.lock().unwrap().fail = true;
    let refreshed = service
        .refresh(&f.alice, "hardcover", "status:1", 2_000)
        .await
        .unwrap();
    assert_eq!(refreshed.status, SnapshotStatus::Failed);
    assert_eq!(refreshed.error_code.as_deref(), Some("network"));
    assert_eq!(
        service
            .source_book_ids(&f.alice, &f.shelf, &f.library_id)
            .unwrap()
            .len(),
        2
    );
}

#[tokio::test(start_paused = true)]
async fn manual_refresh_cap_returns_retry_after_and_background_refresh_respects_interval() {
    let f = fixture();
    let service = SourceService::new(&f.store, &f.vault, &f.client);
    service
        .add_shelf_source(&f.alice, &f.shelf, "hardcover", "status:1", 1_000)
        .await
        .unwrap();

    service
        .refresh(&f.alice, "hardcover", "status:1", 2_000)
        .await
        .unwrap();
    service
        .refresh(&f.alice, "hardcover", "status:1", 2_100)
        .await
        .unwrap();
    service
        .refresh(&f.alice, "hardcover", "status:1", 2_200)
        .await
        .unwrap();
    let error = service
        .refresh(&f.alice, "hardcover", "status:1", 2_300)
        .await
        .unwrap_err();
    assert_eq!(
        error.code,
        citadel_core::error::LibraryErrorCode::RateLimited
    );
    assert_eq!(error.retry_after_secs, Some(300));
    assert_eq!(error.message, "You can refresh again in about 5 minutes.");

    let before_due = service.refresh_due(2_200 + 899).await.unwrap();
    assert_eq!(before_due.attempted, 0);
    let due = service.refresh_due(2_200 + 900).await.unwrap();
    assert_eq!(due.attempted, 1);
    assert_eq!(due.succeeded, 1);
    let snapshot = f
        .store
        .snapshot(&f.alice, "hardcover", "status:1")
        .unwrap()
        .unwrap();
    assert_eq!(snapshot.last_attempt_at, 2_200 + 900);
}

#[tokio::test(start_paused = true)]
async fn library_changes_rematch_snapshots() {
    let f = fixture();
    let service = SourceService::new(&f.store, &f.vault, &f.client);
    service
        .add_shelf_source(&f.alice, &f.shelf, "hardcover", "status:1", 1_000)
        .await
        .unwrap();
    assert_eq!(
        service
            .source_book_ids(&f.alice, &f.shelf, &f.library_id)
            .unwrap()
            .len(),
        2
    );

    let second_id = libcalibre::BookId(f.second.parse().unwrap());
    {
        let mut library = Library::open(f.directory.path().join("library")).unwrap();
        library
            .update_book(
                second_id,
                libcalibre::BookUpdate {
                    identifiers: Some(HashMap::new()),
                    ..Default::default()
                },
            )
            .unwrap();
    }
    service.rematch_changed_libraries(1_100).unwrap();
    assert_eq!(
        service
            .source_book_ids(&f.alice, &f.shelf, &f.library_id)
            .unwrap(),
        vec![f.dune.clone()]
    );
    {
        let mut library = Library::open(f.directory.path().join("library")).unwrap();
        library
            .update_book(
                second_id,
                libcalibre::BookUpdate {
                    identifiers: Some(HashMap::from([(
                        "goodreads".to_string(),
                        "222".to_string(),
                    )])),
                    ..Default::default()
                },
            )
            .unwrap();
    }
    service.rematch_changed_libraries(1_200).unwrap();
    assert_eq!(
        service
            .source_book_ids(&f.alice, &f.shelf, &f.library_id)
            .unwrap()
            .len(),
        2
    );
}

#[tokio::test(start_paused = true)]
async fn deleting_a_shelf_and_a_user_cleans_sources_and_snapshots() {
    let f = fixture();
    let service = SourceService::new(&f.store, &f.vault, &f.client);
    service
        .add_shelf_source(&f.alice, &f.shelf, "hardcover", "status:1", 1_000)
        .await
        .unwrap();
    let snapshot_id = f
        .store
        .snapshot(&f.alice, "hardcover", "status:1")
        .unwrap()
        .unwrap()
        .id;
    ShelfService::new(&f.store)
        .delete_shelf(&f.alice, &f.shelf)
        .unwrap();
    assert_eq!(
        f.store.snapshot(&f.alice, "hardcover", "status:1").unwrap(),
        None
    );

    let alice_shelf = ShelfService::new(&f.store)
        .create_shelf(
            &f.alice,
            &f.library_id,
            NewShelf {
                name: "Again".into(),
                ..NewShelf::default()
            },
        )
        .unwrap();
    service
        .add_shelf_source(&f.alice, &alice_shelf.id, "hardcover", "status:1", 1_100)
        .await
        .unwrap();
    f.store.remove_user("alice").unwrap();
    assert_eq!(
        f.store.snapshot(&f.alice, "hardcover", "status:1").unwrap(),
        None
    );
    assert!(f.store.snapshot_entries(snapshot_id).unwrap().is_empty());
}

#[tokio::test(start_paused = true)]
async fn prepare_feed_fetches_when_missing_or_stale_matches_and_stays_unused() {
    let f = fixture();
    {
        let mut stub = f.stub.lock().unwrap();
        let extra = serde_json::json!({
            "id": 103,
            "edition_id": null,
            "date_added": null,
            "created_at": "2026-01-06T00:00:00Z",
            "book": {
                "id": 902,
                "title": "Not in the library",
                "slug": "not-in-the-library",
                "contributions": [],
                "book_mappings": [],
                "editions": []
            },
            "edition": null
        });
        stub.status_entries["data"]["user_books"]
            .as_array_mut()
            .unwrap()
            .push(extra);
    }
    let service = SourceService::new(&f.store, &f.vault, &f.client);
    let first = service
        .prepare_feed(&f.alice, &f.library_id, "hardcover", "status:1", 1_000)
        .await
        .unwrap();
    assert_eq!(first.status, SnapshotStatus::Ok);
    assert_eq!(first.feed_name, "Want to read");
    let mut matched = first.matched_book_ids.clone();
    matched.sort();
    let mut expected = vec![f.dune.clone(), f.second.clone()];
    expected.sort();
    assert_eq!(matched, expected);
    assert_eq!(first.unmatched_count, 1);
    assert_eq!(first.unmatched_entries.len(), 1);
    assert_eq!(first.unmatched_entries[0].title, "Not in the library");
    assert!(f
        .store
        .list_shelf_sources(&f.alice, &f.shelf)
        .unwrap()
        .is_empty());
    assert_eq!(f.stub.lock().unwrap().status_fetches, 1);
    assert!(f.store.due_feeds(10_000).unwrap().is_empty());

    let fresh = service
        .prepare_feed(&f.alice, &f.library_id, "hardcover", "status:1", 1_100)
        .await
        .unwrap();
    assert_eq!(fresh.matched_book_ids, first.matched_book_ids);
    assert_eq!(f.stub.lock().unwrap().status_fetches, 1);

    let stale = service
        .prepare_feed(
            &f.alice,
            &f.library_id,
            "hardcover",
            "status:1",
            1_100 + citadel_core::sources::BACKGROUND_REFRESH_INTERVAL_SECONDS,
        )
        .await
        .unwrap();
    assert_eq!(stale.status, SnapshotStatus::Ok);
    assert_eq!(f.stub.lock().unwrap().status_fetches, 2);

    let mut query = citadel_core::contracts::LibraryBookQuery {
        draft_source_feeds: vec![citadel_core::contracts::SourceFeedRef {
            source: "hardcover".into(),
            feed_id: "status:1".into(),
        }],
        ..Default::default()
    };
    resolve_query_sources(&f.store, &f.alice, &f.library_id, &mut query).unwrap();
    assert!(query.draft_source_feeds.is_empty());
    let mut ids = query.source_book_ids.clone();
    ids.sort();
    assert_eq!(ids, expected);

    // Another reader's draft feed names resolve to nothing.
    let mut bob_query = citadel_core::contracts::LibraryBookQuery {
        draft_source_feeds: vec![citadel_core::contracts::SourceFeedRef {
            source: "hardcover".into(),
            feed_id: "status:1".into(),
        }],
        ..Default::default()
    };
    resolve_query_sources(&f.store, &f.bob, &f.library_id, &mut bob_query).unwrap();
    assert!(bob_query.source_book_ids.is_empty());
}

#[tokio::test(start_paused = true)]
async fn prepare_feed_surfaces_a_failed_fetch_without_linking_a_shelf() {
    let f = fixture();
    f.stub.lock().unwrap().fail = true;
    let service = SourceService::new(&f.store, &f.vault, &f.client);
    let error = service
        .prepare_feed(&f.alice, &f.library_id, "hardcover", "status:1", 1_000)
        .await
        .unwrap_err();
    assert_eq!(
        error.code,
        citadel_core::error::LibraryErrorCode::Unavailable
    );
    assert!(error.message.contains("503"));
    assert!(f
        .store
        .list_shelf_sources(&f.alice, &f.shelf)
        .unwrap()
        .is_empty());
    assert!(f.store.due_feeds(10_000).unwrap().is_empty());
}

#[tokio::test(start_paused = true)]
async fn copying_shelf_sources_keeps_feeds_and_books_without_fetching() {
    let f = fixture();
    let service = SourceService::new(&f.store, &f.vault, &f.client);
    service
        .add_shelf_source(&f.alice, &f.shelf, "hardcover", "status:1", 1_000)
        .await
        .unwrap();
    let fetches = f.stub.lock().unwrap().status_fetches;
    let copy = ShelfService::new(&f.store)
        .create_shelf(
            &f.alice,
            &f.library_id,
            NewShelf {
                name: "To read next copy".into(),
                ..NewShelf::default()
            },
        )
        .unwrap();

    let statuses = service
        .copy_shelf_sources(&f.alice, &f.shelf, &copy.id, 1_010)
        .unwrap();
    assert_eq!(statuses.len(), 1);
    assert_eq!(statuses[0].shelf_id, copy.id);
    assert_eq!(statuses[0].feed_id, "status:1");
    assert_eq!(statuses[0].status, SnapshotStatus::Ok);
    assert_eq!(f.stub.lock().unwrap().status_fetches, fetches);
    let mut original = service
        .source_book_ids(&f.alice, &f.shelf, &f.library_id)
        .unwrap();
    let mut copied = service
        .source_book_ids(&f.alice, &copy.id, &f.library_id)
        .unwrap();
    original.sort();
    copied.sort();
    assert_eq!(copied, original);
    assert!(!copied.is_empty());

    assert!(service
        .copy_shelf_sources(&f.bob, &f.shelf, &copy.id, 1_020)
        .is_err());
}

#[tokio::test]
async fn adding_a_feed_just_picked_asks_hardcover_nothing_more() {
    let f = fixture();
    let service = SourceService::new(&f.store, &f.vault, &f.client);
    service.list_feeds(&f.alice, "hardcover").await.unwrap();
    service
        .prepare_feed(&f.alice, &f.library_id, "hardcover", "status:1", 1_000)
        .await
        .unwrap();
    let listings = f.stub.lock().unwrap().feed_listings;
    let fetches = f.stub.lock().unwrap().status_fetches;
    assert_eq!(listings, 1);

    service
        .add_shelf_source(&f.alice, &f.shelf, "hardcover", "status:1", 1_010)
        .await
        .unwrap();
    assert_eq!(f.stub.lock().unwrap().feed_listings, listings);
    assert_eq!(f.stub.lock().unwrap().status_fetches, fetches);

    service.list_feeds(&f.alice, "hardcover").await.unwrap();
    assert_eq!(f.stub.lock().unwrap().feed_listings, listings + 1);
}
