use citadel_core::{
    contracts::{
        BookListField, FilterCondition, FilterExpression, FilterGroup, FilterItem, FilterMatch,
        FilterValueId, LegacyShelf, ListOperator, NewShelf, ShelfSortOrder, ShelfUpdate,
    },
    error::LibraryErrorCode,
    shelves::ShelfService,
    store::CitadelStore,
};

const LIBRARY_ID: &str = "library-one";
const OTHER_LIBRARY_ID: &str = "library-two";

struct Fixture {
    _directory: tempfile::TempDir,
    store: CitadelStore,
    alice: String,
    bob: String,
}

fn fixture() -> Fixture {
    let directory = tempfile::tempdir().unwrap();
    let one = directory.path().join("one");
    let two = directory.path().join("two");
    std::fs::create_dir(&one).unwrap();
    std::fs::create_dir(&two).unwrap();
    let store = CitadelStore::open(&directory.path().join("citadel.db")).unwrap();
    store.register_library(LIBRARY_ID, &one, None).unwrap();
    store
        .register_library(OTHER_LIBRARY_ID, &two, None)
        .unwrap();
    let alice = store.create_user("alice", "alice-password").unwrap();
    let bob = store.create_user("bob", "bob-password").unwrap();
    Fixture {
        _directory: directory,
        store,
        alice: alice.id,
        bob: bob.id,
    }
}

fn new_shelf(name: &str) -> NewShelf {
    NewShelf {
        name: name.into(),
        ..NewShelf::default()
    }
}

fn rules(items: Vec<FilterItem>) -> FilterExpression {
    FilterExpression {
        match_: FilterMatch::All,
        items,
    }
}

fn tag_condition(value: FilterValueId) -> FilterItem {
    FilterItem::Condition(FilterCondition::List {
        list: BookListField::Tags,
        operator: ListOperator::AnyOf,
        values: vec![value],
        none: false,
    })
}

#[test]
fn shelves_are_scoped_to_their_user_and_library() {
    let fixture = fixture();
    let service = ShelfService::new(&fixture.store);
    let alice_shelf = service
        .create_shelf(&fixture.alice, LIBRARY_ID, new_shelf("Reading"))
        .unwrap();
    let bob_shelf = service
        .create_shelf(&fixture.bob, LIBRARY_ID, new_shelf("Reading"))
        .unwrap();
    let other_library = service
        .create_shelf(&fixture.alice, OTHER_LIBRARY_ID, new_shelf("Reading"))
        .unwrap();

    assert_ne!(alice_shelf.id, other_library.id);
    assert_eq!(other_library.library_id, OTHER_LIBRARY_ID);
    assert_eq!(
        service
            .list_shelves(&fixture.alice, LIBRARY_ID)
            .unwrap()
            .iter()
            .map(|shelf| shelf.id.clone())
            .collect::<Vec<_>>(),
        vec![alice_shelf.id.clone()]
    );
    assert_eq!(
        service
            .list_shelves(&fixture.bob, LIBRARY_ID)
            .unwrap()
            .iter()
            .map(|shelf| shelf.id.clone())
            .collect::<Vec<_>>(),
        vec![bob_shelf.id.clone()]
    );

    assert_eq!(
        service
            .get_shelf(&fixture.bob, &alice_shelf.id)
            .unwrap_err()
            .code,
        LibraryErrorCode::NotFound
    );
    let update = ShelfUpdate {
        name: "Hijacked".into(),
        ..ShelfUpdate::default()
    };
    assert_eq!(
        service
            .update_shelf(&fixture.bob, &alice_shelf.id, update)
            .unwrap_err()
            .code,
        LibraryErrorCode::NotFound
    );
    assert_eq!(
        service
            .rename_shelf(&fixture.bob, &alice_shelf.id, "Hijacked")
            .unwrap_err()
            .code,
        LibraryErrorCode::NotFound
    );
    assert_eq!(
        service
            .delete_shelf(&fixture.bob, &alice_shelf.id)
            .unwrap_err()
            .code,
        LibraryErrorCode::NotFound
    );
    assert_eq!(
        service.list_shelves(&fixture.alice, LIBRARY_ID).unwrap()[0].name,
        "Reading"
    );
    assert_eq!(
        service
            .list_shelves(&fixture.alice, OTHER_LIBRARY_ID)
            .unwrap()
            .len(),
        1
    );
}

