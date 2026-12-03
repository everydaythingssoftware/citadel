//! Adding formats and covers to a book never loses a file, never touches
//! anything outside the library, and either fully happens or leaves the
//! library as it was.

#[allow(dead_code, unused_imports)]
mod common;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use common::DatabaseSnapshot;
use diesel::sql_types::{Integer, Text};
use diesel::{sql_query, RunQueryDsl};
use libcalibre::{Book, BookAdd, BookId, BookUpdate, CalibreError, Library};

fn book(title: &str, author: &str, file_paths: Vec<PathBuf>) -> BookAdd {
    BookAdd {
        title: title.to_string(),
        author_names: vec![author.to_string()],
        file_paths,
        ..common::standard_test_book()
    }
}

fn write(dir: &Path, name: &str, contents: &[u8]) -> PathBuf {
    let path = dir.join(name);
    std::fs::write(&path, contents).unwrap();
    path
}

fn sql(lib: &Library, statement: &str, text: &str, id: BookId) {
    let mut conn = libcalibre::__internals::establish_connection(lib.database_path()).unwrap();
    sql_query(statement)
        .bind::<Text, _>(text)
        .bind::<Integer, _>(id.as_i32())
        .execute(&mut conn)
        .unwrap();
}

fn set_path(lib: &Library, id: BookId, path: &str) {
    sql(lib, "UPDATE books SET path = ? WHERE id = ?", path, id);
}

fn set_file_name(lib: &Library, id: BookId, name: &str) {
    sql(lib, "UPDATE data SET name = ? WHERE book = ?", name, id);
}

fn file_path(root: &Path, book: &Book, format: &str) -> PathBuf {
    let file = book.files.iter().find(|f| f.format == format).unwrap();
    root.join(&book.book_dir_path)
        .join(format!("{}.{}", file.name, format.to_lowercase()))
}

/// Every entry under `root` (recursively, without following symlinks) with
/// the bytes of each file, leaving out the database and its sidecars.
fn tree(root: &Path) -> BTreeMap<PathBuf, Option<Vec<u8>>> {
    fn walk(root: &Path, dir: &Path, out: &mut BTreeMap<PathBuf, Option<Vec<u8>>>) {
        let Ok(entries) = std::fs::read_dir(dir) else {
            return;
        };
        for entry in entries {
            let path = entry.unwrap().path();
            let relative = path.strip_prefix(root).unwrap().to_path_buf();
            if relative.to_string_lossy().starts_with("metadata.db") {
                continue;
            }
            let kind = std::fs::symlink_metadata(&path).unwrap().file_type();
            if kind.is_dir() {
                out.insert(relative, None);
                walk(root, &path, out);
            } else if kind.is_symlink() {
                let target = std::fs::read_link(&path).unwrap();
                out.insert(relative, Some(target.to_string_lossy().as_bytes().to_vec()));
            } else {
                out.insert(relative, Some(std::fs::read(&path).unwrap()));
            }
        }
    }
    let mut out = BTreeMap::new();
    walk(root, root, &mut out);
    out
}

/// The library's database and files, to compare before and after a write.
#[derive(Debug, PartialEq)]
struct State {
    db: DatabaseSnapshot,
    files: BTreeMap<PathBuf, Option<Vec<u8>>>,
}

fn state(lib: &Library) -> State {
    State {
        db: DatabaseSnapshot::capture(lib.database_path()).unwrap(),
        files: tree(lib.library_path()),
    }
}

/// A folder outside the library holding a sentinel file and `victim.epub`.
fn outside() -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    write(dir.path(), "sentinel", b"keep me");
    write(dir.path(), "victim.epub", b"keep me too");
    std::fs::create_dir(dir.path().join("Book (1)")).unwrap();
    dir
}

// --- The same file as source and destination ------------------------------

#[test]
fn adding_a_books_own_file_keeps_its_bytes() {
    let (temp, mut lib) = common::setup_with_library();
    let sources = tempfile::tempdir().unwrap();
    let epub = write(sources.path(), "a.epub", b"original bytes");
    let added = lib.add_book(book("Walden", "Thoreau", vec![epub])).unwrap();
    let own = file_path(temp.path(), &added, "EPUB");

    let updated = lib.add_book_files(added.id, vec![own.clone()]).unwrap();

    assert_eq!(std::fs::read(&own).unwrap(), b"original bytes");
    assert_eq!(updated.files.len(), 1);
    assert_eq!(updated.files[0].uncompressed_size, 14);
}

