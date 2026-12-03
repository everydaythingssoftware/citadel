//! Writes into a book's folder that land all together or not at all.
//!
//! Every path is built from database values, so the folder and each file
//! name are validated before anything on disk is touched. New content is
//! written to a temporary file in the destination folder and synced before
//! it replaces anything; a replaced file is moved aside until the caller's
//! database transaction commits, so a failure at any step puts the folder
//! back as it was.

use std::ffi::OsStr;
use std::fs::{File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};

use crate::{types::BookId, CalibreError};

/// The folder of Calibre's recycle bin, at the library root.
const CALIBRE_TRASH: &str = ".caltrash";
/// The folder Calibre keeps a book's extra files in, inside its folder.
const CALIBRE_EXTRA_FILES: &str = "data";
const TEMP_PREFIX: &str = ".citadel-";

fn unsafe_folder(book_path: &str, why: &str) -> CalibreError {
    CalibreError::DatabaseIntegrity(format!("Unsafe book folder path {book_path:?}: {why}"))
}

/// The absolute folder of `book_id`, refused unless it is that book's own:
/// `Author/Title (id)` (or, for a book once added without an author, a root
/// folder `Title (id)` with no book folders inside it) made only of real
/// directories inside the library, outside Calibre's `.caltrash`. The folder
/// itself, or its author folder, may not exist yet.
pub(crate) fn validated_book_dir(
    library_root: &Path,
    book_id: BookId,
    book_path: &str,
) -> Result<PathBuf, CalibreError> {
    let relative = Path::new(book_path);
    let components: Vec<_> = relative.components().collect();
    let names: Vec<&OsStr> = components
        .iter()
        .map(|part| match part {
            Component::Normal(name) => Ok(*name),
            _ => Err(unsafe_folder(book_path, "not a plain relative path")),
        })
        .collect::<Result<_, _>>()?;
    let (first, last) = match names.as_slice() {
        [only] => (*only, *only),
        [author, book] => (*author, *book),
        _ => return Err(unsafe_folder(book_path, "not an author/book folder")),
    };
    if first.eq_ignore_ascii_case(CALIBRE_TRASH) {
        return Err(unsafe_folder(book_path, "inside Calibre's trash"));
    }
    let own_suffix = format!(" ({})", book_id.as_i32());
    if !last
        .to_str()
        .is_some_and(|name| name.ends_with(&own_suffix))
    {
        return Err(unsafe_folder(book_path, "not this book's folder"));
    }

    let root = library_root.canonicalize()?;
    let mut current = root.clone();
    for name in &names {
        current.push(name);
        match std::fs::symlink_metadata(&current) {
            Ok(metadata) => {
                if metadata.file_type().is_symlink() || !metadata.is_dir() {
                    return Err(CalibreError::DatabaseIntegrity(format!(
                        "Book folder must contain only real directories: {}",
                        current.display()
                    )));
                }
                let canonical = current.canonicalize()?;
                if canonical == root || !canonical.starts_with(&root) {
                    return Err(CalibreError::AssetOutsideLibrary);
                }
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => break,
            Err(error) => return Err(error.into()),
        }
    }
    let target = root.join(relative);
    if names.len() == 1 && holds_book_folders(&target)? {
        return Err(unsafe_folder(
            book_path,
            "holds other folders, like an author's",
        ));
    }
    Ok(target)
}

fn holds_book_folders(folder: &Path) -> Result<bool, CalibreError> {
    let entries = match std::fs::read_dir(folder) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(error) => return Err(error.into()),
    };
    for entry in entries {
        let entry = entry?;
        if entry.file_type()?.is_dir() && entry.file_name() != CALIBRE_EXTRA_FILES {
            return Ok(true);
        }
    }
    Ok(false)
}

/// `name` if it is one plain file name: no separators, not `.` or `..`, not
/// absolute, not empty.
pub(crate) fn validated_file_name(name: &str) -> Result<&str, CalibreError> {
    let plain = !name.is_empty()
        && !name.contains(['/', '\\', '\0'])
        && matches!(
            Path::new(name).components().collect::<Vec<_>>().as_slice(),
            [Component::Normal(part)] if *part == OsStr::new(name)
        );
    if plain {
        Ok(name)
    } else {
        Err(CalibreError::DatabaseIntegrity(format!(
            "Unsafe book file name: {name:?}"
        )))
    }
}