#[test]
fn validation_errors_are_invalid_or_conflict() {
    let fixture = fixture();
    let service = ShelfService::new(&fixture.store);
    let created = service
        .create_shelf(&fixture.alice, LIBRARY_ID, new_shelf("Reading"))
        .unwrap();

    assert_eq!(
        service
            .create_shelf(&fixture.alice, LIBRARY_ID, new_shelf("reading"))
            .unwrap_err()
            .code,
        LibraryErrorCode::Conflict
    );
    assert_eq!(
        service
            .create_shelf(&fixture.alice, LIBRARY_ID, new_shelf("  "))
            .unwrap_err()
            .code,
        LibraryErrorCode::InvalidArgument
    );

    let nested = NewShelf {
        name: "Nested".into(),
        rules: rules(vec![FilterItem::Group(FilterGroup {
            match_: FilterMatch::Any,
            items: vec![FilterItem::Group(FilterGroup {
                match_: FilterMatch::All,
                items: vec![tag_condition(FilterValueId::Number(1))],
            })],
        })]),
        ..NewShelf::default()
    };
    assert_eq!(
        service
            .create_shelf(&fixture.alice, LIBRARY_ID, nested)
            .unwrap_err()
            .code,
        LibraryErrorCode::InvalidArgument
    );

    let bad_value = NewShelf {
        name: "Bad value".into(),
        rules: rules(vec![tag_condition(FilterValueId::Text(
            "not-a-number".into(),
        ))]),
        ..NewShelf::default()
    };
    assert_eq!(
        service
            .create_shelf(&fixture.alice, LIBRARY_ID, bad_value)
            .unwrap_err()
            .code,
        LibraryErrorCode::InvalidArgument
    );

    let overlap = NewShelf {
        name: "Overlap".into(),
        include_book_ids: vec!["1".into()],
        exclude_book_ids: vec!["1".into()],
        ..NewShelf::default()
    };
    assert_eq!(
        service
            .create_shelf(&fixture.alice, LIBRARY_ID, overlap)
            .unwrap_err()
            .code,
        LibraryErrorCode::InvalidArgument
    );

    let renamed = service
        .rename_shelf(&fixture.alice, &created.id, "Finished")
        .unwrap();
    assert_eq!(renamed.name, "Finished");
    service
        .create_shelf(&fixture.alice, LIBRARY_ID, new_shelf("Reading"))
        .unwrap();
    assert_eq!(
        service
            .rename_shelf(&fixture.alice, &created.id, "reading")
            .unwrap_err()
            .code,
        LibraryErrorCode::Conflict
    );
}

#[test]
fn update_replaces_rules_scalars_and_members() {
    let fixture = fixture();
    let service = ShelfService::new(&fixture.store);
    let created = service
        .create_shelf(
            &fixture.alice,
            LIBRARY_ID,
            NewShelf {
                name: "Reading".into(),
                include_book_ids: vec!["1".into()],
                ..NewShelf::default()
            },
        )
        .unwrap();
    let update = ShelfUpdate {
        name: "To read".into(),
        rules: rules(vec![tag_condition(FilterValueId::Number(7))]),
        query: "dune".into(),
        sort_order: ShelfSortOrder::NameAz,
        hide_read: true,
        include_book_ids: vec!["2".into()],
        exclude_book_ids: vec!["3".into()],
    };
    let updated = service
        .update_shelf(&fixture.alice, &created.id, update)
        .unwrap();
    assert_eq!(updated.id, created.id);
    assert_eq!(updated.name, "To read");
    assert_eq!(updated.query, "dune");
    assert_eq!(updated.sort_order, ShelfSortOrder::NameAz);
    assert!(updated.hide_read);
    assert_eq!(updated.include_book_ids, ["2"]);
    assert_eq!(updated.exclude_book_ids, ["3"]);
    assert_eq!(updated.rules.items.len(), 1);
    assert_eq!(
        service.get_shelf(&fixture.alice, &created.id).unwrap(),
        updated
    );
}