#[cfg(unix)]
#[test]
fn adding_a_hard_link_to_a_books_own_file_keeps_its_bytes() {
    let (temp, mut lib) = common::setup_with_library();
    let sources = tempfile::tempdir_in(temp.path()).unwrap();
    let epub = write(sources.path(), "a.epub", b"original bytes");
    let added = lib.add_book(book("Walden", "Thoreau", vec![epub])).unwrap();
    let own = file_path(temp.path(), &added, "EPUB");
    let link = sources.path().join("link.epub");
    std::fs::hard_link(&own, &link).unwrap();

    lib.add_book_files(added.id, vec![link]).unwrap();

    assert_eq!(std::fs::read(&own).unwrap(), b"original bytes");
}

// --- A failing copy -------------------------------------------------------

#[cfg(target_os = "linux")]
#[test]
fn a_source_that_fails_mid_read_leaves_the_old_format_as_it_was() {
    let (temp, mut lib) = common::setup_with_library();
    let sources = tempfile::tempdir().unwrap();
    let epub = write(sources.path(), "a.epub", b"original bytes");
    let added = lib.add_book(book("Walden", "Thoreau", vec![epub])).unwrap();
    // Reading /proc/self/mem from offset 0 fails with EIO.
    let broken = sources.path().join("broken.epub");
    std::os::unix::fs::symlink("/proc/self/mem", &broken).unwrap();
    let before = state(&lib);

    assert!(lib.add_book_files(added.id, vec![broken]).is_err());

    assert_eq!(state(&lib), before);
    assert_eq!(
        std::fs::read(file_path(temp.path(), &added, "EPUB")).unwrap(),
        b"original bytes"
    );
}

// --- Crafted database values ----------------------------------------------

#[test]
fn a_crafted_file_name_deletes_nothing_outside_the_library() {
    // The library sits inside the victim's folder, so `../../../victim`
    // from `lib/Author/Book (1)` names `victim` there.
    for name in ["absolute", "../../../victim", "../victim"] {
        let victim_dir = outside();
        let library_root = victim_dir.path().join("lib");
        let mut lib = Library::create_library_at(library_root.to_str().unwrap()).unwrap();
        let name = match name {
            "absolute" => victim_dir.path().join("victim").display().to_string(),
            relative => relative.to_string(),
        };
        let sources = tempfile::tempdir().unwrap();
        let epub = write(sources.path(), "a.epub", b"old");
        let added = lib.add_book(book("Walden", "Author", vec![epub])).unwrap();
        set_file_name(&lib, added.id, &name);
        let before = state(&lib);
        let outside_before = tree(victim_dir.path());

        let replacement = write(sources.path(), "b.epub", b"new");
        assert!(
            lib.add_book_files(added.id, vec![replacement]).is_err(),
            "accepted {name:?}"
        );

        assert_eq!(state(&lib), before, "{name:?}");
        assert_eq!(tree(victim_dir.path()), outside_before, "{name:?}");
        assert_eq!(
            std::fs::read(victim_dir.path().join("victim.epub")).unwrap(),
            b"keep me too"
        );
    }
}

fn crafted_book_paths(library: &Path, outside: &Path, id: BookId) -> Vec<String> {
    let id = id.as_i32();
    #[allow(unused_mut)]
    let mut paths = vec![
        String::new(),
        ".".to_string(),
        "..".to_string(),
        format!("../Book ({id})"),
        format!("Author/../../Book ({id})"),
        format!("{}/Book ({id})", outside.display()),
        format!(".caltrash/b/Book ({id})"),
        format!("Author/Book ({id})/sub"),
        format!("Author/Book ({})", id + 1),
    ];
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(outside, library.join("Linked")).unwrap();
        paths.push(format!("Linked/Book ({id})"));
        paths.push("Linked".to_string());
    }
    let _ = library;
    paths
}

#[test]
fn a_crafted_book_folder_is_never_written_to() {
    let victim_dir = outside();
    let (temp, mut lib) = common::setup_with_library();
    let sources = tempfile::tempdir().unwrap();
    let added = lib.add_book(book("Walden", "Thoreau", vec![])).unwrap();
    for path in crafted_book_paths(temp.path(), victim_dir.path(), added.id) {
        set_path(&lib, added.id, &path);
        let before = state(&lib);
        let outside_before = tree(victim_dir.path());

        let epub = write(sources.path(), "a.epub", b"new");
        let added_file = lib.add_book_files(added.id, vec![epub]);
        let cover = lib.set_book_cover(added.id, b"jpeg".to_vec());

        assert!(added_file.is_err(), "add_book_files accepted {path:?}");
        assert!(cover.is_err(), "set_book_cover accepted {path:?}");
        assert_eq!(tree(victim_dir.path()), outside_before, "{path:?}");
        assert_eq!(state(&lib), before, "{path:?}");
    }
}

