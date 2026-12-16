//! Application operations shared by IPC and HTTP. Hosts supply an open library
//! and asset URL policy; this module knows neither Tauri nor HTTP extractors.
use std::collections::{hash_map::Entry, HashMap};
use std::path::PathBuf;
use std::sync::Mutex;

use crate::{
    contracts::{
        custom_columns::{BookCustomValue, CustomColumnDef, CustomValueDto},
        AuthorUpdate, BookCandidate, BookListField, BookMatch, BookUpdate, FacetAuthor,
        FacetEntity, FacetValue, FilterCondition, FilterExpression, FilterItem, FilterMatch,
        FilterValue, FilterValueId, FilterValuePage, FilterValuesQuery, LibraryBookFacets,
        LibraryBookPage, LibraryBookQuery, LibraryPublisher, LibrarySeries, LibraryTag,
        ListOperator, MatchReason, NewAuthor,
    },
    error::{LibraryError, LibraryErrorCode},
    filter_values::{FilterValueCache, ValuePage},
    staging::{AddTo, CommitUpload},
    Actor, BookUrlBuilder, LibraryAuthor, LibraryBook,
};
use libcalibre::{BookId, ChangeToken, Library};

mod delete;
pub use delete::{remove_permanently, DeletedBooks};

type Result<T> = std::result::Result<T, LibraryError>;

pub struct LibraryService<'a> {
    library: &'a mut Library,
    urls: &'a dyn BookUrlBuilder,
}

struct CachedBookPage {
    path: PathBuf,
    token: ChangeToken,
    sort: libcalibre::BookSortOrder,
    limit: Option<u32>,
    page: LibraryBookPage,
}

/// A lightweight cache of warmed All Books page-0 results, keyed by the
/// library's change token, sort order and limit. Any write by the same
/// handle or another connection changes the token, so a cached page is
/// never served stale.
#[derive(Default)]
pub struct BookPageCache {
    entries: Mutex<Vec<CachedBookPage>>,
}

const MAX_CACHED_BOOK_PAGES: usize = 8;

impl BookPageCache {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn clear(&self) {
        self.entries
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clear();
    }

    /// How many pages are cached.
    pub fn len(&self) -> usize {
        self.entries
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .len()
    }

    /// Whether no page is cached.
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    fn get(
        &self,
        path: &std::path::Path,
        token: &ChangeToken,
        sort: libcalibre::BookSortOrder,
        limit: Option<u32>,
    ) -> Option<LibraryBookPage> {
        let mut entries = self
            .entries
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let at = entries
            .iter()
            .position(|entry| entry.path == path && entry.sort == sort && entry.limit == limit)?;
        if entries[at].token.covers(token) {
            Some(entries[at].page.clone())
        } else {
            entries.remove(at);
            None
        }
    }

    fn store(
        &self,
        path: PathBuf,
        token: ChangeToken,
        sort: libcalibre::BookSortOrder,
        limit: Option<u32>,
        page: LibraryBookPage,
    ) {
        let mut entries = self
            .entries
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        entries.retain(|entry| entry.path == path && entry.token.covers(&token));
        entries.retain(|entry| !(entry.path == path && entry.sort == sort && entry.limit == limit));
        if entries.len() >= MAX_CACHED_BOOK_PAGES {
            entries.remove(0);
        }
        entries.push(CachedBookPage {
            path,
            token,
            sort,
            limit,
            page,
        });
    }
}

impl<'a> LibraryService<'a> {
    pub fn new(library: &'a mut Library, urls: &'a dyn BookUrlBuilder) -> Self {
        Self { library, urls }
    }

    pub fn query_books(&mut self, query: LibraryBookQuery) -> Result<LibraryBookPage> {
        let page = self.library.query_books(calibre_query(query)?)?;
        Ok(LibraryBookPage {
            items: self.books(&page.items, false)?,
            total: count(page.total),
        })
    }

    /// Like [`LibraryService::query_books`], reusing a warmed All Books
    /// page-0 result while the library's change token, sort and limit hold.
    pub fn query_books_cached(
        &mut self,
        cache: &BookPageCache,
        query: LibraryBookQuery,
    ) -> Result<LibraryBookPage> {
        if !is_all_books_page_zero(&query) {
            return self.query_books(query);
        }
        let path = self.library.library_path().to_path_buf();
        let token = self.library.change_token()?;
        let sort = query.sort;
        let limit = query.limit;
        if let Some(page) = cache.get(&path, &token, sort.into(), limit) {
            return Ok(page);
        }
        let page = self.query_books(query)?;
        let after = self.library.change_token()?;
        if token == after {
            cache.store(path, token, sort.into(), limit, page.clone());
        }
        Ok(page)
    }

