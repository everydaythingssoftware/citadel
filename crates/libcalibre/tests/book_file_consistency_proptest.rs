//! Random sequences of adds, added formats, covers and deletes, some failing
//! part-way, keep the database and the files on disk in agreement after
//! every step, and a failed step changes nothing.

#[allow(dead_code, unused_imports)]
mod common;

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use common::DatabaseSnapshot;
use libcalibre::{BookAdd, BookId, BookUpdate, Library};
use proptest::prelude::*;

const FORMATS: [&str; 4] = ["epub", "pdf", "txt", "mobi"];

#[derive(Clone, Debug)]
enum Op {
    Add {
        files: Vec<(usize, Vec<u8>)>,
        missing_source: bool,
        fail_at: Option<usize>,
    },
    AddFormats {
        book: usize,
        files: Vec<(usize, Vec<u8>)>,
        retitle: bool,
        missing_source: bool,
        fail_at: Option<usize>,
    },
    Cover {
        book: usize,
        bytes: Vec<u8>,
        fail_at: Option<usize>,
    },
    Delete {
        book: usize,
    },
}

fn files() -> impl Strategy<Value = Vec<(usize, Vec<u8>)>> {
    proptest::sample::subsequence((0..FORMATS.len()).collect::<Vec<_>>(), 0..=3).prop_flat_map(
        |formats| {
            let n = formats.len();
            (
                Just(formats),
                proptest::collection::vec(proptest::collection::vec(any::<u8>(), 0..64), n),
            )
                .prop_map(|(formats, contents)| formats.into_iter().zip(contents).collect())
        },
    )
}

fn fail_at() -> impl Strategy<Value = Option<usize>> {
    prop_oneof![3 => Just(None), 2 => (0usize..10).prop_map(Some)]
}

fn op() -> impl Strategy<Value = Op> {
    prop_oneof![
        3 => (files(), proptest::bool::weighted(0.15), fail_at()).prop_map(
            |(files, missing_source, fail_at)| Op::Add { files, missing_source, fail_at }
        ),
        4 => (any::<usize>(), files(), any::<bool>(), proptest::bool::weighted(0.15), fail_at())
            .prop_map(|(book, files, retitle, missing_source, fail_at)| Op::AddFormats {
                book, files, retitle, missing_source, fail_at
            }),
        2 => (any::<usize>(), proptest::collection::vec(any::<u8>(), 1..32), fail_at())
            .prop_map(|(book, bytes, fail_at)| Op::Cover { book, bytes, fail_at }),
        1 => any::<usize>().prop_map(|book| Op::Delete { book }),
    ]
}

/// What each book should hold: format → bytes, and its cover.
#[derive(Default, Clone)]
struct Expected {
    files: BTreeMap<String, Vec<u8>>,
    cover: Option<Vec<u8>>,
}

fn tree(root: &Path) -> BTreeMap<PathBuf, Option<Vec<u8>>> {
    fn walk(root: &Path, dir: &Path, out: &mut BTreeMap<PathBuf, Option<Vec<u8>>>) {
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            let relative = path.strip_prefix(root).unwrap().to_path_buf();
            if relative.to_string_lossy().starts_with("metadata.db") {
                continue;
            }
            if path.is_dir() {
                out.insert(relative, None);
                walk(root, &path, out);
            } else {
                out.insert(relative, Some(std::fs::read(&path).unwrap()));
            }
        }
    }
    let mut out = BTreeMap::new();
    walk(root, root, &mut out);
    out
}

fn state(lib: &Library) -> (DatabaseSnapshot, BTreeMap<PathBuf, Option<Vec<u8>>>) {
    (
        DatabaseSnapshot::capture(lib.database_path()).unwrap(),
        tree(lib.library_path()),
    )
}

fn check_agreement(lib: &mut Library, expected: &BTreeMap<i32, Expected>) {
    let root = lib.library_path().to_path_buf();
    let books = lib.books().unwrap();
    assert_eq!(
        books.iter().map(|b| b.id.as_i32()).collect::<BTreeSet<_>>(),
        expected.keys().copied().collect::<BTreeSet<_>>()
    );
    let mut owned = BTreeSet::new();
    for book in &books {
        let want = &expected[&book.id.as_i32()];
        let folder = PathBuf::from(&book.book_dir_path);
        assert!(!book.book_dir_path.is_empty());
        let formats: BTreeSet<_> = book.files.iter().map(|f| f.format.clone()).collect();
        assert_eq!(formats, want.files.keys().cloned().collect());
        for file in &book.files {
            let name = folder.join(format!("{}.{}", file.name, file.format.to_lowercase()));
            let bytes = std::fs::read(root.join(&name))
                .unwrap_or_else(|e| panic!("{}: {e}", name.display()));
            assert_eq!(bytes.len() as i32, file.uncompressed_size);
            assert_eq!(&bytes, &want.files[&file.format]);
            owned.insert(name);
        }
        assert_eq!(book.has_cover, want.cover.is_some());
        if let Some(cover) = &want.cover {
            let name = folder.join("cover.jpg");
            assert_eq!(&std::fs::read(root.join(&name)).unwrap(), cover);
            owned.insert(name);
        }
    }
    for (path, contents) in tree(&root) {
        let file_name = path.file_name().unwrap().to_str().unwrap();
        assert!(
            !libcalibre::__internals::is_temporary_file(file_name),
            "left behind {}",
            path.display()
        );
        if contents.is_some() {
            assert!(owned.contains(&path), "orphan file {}", path.display());
        }
    }
}

