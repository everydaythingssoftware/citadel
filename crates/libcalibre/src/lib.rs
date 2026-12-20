#![warn(missing_docs)]
#![doc = include_str!("../README.md")]

mod assets;
pub mod book_file;
mod book_links;
mod book_paths;
mod casefold;
mod changes;
mod collation;
mod create;
mod custom_columns;
mod entities;
mod error;
mod library;
pub mod matching;
/// Book file formats and their MIME types and extensions.
pub mod mime_type;
mod models;
mod operations;
#[allow(missing_docs)]
mod persistence;
mod queries;
mod schema;
mod schema_versions;
/// Calibre-compatible sort keys for book titles and author names.
pub mod sorting;
mod stats;
mod types;
mod util;

pub use book_links::{
    BookLinkRow, BookLinks, ChangeToken, FieldLinks, FieldOrderKey, FieldValue, FieldValueId,
};
pub use casefold::fold as fold_case;

/// The root Unicode collation key of `text`, as SQLite's `collation_key`
/// computes it for ordering names.
pub fn collation_key(text: &str) -> Vec<u8> {
    crate::collation::collation_key(text.as_bytes())
}
pub use changes::LibraryChanges;
pub use create::{create_target_blocker, CreateTargetBlocker};
pub use custom_columns::{CustomColumn, CustomColumnKind, CustomColumnSpec, CustomValue};
pub use error::CalibreError;
pub use library::{
    peek_library_uuid, Author, AuthorAdd, AuthorFacet, AuthorUpdate, Book, BookAdd, BookCursor,
    BookCursorPage, BookFacets, BookFileInfo, BookIdentifier, BookListField, BookPage, BookQuery,
    BookRules, BookSequence, BookSortOrder, BookUpdate, CatalogFacetKind, CatalogFacetSummary,
    CustomValueFilter, CustomValueSummary, Library, PublisherSummary, ReadState, ResolvedBookAsset,
    SeriesSummary, TagFacet, TagSummary, ValueFacet, DEFAULT_READ_COLUMN, MAX_DUPLICATES,
};
pub use schema_versions::{
    backups as upgrade_backups, peek_schema_version, SchemaUpgrade, MINIMUM_SCHEMA_VERSION,
    SCHEMA_VERSION,
};
pub use stats::{library_stats, LibraryStats};
pub use types::{AuthorId, BookId};
pub use util::is_library;

/// Connection helpers and the EPUB reader, for tests, examples and
/// benchmarks. Not part of the public API: no stability guarantees.
#[cfg(feature = "__internals")]
#[doc(hidden)]
pub mod __internals {
    pub use crate::persistence::*;

    #[cfg(feature = "epub")]
    pub mod epub {
        pub use crate::book_file::epub::reader::*;
    }
}

pub(crate) use entities::{
    book_file::BookFile, book_row::BookRow, book_row::NewBook, book_row::UpdateBookData, tag::Tag,
};