    pub fn query_book_facets(
        &mut self,
        cache: &FilterValueCache,
        query: LibraryBookQuery,
    ) -> Result<LibraryBookFacets> {
        let query = calibre_query(query)?;
        let facets = match cache.index(self.library) {
            Ok(index) => match index.facets_for(&query) {
                Some(facets) => facets,
                None => self.library.query_book_facets(query)?,
            },
            Err(_) => self.library.query_book_facets(query)?,
        };
        Ok(book_facets(facets))
    }

    /// The values of one filter field among the books in scope; see
    /// [`FilterValuesQuery`]. Answered from `cache`'s in-memory index,
    /// brought up to date first if the library changed since.
    pub fn list_filter_values(
        &mut self,
        cache: &FilterValueCache,
        request: FilterValuesQuery,
    ) -> Result<FilterValuePage> {
        let field = libcalibre::BookListField::from(request.field);
        let query = calibre_query(request.query)?;
        let limit = request.limit.map(|limit| limit as usize);
        let search = request.search.as_deref();
        let at = request.at;
        if field == libcalibre::BookListField::Languages {
            // Few enough to list whole and search by name here.
            let page = self.field_values(cache, &query, field, None, None, at.as_ref())?;
            return Ok(language_page(page, search, limit));
        }
        let page = self.field_values(cache, &query, field, search, limit, at.as_ref())?;
        Ok(FilterValuePage {
            values: page
                .values
                .into_iter()
                .map(|value| filter_value(field, value))
                .collect(),
            more: page.more,
            has_empty: page.has_empty,
        })
    }

    fn field_values(
        &mut self,
        cache: &FilterValueCache,
        query: &libcalibre::BookQuery,
        field: libcalibre::BookListField,
        search: Option<&str>,
        limit: Option<usize>,
        at: Option<&crate::contracts::FilterPath>,
    ) -> Result<ValuePage> {
        let index = cache.index(self.library)?;
        if let Some(page) = index.values_at(query, field, search, limit, at) {
            return Ok(page);
        }
        let scope = crate::filter_values::scope_for_at(query, field, at);
        let mut values = self.library.query_field_values(
            &scope,
            field,
            search,
            limit.map(|limit| limit.saturating_add(1)),
        )?;
        let more = limit.is_some_and(|limit| values.len() > limit);
        values.truncate(limit.unwrap_or(usize::MAX));
        let has_empty = self.has_empty(&scope, field)?;
        Ok(ValuePage {
            values,
            more,
            has_empty,
        })
    }

    /// Whether a book `scope` keeps has no value in `field`, from SQL: the
    /// scope narrowed to such books, books taken in by hand included.
    fn has_empty(
        &mut self,
        scope: &libcalibre::BookQuery,
        field: libcalibre::BookListField,
    ) -> Result<bool> {
        let mut filtered = crate::filter_values::with_no_value(scope, field);
        filtered.limit = Some(0);
        Ok(self.library.query_books(filtered)?.total > 0)
    }

    /// The value fields with at least one value among the books in scope,
    /// each scoped as [`Self::list_filter_values`] scopes it, in the Filter
    /// menu's order.
    pub fn list_filter_fields(
        &mut self,
        cache: &FilterValueCache,
        query: LibraryBookQuery,
    ) -> Result<Vec<BookListField>> {
        let query = calibre_query(query)?;
        let index = cache.index(self.library)?;
        let fields = match index.fields_with_values(&query) {
            Some(fields) => fields,
            None => {
                let mut fields = Vec::new();
                for field in crate::filter_values::VALUE_FIELDS {
                    let scope = crate::filter_values::scope_for_field(&query, field);
                    if !self
                        .library
                        .query_field_values(&scope, field, None, Some(1))?
                        .is_empty()
                    {
                        fields.push(field);
                    }
                }
                fields
            }
        };
        Ok(fields.into_iter().map(Into::into).collect())
    }