/// Whether two paths name the same file (the same inode, so hard links and
/// case variants on a case-insensitive filesystem count). False when either
/// can't be read.
pub(crate) fn same_file(a: &Path, b: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        match (std::fs::metadata(a), std::fs::metadata(b)) {
            (Ok(a), Ok(b)) => a.dev() == b.dev() && a.ino() == b.ino(),
            _ => false,
        }
    }
    #[cfg(not(unix))]
    {
        match (a.canonicalize(), b.canonicalize()) {
            (Ok(a), Ok(b)) => a == b,
            _ => false,
        }
    }
}

#[cfg(feature = "__internals")]
thread_local! {
    static FAIL_AFTER: std::cell::Cell<Option<usize>> = const { std::cell::Cell::new(None) };
}

/// Fails the `steps`-th next file step on this thread (0 is the next one),
/// for tests. `None` turns it off.
#[cfg(feature = "__internals")]
pub fn fail_file_step(steps: Option<usize>) {
    FAIL_AFTER.with(|cell| cell.set(steps));
}

fn checkpoint() -> std::io::Result<()> {
    #[cfg(feature = "__internals")]
    {
        let fail = FAIL_AFTER.with(|cell| match cell.get() {
            Some(0) => {
                cell.set(None);
                true
            }
            Some(n) => {
                cell.set(Some(n - 1));
                false
            }
            None => false,
        });
        if fail {
            return Err(std::io::Error::other("injected failure"));
        }
    }
    Ok(())
}

fn fs_error(action: &str, path: &Path, error: std::io::Error) -> CalibreError {
    CalibreError::FileSystem(format!("Can't {action} {}: {error}", path.display()))
}