#[test]
fn a_failed_add_leaves_no_book_without_a_folder() {
    let (temp, mut lib) = common::setup_with_library();
    let before = state(&lib);

    // The author folder would be `metadata.db`, which is a file.
    let result = lib.add_book(book("Walden", "metadata.db", vec![]));

    assert!(result.is_err());
    assert_eq!(state(&lib), before);
    assert!(lib.books().unwrap().is_empty());
    assert!(temp.path().join("metadata.db").is_file());
}

// --- All or nothing --------------------------------------------------------

#[test]
fn two_files_of_one_format_make_no_book() {
    let (_temp, mut lib) = common::setup_with_library();
    let sources = tempfile::tempdir().unwrap();
    let a = write(sources.path(), "a.epub", b"a");
    let b = write(sources.path(), "b.EPUB", b"b");
    let before = state(&lib);

    for _ in 0..2 {
        let result = lib.add_book(book("Walden", "Thoreau", vec![a.clone(), b.clone()]));
        assert!(matches!(result, Err(CalibreError::DuplicateBookFormat(f)) if f == "EPUB"));
    }

    assert_eq!(state(&lib), before);
}

#[test]
fn a_failing_second_file_leaves_a_new_book_unmade() {
    let (_temp, mut lib) = common::setup_with_library();
    let sources = tempfile::tempdir().unwrap();
    let epub = write(sources.path(), "a.epub", b"a");
    let missing = sources.path().join("missing.pdf");
    let before = state(&lib);

    assert!(lib
        .add_book(book("Walden", "Thoreau", vec![epub, missing]))
        .is_err());

    assert_eq!(state(&lib), before);
}

/// A 251-byte file stem fits `stem.pdf` (255 bytes) but not `stem.epub`.
#[test]
fn a_name_too_long_for_the_second_format_keeps_the_first_format() {
    let (temp, mut lib) = common::setup_with_library();
    let sources = tempfile::tempdir().unwrap();
    let pdf = write(sources.path(), "old.pdf", b"old pdf");
    let added = lib.add_book(book("Walden", "A", vec![pdf])).unwrap();
    let long_title = "T".repeat(247);
    lib.update_book(
        added.id,
        BookUpdate {
            title: Some(long_title),
            ..Default::default()
        },
    )
    .unwrap();
    let old_pdf = file_path(temp.path(), &added, "PDF");
    let before = state(&lib);

    let new_pdf = write(sources.path(), "new.pdf", b"new pdf");
    let new_epub = write(sources.path(), "new.epub", b"new epub");
    assert!(lib
        .add_book_files(added.id, vec![new_pdf, new_epub])
        .is_err());

    assert_eq!(state(&lib), before);
    assert_eq!(std::fs::read(old_pdf).unwrap(), b"old pdf");
}

#[test]
fn an_injected_failure_at_any_step_leaves_the_library_as_it_was() {
    let mut step = 0;
    loop {
        let (temp, mut lib) = common::setup_with_library();
        let sources = tempfile::tempdir().unwrap();
        let pdf = write(sources.path(), "a.pdf", b"old pdf");
        let epub = write(sources.path(), "a.epub", b"old epub");
        let added = lib
            .add_book(book("Walden", "Thoreau", vec![pdf, epub]))
            .unwrap();
        // A new title gives the replacements new names, so the old files are
        // both overwritten-in-place candidates and deletion candidates.
        lib.update_book(
            added.id,
            BookUpdate {
                title: Some("Walden, or Life".to_string()),
                ..Default::default()
            },
        )
        .unwrap();
        let old_pdf = file_path(temp.path(), &added, "PDF");
        let before = state(&lib);

        let new_pdf = write(sources.path(), "b.pdf", b"new pdf");
        let new_txt = write(sources.path(), "b.txt", b"new txt");
        libcalibre::__internals::fail_file_step(Some(step));
        let result = lib.add_book_files(added.id, vec![new_txt, new_pdf]);
        libcalibre::__internals::fail_file_step(None);

        match result {
            Err(_) => {
                assert_eq!(state(&lib), before, "step {step}");
                assert_eq!(std::fs::read(&old_pdf).unwrap(), b"old pdf");
                step += 1;
            }
            Ok(book) => {
                assert!(step > 3, "no step failed");
                assert!(!old_pdf.exists());
                assert_eq!(
                    std::fs::read(file_path(temp.path(), &book, "PDF")).unwrap(),
                    b"new pdf"
                );
                break;
            }
        }
    }
}