    pub fn get_book(&mut self, id: &str) -> Result<LibraryBook> {
        let book = self.library.get_book(book_id(id)?)?;
        self.books(&[book], true)?
            .pop()
            .ok_or_else(LibraryError::unavailable)
    }

    pub fn search_books(&mut self, query: &str) -> Result<Vec<LibraryBook>> {
        let books = self.library.search_books(query)?;
        self.books(&books, false)
    }

    fn books(&mut self, books: &[libcalibre::Book], cache_bust: bool) -> Result<Vec<LibraryBook>> {
        let counts = self.library.author_book_counts()?;
        Ok(books
            .iter()
            .map(|book| {
                LibraryBook::from_library_book(
                    book,
                    &self.library.library_path().to_string_lossy(),
                    &counts,
                    self.urls,
                    cache_bust,
                )
            })
            .collect())
    }

    pub fn list_authors(&mut self) -> Result<Vec<LibraryAuthor>> {
        let counts = self.library.author_book_counts()?;
        Ok(self
            .library
            .authors()?
            .iter()
            .map(|author| LibraryAuthor::from_author(author, &counts))
            .collect())
    }

    pub fn list_series(&mut self) -> Result<Vec<LibrarySeries>> {
        Ok(self
            .library
            .list_series()?
            .into_iter()
            .map(|item| LibrarySeries {
                id: item.id,
                name: item.name,
                book_count: count(item.book_count),
            })
            .collect())
    }
    pub fn list_tags(&mut self) -> Result<Vec<LibraryTag>> {
        Ok(self
            .library
            .list_tags()?
            .into_iter()
            .map(|item| LibraryTag {
                id: item.id,
                name: item.name,
                book_count: count(item.book_count),
            })
            .collect())
    }
    pub fn list_publishers(&mut self) -> Result<Vec<LibraryPublisher>> {
        Ok(self
            .library
            .list_publishers()?
            .into_iter()
            .map(|item| LibraryPublisher {
                id: item.id,
                name: item.name,
                book_count: count(item.book_count),
            })
            .collect())
    }

    /// Adds `book`. A `cover` replaces any the book's file embeds; failing to
    /// store it doesn't fail the add.
    pub fn create_book(
        &mut self,
        _actor: &Actor,
        book: libcalibre::BookAdd,
        cover: Option<Vec<u8>>,
    ) -> Result<String> {
        let id = self.library.add_book(book)?.id;
        if let Some(cover) = cover {
            let _ = self.library.set_book_cover(id, cover);
        }
        Ok(id.as_i32().to_string())
    }

    /// For each candidate, the books the library may already hold under it,
    /// strongest match first, with one library read for all candidates.
    pub fn find_matches(&mut self, candidates: &[BookCandidate]) -> Result<Vec<Vec<BookMatch>>> {
        let candidates: Vec<libcalibre::matching::Candidate> =
            candidates.iter().map(Into::into).collect();
        let found = self.library.find_duplicates(&candidates)?;
        let mut books: HashMap<BookId, libcalibre::Book> = HashMap::new();
        found
            .into_iter()
            .map(|matches| {
                matches
                    .into_iter()
                    .map(|found| {
                        let book = match books.entry(found.book_id) {
                            Entry::Occupied(entry) => entry.into_mut(),
                            Entry::Vacant(entry) => {
                                entry.insert(self.library.get_book(found.book_id)?)
                            }
                        };
                        Ok(book_match(
                            book,
                            &self.library.library_path().to_string_lossy(),
                            self.urls,
                            found.reason.into(),
                        ))
                    })
                    .collect()
            })
            .collect()
    }

    /// Adds files to an existing book as further formats, replacing a
    /// format it already has.
    pub fn add_book_files(
        &mut self,
        _actor: &Actor,
        id: &str,
        files: Vec<std::path::PathBuf>,
    ) -> Result<String> {
        Ok(self
            .library
            .add_book_files(book_id(id)?, files)?
            .id
            .as_i32()
            .to_string())
    }

    /// Adds reviewed staged files to the library: as one new book with the
    /// reviewed metadata, or to an existing book (ignoring the metadata).
    /// The first file's cover becomes a new book's cover.
    pub fn add_staged(
        &mut self,
        actor: &Actor,
        commit: CommitUpload,
        files: Vec<std::path::PathBuf>,
        // Drawn from the first file (a PDF's first page), for a new book.
        cover: Option<Vec<u8>>,
    ) -> Result<LibraryBook> {
        let id = match commit.add_to.clone() {
            AddTo::NewBook => {
                let book = commit.into_book_add(files)?;
                self.create_book(actor, book, cover)?
            }
            AddTo::ExistingBook { book_id } => self.add_book_files(actor, &book_id, files)?,
        };
        self.get_book(&id)
    }

