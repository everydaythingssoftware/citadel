mod common;

use common::{setup_with_library, standard_test_book, DatabaseSnapshot};
use diesel::sql_types::{Integer, Text};
use diesel::{sql_query, RunQueryDsl};
use insta::assert_yaml_snapshot;
use libcalibre::{CalibreError, Library};

/// Test that adding a single book creates the expected database state.
/// This test captures the ENTIRE database, so it will catch any unexpected
/// tables or columns that Calibre might create.
#[test]
fn test_add_single_book_full_database() {
    let (_temp, mut lib) = setup_with_library();

    let result = lib.add_book(standard_test_book());
    assert!(result.is_ok(), "Failed to add book: {:?}", result.err());

    // Capture the entire database state
    let db_path = lib.database_path().to_str().unwrap().to_string();
    let snapshot = DatabaseSnapshot::capture(&std::path::PathBuf::from(db_path))
        .expect("Failed to capture database snapshot")
        .normalize();

    assert_yaml_snapshot!(snapshot);
}

/// Test that the empty library fixture has the expected initial state
#[test]
fn test_empty_library_state() {
    let (_temp, lib) = setup_with_library();

    let db_path = lib.database_path().to_str().unwrap().to_string();
    let snapshot = DatabaseSnapshot::capture(&std::path::PathBuf::from(db_path))
        .expect("Failed to capture database snapshot")
        .normalize();

    assert_yaml_snapshot!(snapshot);
}

#[test]
fn added_book_has_a_calibre_relative_path() {
    let (_temp, mut lib) = setup_with_library();
    let book = lib.add_book(standard_test_book()).expect("add book");

    assert!(
        !book.book_dir_path.contains('\\'),
        "stored path has a backslash: {}",
        book.book_dir_path
    );
    assert_eq!(
        book.book_dir_path,
        format!("John Doe/The Test Book ({})", book.id.as_i32())
    );
}

#[test]
fn legacy_windows_book_paths_block_read_only_until_writable_open_repairs_them() {
    let (temp, mut lib) = setup_with_library();
    let book = lib.add_book(standard_test_book()).expect("add book");
    lib.set_book_cover(book.id, b"cover".to_vec()).unwrap();
    let slash_path = book.book_dir_path.clone();
    let backslash_path = slash_path.replace('/', "\\");
    let uuid = lib.library_uuid().unwrap();
    drop(lib);

    let database = temp.path().join("metadata.db");
    let db = rusqlite::Connection::open(&database).unwrap();
    db.execute("DELETE FROM metadata_dirtied", []).unwrap();
    let last_modified: String = db
        .query_row(
            "SELECT last_modified FROM books WHERE id = ?1",
            [book.id.as_i32()],
            |row| row.get(0),
        )
        .unwrap();
    drop(db);
    let mut conn = libcalibre::__internals::establish_connection(&database).unwrap();
    sql_query("UPDATE books SET path = ? WHERE id = ?")
        .bind::<Text, _>(&backslash_path)
        .bind::<Integer, _>(book.id.as_i32())
        .execute(&mut conn)
        .unwrap();
    drop(conn);

    let error = Library::open_read_only(temp.path())
        .err()
        .expect("read-only open refuses legacy paths");
    assert!(
        matches!(error, CalibreError::BookPathsNeedMigration(_)),
        "{error:?}"
    );
    assert_eq!(libcalibre::peek_library_uuid(temp.path()).unwrap(), uuid);
    assert_eq!(
        libcalibre::library_stats(temp.path()).unwrap().book_count,
        1
    );

    let db = rusqlite::Connection::open(&database).unwrap();
    let stored: String = db
        .query_row(
            "SELECT path FROM books WHERE id = ?1",
            [book.id.as_i32()],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(
        stored, backslash_path,
        "read-only attempts must not change the database"
    );
    drop(db);

    let mut repaired = Library::open(temp.path()).expect("writable open migrates legacy paths");
    assert_eq!(
        repaired.get_book(book.id).unwrap().book_dir_path,
        slash_path
    );
    let cover = repaired.resolve_book_cover(book.id).unwrap();
    assert_eq!(cover.download_name(), "cover.jpg");
    assert_eq!(std::fs::read(cover.canonical_path()).unwrap(), b"cover");
    drop(repaired);

    let db = rusqlite::Connection::open(&database).unwrap();
    let stored: String = db
        .query_row(
            "SELECT path FROM books WHERE id = ?1",
            [book.id.as_i32()],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(stored, slash_path);
    let last_modified_after: String = db
        .query_row(
            "SELECT last_modified FROM books WHERE id = ?1",
            [book.id.as_i32()],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(last_modified_after, last_modified);
    let dirtied: i64 = db
        .query_row("SELECT count(*) FROM metadata_dirtied", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(dirtied, 0);
    drop(db);

    let mut read_only =
        Library::open_read_only(temp.path()).expect("repair unblocks read-only open");
    assert_eq!(
        read_only.get_book(book.id).unwrap().book_dir_path,
        slash_path
    );
}
