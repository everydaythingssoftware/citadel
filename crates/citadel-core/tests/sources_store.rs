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
    let _ = &library_path;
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
fn book_shelves_reports_manual_rule_and_source_placements() {
    let (directory, store, _vault, alice, _bob) = fixture();
    let path = directory.path().join("library");
    let mut library = libcalibre::Library::create_library_at(&path).unwrap();
    let book = library
        .add_book(libcalibre::BookAdd {
            title: "Dune".into(),
            author_names: vec!["Frank Herbert".into()],
            tags: None,
            series: None,
            series_index: None,
            publisher: None,
            publication_date: None,
            rating: None,
            description: None,
            identifiers: [("hardcover".to_string(), "dune".to_string())]
                .into_iter()
                .collect(),
            language: None,
            file_paths: Vec::new(),
        })
        .unwrap();
    let book_id = book.id.as_i32().to_string();
    let other = library
        .add_book(libcalibre::BookAdd {
            title: "Other".into(),
            author_names: vec!["Someone".into()],
            tags: None,
            series: None,
            series_index: None,
            publisher: None,
            publication_date: None,
            rating: None,
            description: None,
            identifiers: Default::default(),
            language: None,
            file_paths: Vec::new(),
        })
        .unwrap();
    let other_id = other.id.as_i32().to_string();
    drop(library);

    let shelves = ShelfService::new(&store);
    let _manual = shelves
        .create_shelf(
            &alice,
            LIBRARY_ID,
            NewShelf {
                name: "Favourites".into(),
                include_book_ids: vec![book_id.clone()],
                ..NewShelf::default()
            },
        )
        .unwrap();
    let _by_rules = shelves
        .create_shelf(
            &alice,
            LIBRARY_ID,
            NewShelf {
                name: "Dune shelf".into(),
                query: "Dune".into(),
                ..NewShelf::default()
            },
        )
        .unwrap();

    let source_shelf = shelves
        .create_shelf(&alice, LIBRARY_ID, new_shelf("To read next"))
        .unwrap();
    let entries = vec![
        entry("1", "Dune", &[(IdentifierKind::HardcoverSlug, "dune")]),
        entry("2", "Not here", &[(IdentifierKind::Goodreads, "999")]),
    ];
    let snapshot = store
        .save_snapshot_success(&alice, "hardcover", "status:1", 100, &entries, None)
        .unwrap();
    store
        .add_shelf_source(
            &alice,
            &source_shelf.id,
            shelf_source("hardcover", "status:1"),
        )
        .unwrap();
    store
        .replace_snapshot_matches(
            snapshot.id,
            LIBRARY_ID,
            "hash",
            &[("1".into(), book_id.clone())],
            100,
        )
        .unwrap();

    let placed = shelves.book_shelves(&alice, LIBRARY_ID, &book_id).unwrap();
    assert_eq!(
        placed
            .iter()
            .map(|placement| placement.shelf_name.as_str())
            .collect::<Vec<_>>(),
        ["Favourites", "Dune shelf", "To read next"]
    );
    assert!(placed[0].source.is_none());
    assert!(placed[1].source.is_none());
    let source = placed[2].source.as_ref().expect("source placement");
    assert_eq!(source.source.0, "hardcover");
    assert_eq!(source.feed_name, "Want to Read");
    assert_eq!(
        source.entry_web_url.as_deref(),
        Some("https://hardcover.app/books/1")
    );
    assert_eq!(source.entry_title, "Dune");
    assert!(shelves
        .book_shelves(&alice, LIBRARY_ID, &other_id)
        .unwrap()
        .is_empty());

    // An excluded book is never on the shelf, even when a source matched it.
    shelves
        .update_shelf(
            &alice,
            &source_shelf.id,
            citadel_core::contracts::ShelfUpdate {
                name: "To read next".into(),
                exclude_book_ids: vec![book_id.clone()],
                ..Default::default()
            },
        )
        .unwrap();
    let placed = shelves.book_shelves(&alice, LIBRARY_ID, &book_id).unwrap();
    assert_eq!(
        placed
            .iter()
            .map(|placement| placement.shelf_name.as_str())
            .collect::<Vec<_>>(),
        ["Favourites", "Dune shelf"]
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

#[test]
fn copying_sources_keeps_order_reuses_snapshots_and_stays_with_the_reader() {
    let (_directory, store, _vault, alice, bob) = fixture();
    let shelves = ShelfService::new(&store);
    let original = shelves
        .create_shelf(&alice, LIBRARY_ID, new_shelf("Original"))
        .unwrap();
    let copy = shelves
        .create_shelf(&alice, LIBRARY_ID, new_shelf("Original copy"))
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
        .save_snapshot_success(&alice, "hardcover", "status:2", 100, &entries, None)
        .unwrap();
    for feed in ["status:2", "status:1", "list:7"] {
        store
            .add_shelf_source(&alice, &original.id, shelf_source("hardcover", feed))
            .unwrap();
    }
    store
        .add_shelf_source(&alice, &copy.id, shelf_source("hardcover", "status:1"))
        .unwrap();

    let copied = store
        .copy_shelf_sources(&alice, &original.id, &copy.id)
        .unwrap();
    let feeds: Vec<&str> = copied.iter().map(|row| row.feed_id.as_str()).collect();
    assert_eq!(feeds, ["status:1", "status:2", "list:7"]);
    assert!(copied.iter().all(|row| row.shelf_id == copy.id));
    let positions: Vec<i32> = copied.iter().map(|row| row.position).collect();
    assert_eq!(positions, [0, 1, 2]);
    assert_eq!(
        store
            .snapshot(&alice, "hardcover", "status:2")
            .unwrap()
            .unwrap()
            .id,
        snapshot.id
    );

    // The original keeps its own links; removing them leaves the copy's.
    assert_eq!(
        store
            .list_shelf_sources(&alice, &original.id)
            .unwrap()
            .len(),
        3
    );
    shelves.delete_shelf(&alice, &original.id).unwrap();
    assert_eq!(store.list_shelf_sources(&alice, &copy.id).unwrap().len(), 3);
    assert!(store
        .snapshot(&alice, "hardcover", "status:2")
        .unwrap()
        .is_some());

    // Another reader's shelf is neither a source nor a target.
    assert!(store
        .copy_shelf_sources(&bob, &copy.id, &bob_shelf.id)
        .is_err());
    assert!(store
        .copy_shelf_sources(&alice, &copy.id, &bob_shelf.id)
        .is_err());
    assert!(store
        .list_shelf_sources(&bob, &bob_shelf.id)
        .unwrap()
        .is_empty());
}