    pub fn update_book(&mut self, _actor: &Actor, id: &str, updates: BookUpdate) -> Result<i32> {
        if updates
            .title
            .as_deref()
            .is_some_and(|title| title.trim().is_empty())
        {
            return Err(LibraryError::invalid("A book needs a title"));
        }
        let id = self.existing_book(id)?.id;
        // libcalibre links whatever ids it's given, and Calibre's schema has no
        // foreign keys to stop a link to an author that isn't there.
        for raw in updates.author_id_list.iter().flatten() {
            let author = author_id(raw)?;
            self.library
                .get_author(author)
                .map_err(|error| match error {
                    libcalibre::CalibreError::AuthorNotFound(_) => {
                        LibraryError::invalid(format!("Unknown author id '{raw}'"))
                    }
                    other => other.into(),
                })?;
        }
        Ok(self
            .library
            .update_book(id, updates.to_library_update())?
            .id
            .as_i32())
    }
    pub fn update_author(
        &mut self,
        _actor: &Actor,
        id: &str,
        updates: AuthorUpdate,
    ) -> Result<i32> {
        let id = author_id(id)?;
        self.library.get_author(id)?;
        if let Some(name) = &updates.full_name {
            let name = required_name(name)?;
            // Calibre keeps author names unique (ignoring case); two authors
            // can't share one, so a rename onto another's name is refused.
            if let Some(other) = self.author_named(name)? {
                if other.id != id {
                    return Err(LibraryError::new(
                        LibraryErrorCode::Conflict,
                        format!("Another author is already called {}", other.name),
                    ));
                }
            }
        }
        Ok(self
            .library
            .update_author(id, updates.to_library_update())?
            .id
            .as_i32())
    }
    /// Deletes books from the database in one transaction: nothing is deleted
    /// if any id is unknown. Their folders stay on disk until the host passes
    /// its removal strategy to [`DeletedBooks::remove_folders`], ideally after
    /// releasing the library.
    pub fn delete_books(&mut self, _actor: &Actor, ids: &[String]) -> Result<DeletedBooks> {
        let ids = ids
            .iter()
            .map(|id| book_id(id))
            .collect::<Result<Vec<_>>>()?;
        let library_root = std::path::Path::new(self.library.library_path())
            .canonicalize()
            .map_err(libcalibre::CalibreError::from)?;
        let folders = self.library.delete_books(&ids)?;
        Ok(DeletedBooks {
            library_root,
            folders,
        })
    }
    /// Deleting an author that isn't there succeeds: the outcome the caller
    /// asked for already holds.
    pub fn delete_author(&mut self, _actor: &Actor, id: &str) -> Result<()> {
        let id = author_id(id)?;
        match self.library.get_author(id) {
            Err(libcalibre::CalibreError::AuthorNotFound(_)) => Ok(()),
            Err(error) => Err(error.into()),
            Ok(_) => {
                self.library.remove_author(id)?;
                Ok(())
            }
        }
    }
    pub fn create_authors(
        &mut self,
        _actor: &Actor,
        authors: Vec<NewAuthor>,
    ) -> Result<Vec<LibraryAuthor>> {
        let counts = self.library.author_book_counts()?;
        authors
            .into_iter()
            .map(|author| {
                let name = required_name(&author.name)?.to_owned();
                // Adding a name that's already in the library is a no-op that
                // answers with the existing author: someone else may have added
                // it since this client last loaded the list.
                let id = match self.author_named(&name)? {
                    Some(existing) => existing.id,
                    None => self.library.add_author(libcalibre::AuthorAdd {
                        name,
                        sort: author.sortable_name,
                        link: None,
                    })?,
                };
                Ok(LibraryAuthor::from_author(
                    &self.library.get_author(id)?,
                    &counts,
                ))
            })
            .collect()
    }
    pub fn upsert_identifier(
        &mut self,
        _actor: &Actor,
        id: &str,
        label: String,
        value: String,
        existing_id: Option<i32>,
    ) -> Result<()> {
        let book = self.existing_book(id)?;
        if let Some(existing) = existing_id {
            require_identifier(&book, existing)?;
        }
        let label = label.trim().to_string();
        if label.is_empty() {
            return Err(LibraryError::new(
                LibraryErrorCode::InvalidArgument,
                "An identifier needs a type, like ISBN".to_string(),
            ));
        }
        // Calibre allows one identifier of each type per book (ignoring case).
        if book
            .identifiers
            .iter()
            .any(|each| Some(each.id) != existing_id && each.label.eq_ignore_ascii_case(&label))
        {
            return Err(LibraryError::new(
                LibraryErrorCode::Conflict,
                format!("This book already has an identifier called {label}"),
            ));
        }
        self.library
            .upsert_book_identifier(book.id, label, value, existing_id)?;
        Ok(())
    }
    pub fn delete_identifier(
        &mut self,
        _actor: &Actor,
        id: &str,
        identifier_id: i32,
    ) -> Result<()> {
        let book = self.existing_book(id)?;
        require_identifier(&book, identifier_id)?;
        self.library
            .delete_book_identifier(book.id, identifier_id)?;
        Ok(())
    }
    pub fn list_custom_columns(&mut self) -> Result<Vec<CustomColumnDef>> {
        Ok(self
            .library
            .custom_columns()?
            .iter()
            .map(CustomColumnDef::from)
            .collect())
    }
    pub fn get_custom_values(&mut self, id: &str) -> Result<Vec<BookCustomValue>> {
        let values = self.library.get_custom_values_for_book(book_id(id)?)?;
        let mut values: Vec<_> = values
            .into_iter()
            .filter_map(|(column_id, value)| {
                CustomValueDto::try_from(value)
                    .ok()
                    .map(|value| BookCustomValue { column_id, value })
            })
            .collect();
        values.sort_by_key(|value| value.column_id);
        Ok(values)
    }
    pub fn set_custom_value(
        &mut self,
        _actor: &Actor,
        id: &str,
        column_id: i32,
        value: Option<CustomValueDto>,
    ) -> Result<()> {
        let value = value
            .map(libcalibre::CustomValue::try_from)
            .transpose()
            .map_err(LibraryError::invalid)?;
        // An unchanged value is a no-op that never touches the book, so check
        // it exists rather than report success for a book that isn't there.
        let id = self.existing_book(id)?.id;
        self.library.set_custom_value(id, column_id, value)?;
        Ok(())
    }
    pub fn add_genres(&mut self, _actor: &Actor, id: &str, genres: Vec<String>) -> Result<()> {
        // Checked first: the genre column is created (and isn't rolled back)
        // before libcalibre finds out the book is missing.
        let id = self.existing_book(id)?.id;
        crate::genres::add_book_genres(self.library, id, genres)?;
        Ok(())
    }
    pub fn set_cover(&mut self, _actor: &Actor, id: &str, bytes: Vec<u8>) -> Result<()> {
        self.library.set_book_cover(book_id(id)?, bytes)?;
        Ok(())
    }
}