#[test]
fn reorder_keeps_dense_positions() {
    let fixture = fixture();
    let service = ShelfService::new(&fixture.store);
    let first = service
        .create_shelf(&fixture.alice, LIBRARY_ID, new_shelf("First"))
        .unwrap();
    let second = service
        .create_shelf(&fixture.alice, LIBRARY_ID, new_shelf("Second"))
        .unwrap();
    let third = service
        .create_shelf(&fixture.alice, LIBRARY_ID, new_shelf("Third"))
        .unwrap();
    service
        .reorder_shelves(
            &fixture.alice,
            LIBRARY_ID,
            &[third.id.clone(), first.id.clone(), second.id.clone()],
        )
        .unwrap();
    let listed = service.list_shelves(&fixture.alice, LIBRARY_ID).unwrap();
    assert_eq!(
        listed
            .iter()
            .map(|shelf| (shelf.name.as_str(), shelf.position))
            .collect::<Vec<_>>(),
        [("Third", 0), ("First", 1), ("Second", 2)]
    );
    assert_eq!(
        service
            .reorder_shelves(&fixture.alice, LIBRARY_ID, &[first.id.clone()])
            .unwrap_err()
            .code,
        LibraryErrorCode::InvalidArgument
    );
}

#[test]
fn default_shelf_is_settled_once_per_reader_and_library() {
    let fixture = fixture();
    let service = ShelfService::new(&fixture.store);
    let created = service
        .ensure_default_shelf(&fixture.alice, LIBRARY_ID, new_shelf("Unread"))
        .unwrap()
        .expect("created");
    assert_eq!(created.name, "Unread");
    assert!(service
        .ensure_default_shelf(&fixture.alice, LIBRARY_ID, new_shelf("Unread"))
        .unwrap()
        .is_none());
    service.delete_shelf(&fixture.alice, &created.id).unwrap();
    assert!(service
        .ensure_default_shelf(&fixture.alice, LIBRARY_ID, new_shelf("Unread"))
        .unwrap()
        .is_none());
    // Another reader and another library have their own default.
    assert!(service
        .ensure_default_shelf(&fixture.bob, LIBRARY_ID, new_shelf("Unread"))
        .unwrap()
        .is_some());
    assert!(service
        .ensure_default_shelf(&fixture.alice, OTHER_LIBRARY_ID, new_shelf("Unread"))
        .unwrap()
        .is_some());
}

#[test]
fn legacy_import_reports_skipped_and_copies_global_shelves() {
    let fixture = fixture();
    let service = ShelfService::new(&fixture.store);
    let report = service
        .import_legacy_shelves(
            &fixture.alice,
            vec![
                LegacyShelf {
                    id: "legacy-one".into(),
                    name: "One".into(),
                    library_id: Some(LIBRARY_ID.into()),
                    ..LegacyShelf::default()
                },
                LegacyShelf {
                    id: "legacy-missing".into(),
                    name: "Missing".into(),
                    library_id: Some("gone".into()),
                    ..LegacyShelf::default()
                },
                LegacyShelf {
                    id: "legacy-global".into(),
                    name: "Global".into(),
                    library_id: None,
                    ..LegacyShelf::default()
                },
            ],
        )
        .unwrap();
    assert_eq!(report.skipped.len(), 1);
    assert_eq!(report.skipped[0].id, "legacy-missing");
    assert_eq!(report.skipped[0].library_id.as_deref(), Some("gone"));
    assert_eq!(report.imported.len(), 3);
    assert!(report
        .imported
        .iter()
        .any(|shelf| shelf.id == "legacy-global" && shelf.library_id == LIBRARY_ID));
    assert!(report
        .imported
        .iter()
        .any(|shelf| shelf.library_id == OTHER_LIBRARY_ID && shelf.id != "legacy-global"));

    let again = service
        .import_legacy_shelves(
            &fixture.alice,
            vec![LegacyShelf {
                id: "legacy-global".into(),
                name: "Global".into(),
                library_id: None,
                ..LegacyShelf::default()
            }],
        )
        .unwrap();
    assert_eq!(again.imported.len(), 2);
    assert_eq!(
        service
            .list_shelves(&fixture.alice, LIBRARY_ID)
            .unwrap()
            .len(),
        2
    );
    assert_eq!(
        service
            .list_shelves(&fixture.alice, OTHER_LIBRARY_ID)
            .unwrap()
            .len(),
        1
    );
}
