# libcalibre

Rust crate for reading and writing [Calibre](https://calibre-ebook.com) ebook libraries: a folder holding `metadata.db` (SQLite) plus one folder per author, each with a folder per book containing its files and cover. Typed access to books, authors, series, tags, publishers, custom columns, files and covers.

Developed as part of [Citadel](https://github.com/everydaythingssoftware/citadel). Not affiliated with or endorsed by the Calibre project.

## Installation

```toml
[dependencies]
libcalibre = "0.1"
```

| Feature | Default | What it does |
| --- | --- | --- |
| `epub` | on | Reads metadata and covers from EPUB files. |
| `mobi` | on | Reads metadata and covers from MOBI, AZW and AZW3 files. |
| `pdf` | off | Renders a PDF's first page as its cover with poppler's `pdftoppm`, when it is installed. |
| `bundled-sqlite` | off | Compiles SQLite into your binary instead of linking the system library. |

Database only, no ebook parsing:

```toml
libcalibre = { version = "0.1", default-features = false }
```

## Opening a library

`Library::open_read_only` takes the folder containing `metadata.db`. A read-only handle never writes: no journal mode change, no triggers, no schema upgrade. Safe while Calibre has the same library open.

```rust,no_run
use libcalibre::{CalibreError, Library};

fn main() -> Result<(), CalibreError> {
    let mut library = Library::open_read_only("/Users/me/Calibre Library")?;
    println!("library {}", library.library_uuid()?);
    Ok(())
}
```

Every method takes `&mut self`; a `Library` wraps one SQLite connection. Share across threads behind a `Mutex`.

`is_library` only checks for `metadata.db`. Opening a non-library yields `CalibreError::NotALibrary`; a schema older than `MINIMUM_SCHEMA_VERSION` yields `CalibreError::UnsupportedSchema` (opening the library in Calibre once upgrades it).

```rust,no_run
use libcalibre::{is_library, peek_schema_version, CalibreError, Library, MINIMUM_SCHEMA_VERSION};

fn main() -> Result<(), CalibreError> {
    let root = "/Users/me/Calibre Library";
    if !is_library(root) {
        return Ok(());
    }
    if peek_schema_version(root)? < MINIMUM_SCHEMA_VERSION {
        eprintln!("open this library in Calibre once to upgrade it");
        return Ok(());
    }
    let _library = Library::open_read_only(root)?;
    Ok(())
}
```

`library_stats` runs two cheap queries without opening a `Library`.

```rust,no_run
use libcalibre::{library_stats, CalibreError};

fn main() -> Result<(), CalibreError> {
    let stats = library_stats("/Users/me/Calibre Library")?;
    println!("{} books by {} authors", stats.book_count, stats.author_count);
    Ok(())
}
```

## Reading books

`books()` loads every book with its authors, tags, series, identifiers, languages and files.

```rust,no_run
use libcalibre::{CalibreError, Library};

fn main() -> Result<(), CalibreError> {
    let mut library = Library::open_read_only("/Users/me/Calibre Library")?;
    for book in library.books()? {
        let authors: Vec<&str> = book.authors.iter().map(|a| a.name.as_str()).collect();
        println!("{} — {}", book.title, authors.join(" & "));
        if let (Some(series), Some(index)) = (&book.series, book.series_index) {
            println!("  {series} #{index}");
        }
        for file in &book.files {
            println!("  {} ({} bytes)", file.format, file.uncompressed_size);
        }
    }
    Ok(())
}
```

Ids are unique within one library only; `book.uuid` is stable across libraries.

```rust,no_run
use libcalibre::{BookId, CalibreError, Library};

fn main() -> Result<(), CalibreError> {
    let mut library = Library::open_read_only("/Users/me/Calibre Library")?;
    let book = library.get_book(BookId(42))?;
    println!("{:?}", book.uuid);
    for identifier in &book.identifiers {
        println!("{}: {}", identifier.label, identifier.value);
    }
    Ok(())
}
```

## Querying books

`query_books` searches, filters, sorts and pages in SQL, returning one page plus the total match count. `text` is a case-insensitive substring match over titles, author names and series names. The case folding is Unicode's, so "толстой" finds "Толстой". Accents stay significant, but "ё" matches "е", because Russian text often writes "е" in place of "ё". Filters combine with AND.

```rust,no_run
use libcalibre::{BookQuery, BookSortOrder, CalibreError, Library};

fn main() -> Result<(), CalibreError> {
    let mut library = Library::open_read_only("/Users/me/Calibre Library")?;
    let page = library.query_books(BookQuery {
        text: Some("tolkien".into()),
        sort: BookSortOrder::UpdatedDesc,
        limit: Some(20),
        offset: 0,
        ..BookQuery::default()
    })?;
    println!("showing {} of {}", page.items.len(), page.total);
    Ok(())
}
```

Titles, author sorts, tags, series, publishers and custom column values sort in the root order of the Unicode Collation Algorithm, thus "Éloge" sorts between "Bel-Ami" and "Zadig".

`author_id`, `series_id`, `tag_id` and `publisher_id` take ids from `authors()`, `list_series()`, `list_tags()` and `list_publishers()`, which also carry book counts. `author_book_counts` returns a map keyed by author id.

```rust,no_run
use libcalibre::{BookQuery, BookSortOrder, CalibreError, Library};

fn main() -> Result<(), CalibreError> {
    let mut library = Library::open_read_only("/Users/me/Calibre Library")?;
    for series in library.list_series()? {
        println!("{} ({} books)", series.name, series.book_count);
    }
    let Some(discworld) = library.list_series()?.into_iter().find(|s| s.name == "Discworld") else {
        return Ok(());
    };
    let in_order = library.query_books(BookQuery {
        series_id: Some(discworld.id),
        sort: BookSortOrder::SeriesIndexAsc,
        ..BookQuery::default()
    })?;
    for book in in_order.items {
        println!("{:?} {}", book.series_index, book.title);
    }
    Ok(())
}
```

`language` takes a language code as Calibre stores it (`fra`), `format` a file format in any case (`epub`), `sequence` whether a book opens a series (index 1 or lower), is in one, or stands alone, and `read_state` read or unread.

`query_book_facets` counts the books a query matches by read state, series, language, format, tag and author, in a handful of SQL queries. Each breakdown leaves out the query's own filter on that dimension, so a query for French books still counts the English ones. Tags and authors list the eight with the most books.

```rust,no_run
use libcalibre::{BookQuery, CalibreError, Library};

fn main() -> Result<(), CalibreError> {
    let mut library = Library::open_read_only("/Users/me/Calibre Library")?;
    let facets = library.query_book_facets(BookQuery {
        language: Some("fra".into()),
        ..BookQuery::default()
    })?;
    println!("{} French books", facets.total);
    for language in &facets.languages {
        println!("{}: {}", language.value, language.book_count);
    }
    Ok(())
}
```

## Custom columns

Each custom column has a label (`#label` in Calibre), a display name and a datatype. `get_custom_values_for_book` returns one book's values keyed by column id.

```rust,no_run
use libcalibre::{BookId, CalibreError, CustomValue, Library};

fn main() -> Result<(), CalibreError> {
    let mut library = Library::open_read_only("/Users/me/Calibre Library")?;
    let columns = library.custom_columns()?;
    let values = library.get_custom_values_for_book(BookId(42))?;
    for column in &columns {
        match values.get(&column.id) {
            Some(CustomValue::Text(text)) => println!("#{}: {text}", column.label),
            Some(CustomValue::TextMultiple(items)) => println!("#{}: {}", column.label, items.join(", ")),
            Some(other) => println!("#{}: {other:?}", column.label),
            None => {}
        }
    }
    Ok(())
}
```

One column for many books: `batch_get_custom_values` instead of `get_custom_value` per book.

```rust,no_run
use libcalibre::{BookId, CalibreError, Library};

fn main() -> Result<(), CalibreError> {
    let mut library = Library::open_read_only("/Users/me/Calibre Library")?;
    let Some(column) = library.custom_column("shelf")? else {
        return Ok(());
    };
    let ids: Vec<BookId> = library.books()?.iter().map(|book| book.id).collect();
    let values = library.batch_get_custom_values(column.id, &ids)?;
    println!("{} books have a #shelf", values.len());
    Ok(())
}
```

Text, series and enumeration columns store values in their own table. Only those support `list_custom_column_values` and the `custom_value` filter.

```rust,no_run
use libcalibre::{BookQuery, CalibreError, CustomValueFilter, Library};

fn main() -> Result<(), CalibreError> {
    let mut library = Library::open_read_only("/Users/me/Calibre Library")?;
    for value in library.list_custom_column_values("genre")? {
        println!("{} ({})", value.name, value.book_count);
    }
    let fantasy = library.list_custom_column_values("genre")?.into_iter().find(|v| v.name == "Fantasy");
    if let Some(fantasy) = fantasy {
        let page = library.query_books(BookQuery {
            custom_value: Some(CustomValueFilter {
                column_label: "genre".into(),
                value_id: fantasy.id,
            }),
            ..BookQuery::default()
        })?;
        println!("{} fantasy books", page.total);
    }
    Ok(())
}
```

## Read state

Calibre has no built-in read flag. By default `book.is_read` and `BookQuery::hide_read` use a yes/no custom column labelled `#read`. The column can be changed or read tracking turned off.

```rust,no_run
use libcalibre::{BookQuery, CalibreError, Library};

fn main() -> Result<(), CalibreError> {
    let library = Library::open_read_only("/Users/me/Calibre Library")?;
    let mut library = library.with_read_column("finished");
    // or: let mut library = library.without_read_column();
    let unread = library.books()?.into_iter().filter(|book| !book.is_read).count();
    println!("{unread} unread");
    let page = library.query_books(BookQuery {
        hide_read: true,
        ..BookQuery::default()
    })?;
    println!("{} unread (query)", page.total);
    Ok(())
}
```

## Files and covers

`book.book_dir_path` is relative to the library root. `resolve_book_file` and `resolve_book_cover` return the canonical path and refuse paths that escape the library folder or do not exist, guarding against a corrupted or malicious database. `get_book_file` and `get_book_cover` return the bytes.

```rust,no_run
use libcalibre::{BookId, CalibreError, Library};

fn main() -> Result<(), CalibreError> {
    let mut library = Library::open_read_only("/Users/me/Calibre Library")?;
    let epub = library.resolve_book_file(BookId(42), "EPUB")?;
    println!("{} -> {}", epub.download_name(), epub.canonical_path().display());

    let cover = library.resolve_book_cover(BookId(42))?;
    println!("cover at {}", cover.canonical_path().display());

    let bytes: Vec<u8> = library.get_book_cover(BookId(42))?;
    println!("cover is {} bytes", bytes.len());
    Ok(())
}
```

## Reading ebook files directly

`book_file` reads embedded metadata from EPUB and MOBI files without a library (with the matching features enabled). Other formats yield the title from the file name.

PDFs embed no cover. With the `pdf` feature, `book_file::render_pdf_cover` renders the first page as a JPEG by running poppler's `pdftoppm` from `PATH`, as Calibre does, under a 3-second timeout and (where the system enforces it) a 1 GiB memory ceiling. Adding a book never renders: render first, then store the cover with `Library::set_book_cover`. Without `pdftoppm`, PDFs have no cover.

```rust,no_run
use std::path::Path;

fn main() {
    let path = Path::new("/Users/me/Downloads/book.epub");
    if let Some(metadata) = libcalibre::book_file::read_metadata(path) {
        println!("{:?} by {:?}", metadata.title, metadata.author_names);
        println!("isbn {:?}", metadata.identifier.as_deref().and_then(libcalibre::book_file::isbn));
    }
    let _cover: Option<Vec<u8>> = libcalibre::book_file::cover_image_data(path);
}
```

## Writing

`Library::open` gives a writable handle: `add_book`, `update_book`, `set_custom_value`, `delete_books`. Opening for writing switches the database to WAL mode and installs Calibre's triggers. Nothing enforces a single writer; do not write while Calibre has the library open.

`add_book_files` adds files to a book that already exists, replacing a format it already has.

## Possible duplicates

`matching` recognizes a book the library may already hold: the same ISBN (ISBN-10 or 13, any formatting), or the same title (ignoring case and punctuation) with an author in common and no clashing language, or the same title where one side has no author. The same title by different authors is not a match. `Library::find_duplicates` checks many candidates in one read; nothing is ever refused.

```rust,no_run
use libcalibre::{matching::Candidate, CalibreError, Library};

fn main() -> Result<(), CalibreError> {
    let mut library = Library::open_read_only("/Users/me/Calibre Library")?;
    let candidate = Candidate {
        title: "Nana".into(),
        author_names: vec!["Émile Zola".into()],
        isbn: Some("978-0-14-044913-6".into()),
        languages: vec!["en".into()],
    };
    for found in library.find_duplicates(&[candidate])?.remove(0) {
        println!("book {} ({:?})", found.book_id, found.reason);
    }
    Ok(())
}
```

libcalibre does not write `metadata.opf` files. Each changed book is queued in `metadata_dirtied`; Calibre writes the backups for queued books the next time it opens the library.

## Supported versions

Schema versions from `MINIMUM_SCHEMA_VERSION` to `SCHEMA_VERSION` open. Nothing upgrades on open. A writable handle can upgrade with `Library::upgrade`, which first writes a backup next to `metadata.db`.