impl LibraryService<'_> {
    /// The author with this name, matched as Calibre's unique index does
    /// (ASCII case-insensitive).
    fn author_named(&mut self, name: &str) -> Result<Option<libcalibre::Author>> {
        Ok(self
            .library
            .authors()?
            .into_iter()
            .find(|author| author.name.eq_ignore_ascii_case(name)))
    }

    /// The book, or `NotFound`, before a write changes anything.
    fn existing_book(&mut self, id: &str) -> Result<libcalibre::Book> {
        Ok(self.library.get_book(book_id(id)?)?)
    }
}

fn require_identifier(book: &libcalibre::Book, identifier_id: i32) -> Result<()> {
    if book.identifiers.iter().any(|each| each.id == identifier_id) {
        Ok(())
    } else {
        Err(LibraryError::new(
            LibraryErrorCode::NotFound,
            format!("Identifier {identifier_id} not found on this book"),
        ))
    }
}

fn required_name(name: &str) -> Result<&str> {
    let name = name.trim();
    if name.is_empty() {
        Err(LibraryError::invalid("An author needs a name"))
    } else {
        Ok(name)
    }
}

fn book_match(
    book: &libcalibre::Book,
    library_path: &str,
    urls: &dyn BookUrlBuilder,
    reason: MatchReason,
) -> BookMatch {
    let cover_url = book.has_cover.then(|| {
        let cover = std::path::Path::new(library_path)
            .join(&book.book_dir_path)
            .join("cover.jpg");
        urls.cover_url(book, &cover, false).url
    });
    BookMatch {
        id: book.id.as_i32().to_string(),
        title: book.title.clone(),
        author_names: book
            .authors
            .iter()
            .map(|author| author.name.clone())
            .collect(),
        formats: book
            .files
            .iter()
            .map(|file| file.format.to_uppercase())
            .collect(),
        isbn: book
            .identifiers
            .iter()
            .find(|identifier| identifier.label.eq_ignore_ascii_case("isbn"))
            .map(|identifier| identifier.value.clone()),
        added: Some(
            book.created_at
                .and_utc()
                .to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
        ),
        cover_url,
        reason,
    }
}