/// What a staged file is written from.
pub(crate) enum Source<'a> {
    File(&'a Path),
    Bytes(&'a [u8]),
}

struct Staged {
    temp: Option<PathBuf>,
    dest: PathBuf,
    backup: Option<PathBuf>,
    placed: bool,
}

/// Staged writes into one book folder. Dropped without [`Self::commit`],
/// every change is undone.
pub(crate) struct FolderWrite {
    dir: PathBuf,
    created_dirs: Vec<PathBuf>,
    staged: Vec<Staged>,
    retired: Vec<PathBuf>,
    committed: bool,
}

impl FolderWrite {
    /// Validates the book's folder and creates whatever of it is missing.
    pub(crate) fn open(
        library_root: &Path,
        book_id: BookId,
        book_path: &str,
    ) -> Result<Self, CalibreError> {
        let dir = validated_book_dir(library_root, book_id, book_path)?;
        let root = library_root.canonicalize()?;
        let mut write = Self {
            dir: dir.clone(),
            created_dirs: Vec::new(),
            staged: Vec::new(),
            retired: Vec::new(),
            committed: false,
        };
        let mut current = root;
        for part in Path::new(book_path).components() {
            current.push(part.as_os_str());
            if std::fs::symlink_metadata(&current).is_err() {
                checkpoint()
                    .and_then(|()| std::fs::create_dir(&current))
                    .map_err(|e| fs_error("create", &current, e))?;
                write.created_dirs.push(current.clone());
            }
        }
        Ok(write)
    }

    /// Writes `source` to a synced temporary file beside `name`, without
    /// touching `name` yet, and returns its size. A source that already is
    /// `name` (the same file, or a hard link to it) is left alone.
    pub(crate) fn stage(&mut self, name: &str, source: Source) -> Result<u64, CalibreError> {
        let dest = self.dir.join(validated_file_name(name)?);
        if let Source::File(path) = source {
            if same_file(path, &dest) {
                let size = std::fs::metadata(&dest)
                    .map_err(|e| fs_error("read", &dest, e))?
                    .len();
                self.staged.push(Staged {
                    temp: None,
                    dest,
                    backup: None,
                    placed: false,
                });
                return Ok(size);
            }
        }
        let temp = self.fresh_path("tmp");
        match write_synced(&temp, source) {
            Ok(size) => {
                self.staged.push(Staged {
                    temp: Some(temp),
                    dest,
                    backup: None,
                    placed: false,
                });
                Ok(size)
            }
            Err(error) => {
                let _ = std::fs::remove_file(&temp);
                Err(error)
            }
        }
    }

    /// Marks `name` for deletion once the write commits, unless it is then
    /// the same file as one just written.
    pub(crate) fn retire(&mut self, name: &str) -> Result<(), CalibreError> {
        let path = self.dir.join(validated_file_name(name)?);
        self.retired.push(path);
        Ok(())
    }

    /// Moves every staged file into place, keeping what it replaces aside.
    /// Run this inside the database transaction, last.
    pub(crate) fn place(&mut self) -> Result<(), CalibreError> {
        for index in 0..self.staged.len() {
            let Some(temp) = self.staged[index].temp.clone() else {
                continue;
            };
            let dest = self.staged[index].dest.clone();
            if std::fs::symlink_metadata(&dest).is_ok() {
                let backup = self.fresh_path("bak");
                checkpoint()
                    .and_then(|()| std::fs::rename(&dest, &backup))
                    .map_err(|e| fs_error("move aside", &dest, e))?;
                self.staged[index].backup = Some(backup);
            }
            checkpoint()
                .and_then(|()| std::fs::rename(&temp, &dest))
                .map_err(|e| fs_error("write", &dest, e))?;
            self.staged[index].temp = None;
            self.staged[index].placed = true;
        }
        sync_dir(&self.dir);
        Ok(())
    }

    /// Keeps the placed files and deletes what they replaced and what was
    /// retired. Call once the database transaction has committed.
    pub(crate) fn commit(mut self) {
        self.committed = true;
        for staged in &self.staged {
            if let Some(backup) = &staged.backup {
                let _ = std::fs::remove_file(backup);
            }
        }
        for retired in &self.retired {
            let still_in_use = self
                .staged
                .iter()
                .any(|staged| same_file(retired, &staged.dest));
            if !still_in_use {
                let _ = std::fs::remove_file(retired);
            }
        }
        sync_dir(&self.dir);
    }

    fn fresh_path(&self, kind: &str) -> PathBuf {
        self.dir.join(format!(
            "{TEMP_PREFIX}{}.{kind}",
            uuid::Uuid::new_v4().simple()
        ))
    }

    fn undo(&mut self) {
        for staged in self.staged.iter_mut().rev() {
            if let Some(temp) = staged.temp.take() {
                let _ = std::fs::remove_file(temp);
            }
            if staged.placed {
                match staged.backup.take() {
                    Some(backup) => {
                        let _ = std::fs::rename(&backup, &staged.dest);
                    }
                    None => {
                        let _ = std::fs::remove_file(&staged.dest);
                    }
                }
            } else if let Some(backup) = staged.backup.take() {
                let _ = std::fs::rename(&backup, &staged.dest);
            }
        }
        for dir in self.created_dirs.iter().rev() {
            let _ = std::fs::remove_dir(dir);
        }
    }
}

impl Drop for FolderWrite {
    fn drop(&mut self) {
        if !self.committed {
            self.undo();
        }
    }
}

/// Writes `source` to the new file `temp` and syncs it, returning its size.
fn write_synced(temp: &Path, source: Source) -> Result<u64, CalibreError> {
    let mut file = checkpoint()
        .and_then(|()| OpenOptions::new().write(true).create_new(true).open(temp))
        .map_err(|e| fs_error("create", temp, e))?;
    let size = match source {
        Source::File(path) => {
            let mut input = File::open(path).map_err(|e| fs_error("open", path, e))?;
            copy_all(&mut input, &mut file).map_err(|e| fs_error("copy", path, e))?
        }
        Source::Bytes(bytes) => checkpoint()
            .and_then(|()| file.write_all(bytes))
            .map(|()| bytes.len() as u64)
            .map_err(|e| fs_error("write", temp, e))?,
    };
    checkpoint()
        .and_then(|()| file.sync_all())
        .map_err(|e| fs_error("write", temp, e))?;
    Ok(size)
}

fn copy_all(input: &mut File, output: &mut File) -> std::io::Result<u64> {
    let mut buffer = vec![0; 64 * 1024];
    let mut total = 0;
    loop {
        let read = match input.read(&mut buffer) {
            Ok(0) => return Ok(total),
            Ok(read) => read,
            Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(error) => return Err(error),
        };
        checkpoint()?;
        output.write_all(&buffer[..read])?;
        total += read as u64;
    }
}

fn sync_dir(dir: &Path) {
    #[cfg(unix)]
    if let Ok(dir) = File::open(dir) {
        let _ = dir.sync_all();
    }
    #[cfg(not(unix))]
    let _ = dir;
}

/// Whether `name` is one of the temporary files a [`FolderWrite`] makes.
#[cfg(feature = "__internals")]
pub fn is_temporary_file(name: &str) -> bool {
    name.starts_with(TEMP_PREFIX)
}