fn pick(expected: &BTreeMap<i32, Expected>, index: usize) -> BookId {
    let ids: Vec<_> = expected.keys().copied().collect();
    BookId::from(ids.get(index % ids.len().max(1)).copied().unwrap_or(9999))
}

fn write_sources(
    dir: &Path,
    step: usize,
    files: &[(usize, Vec<u8>)],
    missing_source: bool,
) -> Vec<PathBuf> {
    let mut paths: Vec<PathBuf> = files
        .iter()
        .map(|(format, bytes)| {
            let path = dir.join(format!("{step}-src.{}", FORMATS[*format]));
            std::fs::write(&path, bytes).unwrap();
            path
        })
        .collect();
    if missing_source {
        if let Some(last) = paths.last_mut() {
            std::fs::remove_file(&*last).unwrap();
        }
    }
    paths
}

fn run(ops: Vec<Op>) {
    let (_temp, mut lib) = common::setup_with_library();
    let sources = tempfile::tempdir().unwrap();
    let mut expected: BTreeMap<i32, Expected> = BTreeMap::new();

    for (step, op) in ops.into_iter().enumerate() {
        let before = state(&lib);
        let fail = match &op {
            Op::Add { fail_at, .. }
            | Op::AddFormats { fail_at, .. }
            | Op::Cover { fail_at, .. } => *fail_at,
            Op::Delete { .. } => None,
        };
        let new_bytes = |files: &[(usize, Vec<u8>)]| -> BTreeMap<String, Vec<u8>> {
            files
                .iter()
                .map(|(f, b)| (FORMATS[*f].to_uppercase(), b.clone()))
                .collect()
        };
        libcalibre::__internals::fail_file_step(fail);
        let succeeded = match &op {
            Op::Add {
                files,
                missing_source,
                ..
            } => {
                let paths = write_sources(sources.path(), step, files, *missing_source);
                let result = lib.add_book(BookAdd {
                    title: format!("Book {step}"),
                    author_names: vec!["Author".to_string()],
                    file_paths: paths,
                    ..common::standard_test_book()
                });
                result
                    .map(|book| {
                        expected.insert(
                            book.id.as_i32(),
                            Expected {
                                files: new_bytes(files),
                                cover: None,
                            },
                        );
                    })
                    .is_ok()
            }
            Op::AddFormats {
                book,
                files,
                retitle,
                missing_source,
                ..
            } => {
                let id = pick(&expected, *book);
                if *retitle && expected.contains_key(&id.as_i32()) {
                    libcalibre::__internals::fail_file_step(None);
                    lib.update_book(
                        id,
                        BookUpdate {
                            title: Some(format!("Retitled {step}")),
                            ..Default::default()
                        },
                    )
                    .unwrap();
                    libcalibre::__internals::fail_file_step(fail);
                }
                let before_retitled = state(&lib);
                let paths = write_sources(sources.path(), step, files, *missing_source);
                let ok = lib.add_book_files(id, paths).is_ok();
                if ok {
                    expected
                        .get_mut(&id.as_i32())
                        .unwrap()
                        .files
                        .extend(new_bytes(files));
                } else {
                    libcalibre::__internals::fail_file_step(None);
                    assert!(
                        state(&lib) == before_retitled,
                        "failed add_book_files changed the library"
                    );
                }
                ok || *retitle
            }
            Op::Cover { book, bytes, .. } => {
                let id = pick(&expected, *book);
                let ok = lib.set_book_cover(id, bytes.clone()).is_ok();
                if ok {
                    expected.get_mut(&id.as_i32()).unwrap().cover = Some(bytes.clone());
                }
                ok
            }
            Op::Delete { book } => {
                let id = pick(&expected, *book);
                match lib.delete_books(&[id]) {
                    Ok(dirs) => {
                        for dir in dirs {
                            let _ = std::fs::remove_dir_all(dir);
                        }
                        expected.remove(&id.as_i32());
                        true
                    }
                    Err(_) => false,
                }
            }
        };
        libcalibre::__internals::fail_file_step(None);

        if !succeeded {
            assert!(state(&lib) == before, "failed {op:?} changed the library");
        }
        check_agreement(&mut lib, &expected);
    }
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 48, ..ProptestConfig::default() })]

    #[test]
    fn database_and_disk_agree_after_every_step(ops in proptest::collection::vec(op(), 1..10)) {
        run(ops);
    }
}