fn author_id(raw: &str) -> Result<libcalibre::AuthorId> {
    raw.parse::<i32>()
        .map(libcalibre::AuthorId::from)
        .map_err(|error| LibraryError::invalid(format!("Invalid author id '{raw}': {error}")))
}

fn book_id(raw: &str) -> Result<BookId> {
    raw.parse::<i32>()
        .map(BookId::from)
        .map_err(|error| LibraryError::invalid(format!("Invalid book id '{raw}': {error}")))
}
fn book_ids(raw: &[String]) -> Result<Vec<BookId>> {
    raw.iter().map(|raw| book_id(raw)).collect()
}

fn author_ids(raw: &[String]) -> Result<Vec<libcalibre::AuthorId>> {
    raw.iter()
        .map(|raw| {
            raw.parse::<libcalibre::AuthorId>().map_err(|error| {
                LibraryError::invalid(format!("Invalid author id '{raw}': {error}"))
            })
        })
        .collect()
}

fn filter_value(field: libcalibre::BookListField, value: libcalibre::FieldValue) -> FilterValue {
    use libcalibre::{BookListField as Field, FieldValueId};
    FilterValue {
        value: match (field, value.id) {
            (Field::Authors, FieldValueId::Id(id)) => FilterValueId::Text(id.to_string()),
            (_, FieldValueId::Id(id)) => FilterValueId::Number(id),
            (_, FieldValueId::Code(code)) => FilterValueId::Text(code),
        },
        name: value.name,
    }
}

/// Languages named as the app names them, in that order, searched by name
/// or code: names or codes starting with the search first, then those with
/// a word starting with it, then the rest.
fn language_page(page: ValuePage, search: Option<&str>, limit: Option<usize>) -> FilterValuePage {
    let needle = search
        .map(str::trim)
        .filter(|search| !search.is_empty())
        .map(libcalibre::fold_case);
    let rank = |text: &str| -> Option<u8> {
        let Some(needle) = &needle else {
            return Some(0);
        };
        if text.starts_with(needle.as_str()) {
            Some(0)
        } else if text.contains(&format!(" {needle}")) {
            Some(1)
        } else if text.contains(needle.as_str()) {
            Some(2)
        } else {
            None
        }
    };
    let mut named: Vec<(u8, String, FilterValue)> = page
        .values
        .into_iter()
        .filter_map(|value| {
            let code = match &value.id {
                libcalibre::FieldValueId::Code(code) => code.clone(),
                libcalibre::FieldValueId::Id(id) => id.to_string(),
            };
            let name = crate::languages::name_for_code(&code);
            let folded = libcalibre::fold_case(&name);
            let best = rank(&folded)
                .into_iter()
                .chain(rank(&libcalibre::fold_case(&code)))
                .min()?;
            Some((
                best,
                folded,
                FilterValue {
                    value: FilterValueId::Text(code),
                    name,
                },
            ))
        })
        .collect();
    named.sort_by(|a, b| (a.0, &a.1, &a.2.name).cmp(&(b.0, &b.1, &b.2.name)));
    let limit = limit.unwrap_or(usize::MAX);
    let more = named.len() > limit;
    FilterValuePage {
        values: named
            .into_iter()
            .take(limit)
            .map(|(_, _, value)| value)
            .collect(),
        more,
        has_empty: page.has_empty,
    }
}