#[test]
fn a_failed_cover_write_keeps_the_old_cover() {
    let mut step = 0;
    loop {
        let (temp, mut lib) = common::setup_with_library();
        let added = lib.add_book(book("Walden", "Thoreau", vec![])).unwrap();
        lib.set_book_cover(added.id, b"old cover".to_vec()).unwrap();
        let before = state(&lib);

        libcalibre::__internals::fail_file_step(Some(step));
        let result = lib.set_book_cover(added.id, b"new cover".to_vec());
        libcalibre::__internals::fail_file_step(None);

        let cover = temp.path().join(&added.book_dir_path).join("cover.jpg");
        match result {
            Err(_) => {
                assert_eq!(state(&lib), before, "step {step}");
                step += 1;
            }
            Ok(()) => {
                assert_eq!(std::fs::read(cover).unwrap(), b"new cover");
                break;
            }
        }
    }
}

// --- Case-insensitive filesystems -----------------------------------------

fn is_case_insensitive(dir: &Path) -> bool {
    let probe = dir.join("CaseProbe");
    std::fs::write(&probe, b"").unwrap();
    let insensitive = dir.join("caseprobe").exists();
    std::fs::remove_file(probe).unwrap();
    insensitive
}

#[test]
fn a_title_case_change_then_a_new_file_keeps_the_book_file() {
    let (temp, mut lib) = common::setup_with_library();
    if !is_case_insensitive(temp.path()) {
        eprintln!("skipped: the temporary folder is case-sensitive");
        return;
    }
    let sources = tempfile::tempdir().unwrap();
    let epub = write(sources.path(), "a.epub", b"old");
    let added = lib.add_book(book("walden", "Thoreau", vec![epub])).unwrap();
    lib.update_book(
        added.id,
        BookUpdate {
            title: Some("Walden".to_string()),
            ..Default::default()
        },
    )
    .unwrap();

    let replacement = write(sources.path(), "b.epub", b"new");
    let updated = lib.add_book_files(added.id, vec![replacement]).unwrap();

    assert_eq!(
        std::fs::read(file_path(temp.path(), &updated, "EPUB")).unwrap(),
        b"new"
    );
}

// --- Permissions ------------------------------------------------------------

#[cfg(unix)]
#[test]
fn added_files_get_the_librarys_permissions_not_the_sources() {
    use std::os::unix::fs::PermissionsExt;
    let mode = |path: &Path| std::fs::metadata(path).unwrap().permissions().mode() & 0o777;
    let (temp, mut lib) = common::setup_with_library();
    let sources = tempfile::tempdir().unwrap();
    let private = |name: &str| {
        let path = write(sources.path(), name, b"private staging file");
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).unwrap();
        path
    };
    let added = lib
        .add_book(book("Walden", "Thoreau", vec![private("a.epub")]))
        .unwrap();
    let updated = lib
        .add_book_files(added.id, vec![private("a.pdf")])
        .unwrap();
    lib.set_book_cover(added.id, b"jpeg".to_vec()).unwrap();
    let folder = temp.path().join(&added.book_dir_path);
    let expected = mode(&write(&folder, "probe", b""));
    std::fs::remove_file(folder.join("probe")).unwrap();
    assert_ne!(expected, 0o600, "umask makes every new file private");

    for path in [
        file_path(temp.path(), &updated, "EPUB"),
        file_path(temp.path(), &updated, "PDF"),
        folder.join("cover.jpg"),
    ] {
        assert_eq!(mode(&path), expected, "{}", path.display());
    }
}

// --- Delete validation ------------------------------------------------------

#[test]
fn delete_refuses_folders_that_are_not_the_books_own() {
    let (temp, mut lib) = common::setup_with_library();
    let first = lib.add_book(book("One", "Author", vec![])).unwrap();
    let second = lib.add_book(book("Two", "Author", vec![])).unwrap();
    let (one, two) = (first.id.as_i32(), second.id.as_i32());
    let author_folder = format!("Author ({one})");
    std::fs::create_dir_all(
        temp.path()
            .join(&author_folder)
            .join(format!("Other ({two})")),
    )
    .unwrap();
    for path in [
        format!("Author/Two ({two})"),
        format!("Author/Two ({two})/sub"),
        format!("Author/One ({one})/sub"),
        format!("A/B/One ({one})"),
        format!(".caltrash/b/One ({one})"),
        format!(".caltrash/One ({one})"),
        author_folder.clone(),
    ] {
        set_path(&lib, first.id, &path);
        assert!(lib.delete_books(&[first.id]).is_err(), "accepted {path:?}");
        assert!(lib.get_book(first.id).is_ok());
    }

    set_path(&lib, first.id, &format!("Author/One ({one})"));
    assert!(lib.delete_books(&[first.id]).is_ok());
}
