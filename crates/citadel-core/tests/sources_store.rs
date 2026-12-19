use citadel_core::{
    contracts::{FeedEntry, Identifier, IdentifierKind, NewShelf, SnapshotStatus},
    shelves::ShelfService,
    store::{CitadelStore, NewShelfSourceRecord},
    vault::Vault,
};

const LIBRARY_ID: &str = "source-library";

fn fixture() -> (tempfile::TempDir, CitadelStore, Vault, String, String) {
    let directory = tempfile::tempdir().unwrap();
    let library_path = directory.path().join("library");
    std::fs::create_dir(&library_path).unwrap();
    let store = CitadelStore::open(&directory.path().join("citadel.db")).unwrap();
    store
        .register_library(LIBRARY_ID, &library_path, None)
        .unwrap();
    let vault = Vault::open_or_create(&directory.path().join("secrets")).unwrap();
    let alice = store.create_user("alice", "alice-password").unwrap();
    let bob = store.create_user("bob", "bob-password").unwrap();
    store
        .save_provider_credential(&vault, &alice.id, "hardcover", "alice-token", Some("alice"))
        .unwrap();
    (directory, store, vault, alice.id, bob.id)
}

fn new_shelf(name: &str) -> NewShelf {
    NewShelf {
        name: name.into(),
        ..NewShelf::default()
    }
}

fn shelf_source(source: &str, feed_id: &str) -> NewShelfSourceRecord {
    NewShelfSourceRecord {
        id: uuid::Uuid::new_v4().to_string(),
        source: source.into(),
        feed_id: feed_id.into(),
        feed_kind: r#"{"readingStatus":"wantToRead"}"#.into(),
        feed_name: "Want to Read".into(),
        feed_web_url: Some("https://hardcover.app/@alice/books/want-to-read".into()),
    }
}

fn entry(id: &str, title: &str, identifiers: &[(IdentifierKind, &str)]) -> FeedEntry {
    FeedEntry {
        id: id.into(),
        title: title.into(),
        authors: vec!["Author".into()],
        identifiers: identifiers
            .iter()
            .map(|(kind, value)| Identifier {
                kind: *kind,
                value: (*value).into(),
            })
            .collect(),
        added_at: Some("2026-01-02".into()),
        position: None,
        web_url: Some(format!("https://hardcover.app/books/{id}")),
    }
}

#[test]
fn snapshots_are_per_user_and_feed_and_shared_by_shelves_of_one_reader() {
    let (_directory, store, _vault, alice, bob) = fixture();
    let shelves = ShelfService::new(&store);
    let one = shelves
        .create_shelf(&alice, LIBRARY_ID, new_shelf("One"))
        .unwrap();
    let two = shelves
        .create_shelf(&alice, LIBRARY_ID, new_shelf("Two"))
        .unwrap();
    let bob_shelf = shelves
        .create_shelf(&bob, LIBRARY_ID, new_shelf("Bob"))
        .unwrap();

    let entries = vec![
        entry(
            "1",
            "Dune",
            &[
                (IdentifierKind::Isbn, "9780316556347"),
                (IdentifierKind::Isbn, "9780316556347"),
            ],
        ),
        entry("2", "Other", &[(IdentifierKind::Goodreads, "222")]),
    ];
    let snapshot = store
        .save_snapshot_success(&alice, "hardcover", "status:1", 100, &entries, None)
        .unwrap();
    assert_eq!(snapshot.status, "ok");
    assert_eq!(snapshot.fetched_at, Some(100));
    // Identifiers are deduplicated per entry.
    assert_eq!(
        store
            .snapshot_identifiers_by_kind(snapshot.id, "isbn")
            .unwrap(),
        vec![("1".to_string(), "9780316556347".to_string())]
    );

    let added = store
        .add_shelf_source(&alice, &one.id, shelf_source("hardcover", "status:1"))
        .unwrap();
    store
        .add_shelf_source(&alice, &two.id, shelf_source("hardcover", "status:1"))
        .unwrap();
    assert_eq!(
        store.add_shelf_source(&alice, &one.id, shelf_source("hardcover", "status:1")),
        Err(citadel_core::store::StoreError::Conflict(
            "That source feed is already on this shelf.".into()
        ))
    );
    assert_eq!(store.list_shelf_sources(&alice, &one.id).unwrap().len(), 1);

    // Bob cannot read or attach to Alice's shelf, and has no snapshot.
    assert!(matches!(
        store.list_shelf_sources(&bob, &one.id),
        Err(citadel_core::store::StoreError::NotFound(_))
    ));
    assert!(matches!(
        store.add_shelf_source(&bob, &one.id, shelf_source("hardcover", "status:1")),
        Err(citadel_core::store::StoreError::NotFound(_))
    ));
    assert_eq!(store.snapshot(&bob, "hardcover", "status:1").unwrap(), None);
    store
        .add_shelf_source(&bob, &bob_shelf.id, shelf_source("hardcover", "status:1"))
        .unwrap();
    assert!(store
        .snapshot(&bob, "hardcover", "status:1")
        .unwrap()
        .is_none());

    // Removing one shelf's source keeps the shared snapshot for the other;
    // removing the last one deletes it.
    store
        .remove_shelf_source(&alice, &one.id, "hardcover", "status:1")
        .unwrap();
    assert_eq!(
        store.snapshot(&alice, "hardcover", "status:1").unwrap(),
        Some(snapshot.clone())
    );
    store
        .remove_shelf_source(&alice, &two.id, "hardcover", "status:1")
        .unwrap();
    assert_eq!(
        store.snapshot(&alice, "hardcover", "status:1").unwrap(),
        None
    );
    assert!(store.snapshot_entries(snapshot.id).unwrap().is_empty());
    let _ = added;
}