fn is_all_books_page_zero(query: &LibraryBookQuery) -> bool {
    let no_text = query
        .text
        .as_deref()
        .is_none_or(|text| text.trim().is_empty());
    query.offset == 0
        && no_text
        && query.author_ids.is_empty()
        && query.series_ids.is_empty()
        && query.tag_ids.is_empty()
        && query.publisher_ids.is_empty()
        && query.languages.is_empty()
        && query.formats.is_empty()
        && query.excluded_author_ids.is_empty()
        && query.excluded_series_ids.is_empty()
        && query.excluded_tag_ids.is_empty()
        && query.excluded_publisher_ids.is_empty()
        && query.excluded_languages.is_empty()
        && query.excluded_formats.is_empty()
        && query.include_book_ids.is_empty()
        && query.exclude_book_ids.is_empty()
        && !query.only_included
        && query.rules.is_none()
        && query.narrow.is_none()
        && query.match_any.is_empty()
        && query.empty_fields.is_empty()
        && query.excluded_empty_fields.is_empty()
        && query.sequence.is_none()
        && query.read_state.is_none()
        && !query.hide_read
}

fn book_facets(facets: libcalibre::BookFacets) -> LibraryBookFacets {
    let values = |values: Vec<libcalibre::ValueFacet>| {
        values
            .into_iter()
            .map(|facet| FacetValue {
                value: facet.value,
                count: count(facet.book_count),
            })
            .collect()
    };
    LibraryBookFacets {
        total: count(facets.total),
        has_read_column: facets.has_read_column,
        read: count(facets.read),
        unread: count(facets.unread),
        first_in_series: count(facets.first_in_series),
        in_series: count(facets.in_series),
        standalone: count(facets.standalone),
        languages: values(facets.languages),
        formats: values(facets.formats),
        tags: facets
            .tags
            .into_iter()
            .map(|tag| FacetEntity {
                id: tag.id,
                name: tag.name,
                count: count(tag.book_count),
            })
            .collect(),
        authors: facets
            .authors
            .into_iter()
            .map(|author| FacetAuthor {
                id: author.id.as_i32().to_string(),
                name: author.name,
                count: count(author.book_count),
            })
            .collect(),
    }
}

/// The deepest a filter group can nest. One level: groups hold conditions,
/// not other groups.
pub const MAX_GROUP_DEPTH: usize = 1;

fn calibre_query(query: LibraryBookQuery) -> Result<libcalibre::BookQuery> {
    let narrow = match query.narrow {
        Some(narrow) => Some(Box::new(calibre_query(narrow.into())?)),
        None => None,
    };
    let rules = query.rules.map(calibre_rules).transpose()?;
    Ok(libcalibre::BookQuery {
        text: query.text,
        author_ids: author_ids(&query.author_ids)?,
        series_ids: query.series_ids,
        tag_ids: query.tag_ids,
        publisher_ids: query.publisher_ids,
        custom_values: Vec::new(),
        languages: query.languages,
        formats: query.formats,
        excluded_author_ids: author_ids(&query.excluded_author_ids)?,
        excluded_series_ids: query.excluded_series_ids,
        excluded_tag_ids: query.excluded_tag_ids,
        excluded_publisher_ids: query.excluded_publisher_ids,
        excluded_languages: query.excluded_languages,
        excluded_formats: query.excluded_formats,
        include_book_ids: book_ids(&query.include_book_ids)?,
        exclude_book_ids: book_ids(&query.exclude_book_ids)?,
        only_included: query.only_included,
        match_any: query.match_any.into_iter().map(Into::into).collect(),
        empty_fields: query.empty_fields.into_iter().map(Into::into).collect(),
        excluded_empty_fields: query
            .excluded_empty_fields
            .into_iter()
            .map(Into::into)
            .collect(),
        sequence: query.sequence.map(Into::into),
        read_state: query.read_state.map(Into::into),
        hide_read: query.hide_read,
        sort: query.sort.into(),
        limit: query.limit.map(i64::from),
        offset: i64::from(query.offset),
        narrow,
        rules,
    })
}

fn calibre_rules(expression: FilterExpression) -> Result<libcalibre::BookRules> {
    calibre_rules_at(expression.match_, expression.items, 0)
}

fn calibre_rules_at(
    match_: FilterMatch,
    items: Vec<FilterItem>,
    depth: usize,
) -> Result<libcalibre::BookRules> {
    let mut children = Vec::with_capacity(items.len());
    for item in items {
        let child = match item {
            FilterItem::Condition(condition) => {
                libcalibre::BookRules::Query(Box::new(calibre_condition(condition)?))
            }
            FilterItem::Group(group) => {
                if depth + 1 > MAX_GROUP_DEPTH {
                    return Err(LibraryError::invalid(
                        "A filter group can't hold another group",
                    ));
                }
                calibre_rules_at(group.match_, group.items, depth + 1)?
            }
        };
        children.push(child);
    }
    Ok(match match_ {
        FilterMatch::All => libcalibre::BookRules::All(children),
        FilterMatch::Any => libcalibre::BookRules::Any(children),
    })
}

fn calibre_value_string(value: &FilterValueId) -> String {
    match value {
        FilterValueId::Number(id) => id.to_string(),
        FilterValueId::Text(text) => text.clone(),
    }
}

fn calibre_value_int(value: &FilterValueId, label: &str) -> Result<i32> {
    match value {
        FilterValueId::Number(id) => Ok(*id),
        FilterValueId::Text(text) => text.parse::<i32>().map_err(|error| {
            LibraryError::invalid(format!("Invalid {label} id '{text}': {error}"))
        }),
    }
}

fn calibre_condition(condition: FilterCondition) -> Result<libcalibre::BookQuery> {
    match condition {
        FilterCondition::List {
            list,
            operator,
            values,
            none,
        } => {
            if none && operator == ListOperator::AllOf && !values.is_empty() {
                return Err(LibraryError::invalid(
                    "A filter condition can't require None together with values using all of",
                ));
            }
            let field = libcalibre::BookListField::from(list);
            let excluded = operator == ListOperator::NoneOf;
            let mut query = libcalibre::BookQuery::default();
            match list {
                BookListField::Authors => {
                    let ids = values
                        .iter()
                        .map(|value| {
                            calibre_value_int(value, "author").map(libcalibre::AuthorId::from)
                        })
                        .collect::<Result<Vec<_>>>()?;
                    if excluded {
                        query.excluded_author_ids = ids;
                    } else {
                        query.author_ids = ids;
                    }
                }
                BookListField::Series => {
                    let ids = values
                        .iter()
                        .map(|value| calibre_value_int(value, "series"))
                        .collect::<Result<Vec<_>>>()?;
                    if excluded {
                        query.excluded_series_ids = ids;
                    } else {
                        query.series_ids = ids;
                    }
                }
                BookListField::Tags => {
                    let ids = values
                        .iter()
                        .map(|value| calibre_value_int(value, "tag"))
                        .collect::<Result<Vec<_>>>()?;
                    if excluded {
                        query.excluded_tag_ids = ids;
                    } else {
                        query.tag_ids = ids;
                    }
                }
                BookListField::Publishers => {
                    let ids = values
                        .iter()
                        .map(|value| calibre_value_int(value, "publisher"))
                        .collect::<Result<Vec<_>>>()?;
                    if excluded {
                        query.excluded_publisher_ids = ids;
                    } else {
                        query.publisher_ids = ids;
                    }
                }
                BookListField::Languages => {
                    let codes: Vec<String> = values.iter().map(calibre_value_string).collect();
                    if excluded {
                        query.excluded_languages = codes;
                    } else {
                        query.languages = codes;
                    }
                }
                BookListField::Formats => {
                    let formats: Vec<String> = values.iter().map(calibre_value_string).collect();
                    if excluded {
                        query.excluded_formats = formats;
                    } else {
                        query.formats = formats;
                    }
                }
            }
            if excluded {
                if none {
                    query.excluded_empty_fields.push(field);
                }
            } else {
                if none {
                    query.empty_fields.push(field);
                }
                if operator == ListOperator::AnyOf {
                    query.match_any.push(field);
                }
            }
            Ok(query)
        }
        FilterCondition::ReadState { state } => Ok(libcalibre::BookQuery {
            read_state: Some(state.into()),
            ..libcalibre::BookQuery::default()
        }),
        FilterCondition::Sequence { sequence } => Ok(libcalibre::BookQuery {
            sequence: Some(sequence.into()),
            ..libcalibre::BookQuery::default()
        }),
    }
}

fn count(value: impl TryInto<u32>) -> u32 {
    value.try_into().unwrap_or(u32::MAX)
}