#[test]
fn deleting_a_shelf_or_user_deletes_sources_and_snapshots() {
    let (_directory, store, _vault, alice, bob) = fixture();
    let shelves = ShelfService::new(&store);
    let alice_shelf = shelves
        .create_shelf(&alice, LIBRARY_ID, new_shelf("Alice"))
        .unwrap();
    let bob_shelf = shelves
        .create_shelf(&bob, LIBRARY_ID, new_shelf("Bob"))
        .unwrap();
    let entries = vec![entry(
        "1",
        "Dune",
        &[(IdentifierKind::HardcoverSlug, "dune")],
    )];
    let snapshot = store
        .save_snapshot_success(&alice, "hardcover", "status:1", 100, &entries, None)
        .unwrap();
    store
        .add_shelf_source(
            &alice,
            &alice_shelf.id,
            shelf_source("hardcover", "status:1"),
        )
        .unwrap();
    shelves.delete_shelf(&alice, &alice_shelf.id).unwrap();
    let replacement = shelves
        .create_shelf(
            &alice,
            LIBRARY_ID,
            NewShelf {
                id: Some(alice_shelf.id.clone()),
                name: "Replacement".into(),
                ..NewShelf::default()
            },
        )
        .unwrap();
    assert!(store
        .list_shelf_sources(&alice, &replacement.id)
        .unwrap()
        .is_empty());
    assert_eq!(
        store.snapshot(&alice, "hardcover", "status:1").unwrap(),
        None
    );
    assert!(store
        .snapshot_identifiers_by_kind(snapshot.id, "hardcoverSlug")
        .unwrap()
        .is_empty());

    store
        .save_snapshot_success(&bob, "hardcover", "status:1", 100, &entries, None)
        .unwrap();
    store
        .add_shelf_source(&bob, &bob_shelf.id, shelf_source("hardcover", "status:1"))
        .unwrap();
    store.remove_user("bob").unwrap();
    assert_eq!(store.snapshot(&bob, "hardcover", "status:1").unwrap(), None);
}

#[test]
fn manual_refresh_cap_is_three_per_window_and_reports_retry_after() {
    let (_directory, store, _vault, alice, _bob) = fixture();
    let window = 600;
    let now = 1_000_000;
    assert_eq!(
        store
            .claim_manual_refresh(&alice, "hardcover", now, 3, window)
            .unwrap(),
        None
    );
    assert_eq!(
        store
            .claim_manual_refresh(&alice, "hardcover", now + 100, 3, window)
            .unwrap(),
        None
    );
    assert_eq!(
        store
            .claim_manual_refresh(&alice, "hardcover", now + 200, 3, window)
            .unwrap(),
        None
    );
    let retry = store
        .claim_manual_refresh(&alice, "hardcover", now + 300, 3, window)
        .unwrap()
        .unwrap();
    assert_eq!(retry, 300);
    assert_eq!(
        store
            .claim_manual_refresh(&alice, "hardcover", now + 600, 3, window)
            .unwrap(),
        None
    );
}

#[test]
fn failure_updates_keep_fetched_at_and_status() {
    let (_directory, store, _vault, alice, _bob) = fixture();
    let entries = vec![entry(
        "1",
        "Dune",
        &[(IdentifierKind::HardcoverSlug, "dune")],
    )];
    let ok = store
        .save_snapshot_success(&alice, "hardcover", "status:1", 100, &entries, None)
        .unwrap();
    let stale = store
        .save_snapshot_failure(
            &alice,
            "hardcover",
            "status:1",
            200,
            SnapshotStatus::Stale,
            Some("unauthorized"),
            Some("Replace the key"),
        )
        .unwrap();
    assert_eq!(stale.fetched_at, Some(100));
    assert_eq!(stale.last_attempt_at, 200);
    assert_eq!(stale.status, "stale");
    assert_eq!(stale.error_code.as_deref(), Some("unauthorized"));
    assert_eq!(
        store.snapshot_entries(ok.id).unwrap().len(),
        1,
        "entries are kept on failure"
    );
}
