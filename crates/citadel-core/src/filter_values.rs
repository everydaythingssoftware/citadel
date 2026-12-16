//! The values the Filter menu offers for the books in view, from an
//! in-memory index of the library.
//!
//! [`FilterValueCache`] holds one [`FilterIndex`] for the library it was last
//! asked about. The index is built on first use from
//! [`Library::book_links`] and kept current whenever
//! [`Library::change_token`] moves:
//!
//! - When every change since the index's token was made through the same
//!   handle, [`Library::changes_since`] lists the books and values they
//!   touched (a journal of `TEMP` triggers on the connection records every
//!   row the handle writes, whatever code path wrote it). The index re-reads
//!   just those books and values and patches itself: a delta.
//! - Anything else rebuilds it from scratch: a commit by another connection
//!   or process (Calibre included), a schema or custom column change, a
//!   language removed or recoded, a book id below the highest one appearing,
//!   or more books changed than a delta is worth.
//!
//! A query never sees an index older than the library.
//!
//! The index answers the same [`BookQuery`] filters `libcalibre` runs in
//! SQL, so the books in scope are exactly the books the page shows; its
//! tests check the two agree, after builds and after deltas.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, RwLock};

use crate::contracts::FilterPath;
use libcalibre::{
    AuthorFacet, AuthorId, BookFacets, BookId, BookLinkRow, BookLinks, BookListField, BookQuery,
    BookRules, BookSequence, CalibreError, ChangeToken, FieldLinks, FieldValue, FieldValueId,
    Library, LibraryChanges, ReadState, TagFacet, ValueFacet,
};

/// The value fields, in the order the Filter menu offers them.
pub const VALUE_FIELDS: [BookListField; 6] = [
    BookListField::Authors,
    BookListField::Series,
    BookListField::Tags,
    BookListField::Publishers,
    BookListField::Languages,
    BookListField::Formats,
];

/// The books whose values `field` lists for `query`: the query itself,
/// except that a field combining its values by any of leaves its own
/// included values out, having no value included. Choosing another value
/// there widens what is in view, so the values to choose from are those of
/// the books the rest of the query keeps. A field combining by all of keeps
/// its values, so only values that occur together with them are offered.
/// Left-out values always stay left out.
///
/// With a narrowing query, values are chosen there, so the rule applies to
/// the innermost narrowing query and the queries it narrows stay whole: a
/// value is offered from the books they keep, narrowed by the rest of it.
pub fn scope_for(query: &BookQuery, field: BookListField) -> BookQuery {
    scope_for_at(query, field, None)
}

/// Like [`scope_for`], for a condition identified by `at` in the innermost
/// query's rules: at the top level of an all an any-of condition is dropped
/// and an all-of list is kept as today; inside an any, the enclosing any is
/// dropped as a whole. Left-out conditions stay as they are.
pub fn scope_for_at(query: &BookQuery, field: BookListField, at: Option<&FilterPath>) -> BookQuery {
    let mut scope = query.clone();
    if let Some(narrow) = &query.narrow {
        scope.narrow = Some(Box::new(scope_for_at(narrow, field, at)));
        return scope;
    }
    if let (Some(at), Some(rules)) = (at, &scope.rules) {
        let mut indices = vec![at.item];
        if let Some(condition) = at.condition {
            indices.push(condition);
        }
        scope.rules = scope_rules(rules, &indices, field);
        return scope;
    }
    if scope.match_any.contains(&field) {
        match field {
            BookListField::Authors => scope.author_ids.clear(),
            BookListField::Series => scope.series_ids.clear(),
            BookListField::Tags => scope.tag_ids.clear(),
            BookListField::Publishers => scope.publisher_ids.clear(),
            BookListField::Languages => scope.languages.clear(),
            BookListField::Formats => scope.formats.clear(),
        }
        scope.empty_fields.retain(|empty| *empty != field);
    }
    scope
}

/// The scope for the field's own condition in rules, when there is exactly
/// one; otherwise today's flat scope.
pub(crate) fn scope_for_field(query: &BookQuery, field: BookListField) -> BookQuery {
    let chosen = innermost(query);
    if chosen.rules.is_some() {
        let paths = field_condition_paths(chosen, field);
        if paths.len() == 1 {
            return scope_for_at(query, field, paths.first());
        }
    }
    scope_for(query, field)
}

fn scope_rules(rules: &BookRules, indices: &[usize], field: BookListField) -> Option<BookRules> {
    match rules {
        // An any enclosing the condition is dropped as a whole.
        BookRules::Any(_) => None,
        BookRules::Query(query) => {
            if keep_rule_condition(query, field) {
                Some(rules.clone())
            } else {
                None
            }
        }
        BookRules::All(children) => {
            let Some((&index, rest)) = indices.split_first() else {
                return Some(rules.clone());
            };
            if index >= children.len() {
                return Some(rules.clone());
            }
            if rest.is_empty() {
                let keep = match &children[index] {
                    BookRules::Query(query) => keep_rule_condition(query, field),
                    _ => true,
                };
                if keep {
                    return Some(rules.clone());
                }
                let mut children = children.clone();
                children.remove(index);
                return Some(BookRules::All(children));
            }
            let scoped = scope_rules(&children[index], rest, field);
            let mut children = children.clone();
            match scoped {
                Some(replacement) => children[index] = replacement,
                None => {
                    children.remove(index);
                }
            }
            Some(BookRules::All(children))
        }
    }
}

/// Whether a condition at the top level of an all stays in scope: left-out
/// conditions stay, all-of includes stay as today, any-of includes drop.
fn keep_rule_condition(query: &BookQuery, field: BookListField) -> bool {
    let has_excluded = match field {
        BookListField::Authors => !query.excluded_author_ids.is_empty(),
        BookListField::Series => !query.excluded_series_ids.is_empty(),
        BookListField::Tags => !query.excluded_tag_ids.is_empty(),
        BookListField::Publishers => !query.excluded_publisher_ids.is_empty(),
        BookListField::Languages => !query.excluded_languages.is_empty(),
        BookListField::Formats => !query.excluded_formats.is_empty(),
    } || query.excluded_empty_fields.contains(&field);
    if has_excluded {
        return true;
    }
    !query.match_any.contains(&field)
}

fn mentions_field(query: &BookQuery, field: BookListField) -> bool {
    let has_values = match field {
        BookListField::Authors => {
            !query.author_ids.is_empty() || !query.excluded_author_ids.is_empty()
        }
        BookListField::Series => {
            !query.series_ids.is_empty() || !query.excluded_series_ids.is_empty()
        }
        BookListField::Tags => !query.tag_ids.is_empty() || !query.excluded_tag_ids.is_empty(),
        BookListField::Publishers => {
            !query.publisher_ids.is_empty() || !query.excluded_publisher_ids.is_empty()
        }
        BookListField::Languages => {
            !query.languages.is_empty() || !query.excluded_languages.is_empty()
        }
        BookListField::Formats => !query.formats.is_empty() || !query.excluded_formats.is_empty(),
    };
    has_values
        || query.empty_fields.contains(&field)
        || query.excluded_empty_fields.contains(&field)
}

fn field_condition_paths(query: &BookQuery, field: BookListField) -> Vec<FilterPath> {
    let Some(rules) = &query.rules else {
        return Vec::new();
    };
    let mut paths = Vec::new();
    collect_paths(rules, field, &mut paths);
    paths
}

fn collect_paths(rules: &BookRules, field: BookListField, paths: &mut Vec<FilterPath>) {
    let children = match rules {
        BookRules::All(children) | BookRules::Any(children) => children,
        BookRules::Query(query) => {
            if mentions_field(query, field) {
                paths.push(FilterPath {
                    item: 0,
                    condition: None,
                });
            }
            return;
        }
    };
    for (item, child) in children.iter().enumerate() {
        match child {
            BookRules::Query(query) => {
                if mentions_field(query, field) {
                    paths.push(FilterPath {
                        item,
                        condition: None,
                    });
                }
            }
            BookRules::All(group) | BookRules::Any(group) => {
                for (condition, leaf) in group.iter().enumerate() {
                    if let BookRules::Query(query) = leaf {
                        if mentions_field(query, field) {
                            paths.push(FilterPath {
                                item,
                                condition: Some(condition),
                            });
                        }
                    }
                }
            }
        }
    }
}

/// The query values are chosen in: the innermost narrowing query, or the
/// query itself.
pub fn innermost(query: &BookQuery) -> &BookQuery {
    match &query.narrow {
        Some(narrow) => innermost(narrow),
        None => query,
    }
}

/// `query`, narrowed further to the books that have no value in `field`.
pub fn with_no_value(query: &BookQuery, field: BookListField) -> BookQuery {
    let mut query = query.clone();
    let mut last = &mut query;
    while last.narrow.is_some() {
        last = last.narrow.as_mut().expect("checked above");
    }
    last.narrow = Some(Box::new(BookQuery {
        empty_fields: vec![field],
        ..BookQuery::default()
    }));
    query
}

/// Up to `limit` values of a field, whether more matched, and whether a
/// book in scope has no value in the field.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ValuePage {
    pub values: Vec<FieldValue>,
    pub more: bool,
    pub has_empty: bool,
}

/// How a [`FilterValueCache`] has kept its index current.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Refreshes {
    /// Indexes built from the whole library.
    pub builds: u64,
    /// Changes applied to an index as deltas.
    pub deltas: u64,
}

struct CachedIndex {
    path: PathBuf,
    index: Arc<FilterIndex>,
}

/// Holds the [`FilterIndex`] of the library it was last used with. Safe to
/// share between threads; each host keeps one beside its open library.
/// Readers take a shared lock to clone the current snapshot, so concurrent
/// reads never wait on each other while the index is warm.
#[derive(Default)]
pub struct FilterValueCache {
    slot: RwLock<Option<CachedIndex>>,
    builds: AtomicU64,
    deltas: AtomicU64,
}

impl FilterValueCache {
    pub fn new() -> Self {
        Self::default()
    }

    /// The index of `library` as it stands now: the cached one while the
    /// library is unchanged, patched when only this handle wrote since, else
    /// a fresh one.
    pub fn index(&self, library: &mut Library) -> Result<Arc<FilterIndex>, CalibreError> {
        // Before the token: an index built at this token sees every later
        // write of this handle in the journal.
        library.track_changes()?;
        let path = library.library_path().to_path_buf();
        let token = library.change_token()?;
        // Fast path: a warm index that still covers this library state is
        // cloned under a shared lock, so concurrent readers never block.
        {
            let slot = self
                .slot
                .read()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            if let Some(cached) = slot.as_ref() {
                if cached.path == path && cached.index.token.covers(&token) {
                    return Ok(Arc::clone(&cached.index));
                }
            }
        }
        let mut slot = self
            .slot
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some(cached) = slot.as_mut() {
            if cached.path != path {
                // Another library: replace the index rather than patch it.
            } else if cached.index.token.covers(&token) {
                return Ok(Arc::clone(&cached.index));
            } else if let Some(changes) = library.changes_since(&cached.index.token)? {
                // Everything is read before anything changes, so a failed
                // read leaves the index as it was.
                if let Some(delta) = Delta::read(&cached.index, library, changes)? {
                    Arc::make_mut(&mut cached.index).apply(delta);
                    self.deltas.fetch_add(1, Ordering::Relaxed);
                    return Ok(Arc::clone(&cached.index));
                }
            }
        }
        // The token is taken before the read, so a write that lands during
        // it moves the token past this index and the next call catches up.
        let index = Arc::new(FilterIndex::build(token, library.book_links()?));
        *slot = Some(CachedIndex {
            path,
            index: Arc::clone(&index),
        });
        self.builds.fetch_add(1, Ordering::Relaxed);
        Ok(index)
    }

    /// Drops the cached index.
    pub fn clear(&self) {
        *self
            .slot
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) = None;
    }

    /// How often the index was built and patched so far.
    pub fn refreshes(&self) -> Refreshes {
        Refreshes {
            builds: self.builds.load(Ordering::Relaxed),
            deltas: self.deltas.load(Ordering::Relaxed),
        }
    }
}

/// A set of small integers.
#[derive(Clone, Debug, Default)]
struct Bits(Vec<u64>);

impl Bits {
    fn new(len: usize) -> Self {
        Self(vec![0; len.div_ceil(64)])
    }

    /// Room for `len` members.
    fn grow(&mut self, len: usize) {
        let words = len.div_ceil(64);
        if words > self.0.len() {
            self.0.resize(words, 0);
        }
    }

    fn insert(&mut self, at: u32) {
        let at = at as usize;
        self.grow(at + 1);
        self.0[at / 64] |= 1 << (at % 64);
    }

    fn remove(&mut self, at: u32) {
        let at = at as usize;
        if let Some(word) = self.0.get_mut(at / 64) {
            *word &= !(1 << (at % 64));
        }
    }

    fn set(&mut self, at: u32, on: bool) {
        if on {
            self.insert(at);
        } else {
            self.remove(at);
        }
    }

    fn contains(&self, at: u32) -> bool {
        let at = at as usize;
        self.0
            .get(at / 64)
            .is_some_and(|word| word & (1 << (at % 64)) != 0)
    }

    fn ones(&self) -> impl Iterator<Item = u32> + '_ {
        self.0.iter().enumerate().flat_map(|(word_at, &word)| {
            let mut rest = word;
            std::iter::from_fn(move || {
                if rest == 0 {
                    return None;
                }
                let bit = rest.trailing_zeros();
                rest &= rest - 1;
                Some(word_at as u32 * 64 + bit)
            })
        })
    }

    fn is_empty(&self) -> bool {
        self.0.iter().all(|&word| word == 0)
    }

    fn len(&self) -> usize {
        self.0.iter().map(|word| word.count_ones() as usize).sum()
    }

    fn bytes(&self) -> usize {
        self.0.capacity() * 8
    }

    /// Keeps only the members `other` holds too.
    fn intersect(&mut self, other: &Bits) {
        for (at, word) in self.0.iter_mut().enumerate() {
            *word &= other.0.get(at).copied().unwrap_or(0);
        }
    }

    /// How many members both this and `other` hold.
    fn intersection_len(&self, other: &Bits) -> usize {
        self.0
            .iter()
            .enumerate()
            .map(|(at, &word)| (word & other.0.get(at).copied().unwrap_or(0)).count_ones() as usize)
            .sum()
    }

    /// Adds every member `other` holds.
    fn union(&mut self, other: &Bits) {
        if other.0.len() > self.0.len() {
            self.0.resize(other.0.len(), 0);
        }
        for (at, &word) in other.0.iter().enumerate() {
            self.0[at] |= word;
        }
    }
}

/// Offsets into a flat list: the slice of row `i` is
/// `items[offsets[i]..offsets[i + 1]]`.
#[derive(Clone, Debug, Default)]
struct Csr {
    offsets: Vec<u32>,
    items: Vec<u32>,
}

impl Csr {
    /// From `(row, item)` pairs; each row's items are sorted.
    fn new(rows: usize, pairs: impl Iterator<Item = (u32, u32)> + Clone) -> Self {
        let mut offsets = vec![0u32; rows + 1];
        for (row, _) in pairs.clone() {
            offsets[row as usize + 1] += 1;
        }
        for at in 0..rows {
            offsets[at + 1] += offsets[at];
        }
        let mut next = offsets.clone();
        let mut items = vec![0u32; offsets[rows] as usize];
        for (row, item) in pairs {
            let slot = &mut next[row as usize];
            items[*slot as usize] = item;
            *slot += 1;
        }
        for row in 0..rows {
            items[offsets[row] as usize..offsets[row + 1] as usize].sort_unstable();
        }
        Self { offsets, items }
    }

    fn rows(&self) -> usize {
        self.offsets.len().saturating_sub(1)
    }

    fn row(&self, row: u32) -> &[u32] {
        let row = row as usize;
        if row >= self.rows() {
            return &[];
        }
        &self.items[self.offsets[row] as usize..self.offsets[row + 1] as usize]
    }

    fn bytes(&self) -> usize {
        (self.offsets.capacity() + self.items.capacity()) * 4
    }
}

/// Rows of sorted integers: a [`Csr`] as built, with the rows a delta
/// changed held aside until there are enough of them to repack.
#[derive(Clone, Debug, Default)]
struct Postings {
    packed: Csr,
    changed: Bits,
    overlay: HashMap<u32, Vec<u32>>,
}

impl Postings {
    fn new(packed: Csr) -> Self {
        Self {
            packed,
            changed: Bits::default(),
            overlay: HashMap::new(),
        }
    }

    fn row(&self, row: u32) -> &[u32] {
        if !self.overlay.is_empty() && self.changed.contains(row) {
            return &self.overlay[&row];
        }
        self.packed.row(row)
    }

    fn set(&mut self, row: u32, items: Vec<u32>) {
        self.changed.insert(row);
        self.overlay.insert(row, items);
    }

    /// Repacks once the changed rows are more than `rows / share`: a
    /// straight copy, the rows being sorted already.
    fn settle(&mut self, rows: usize, share: usize) {
        if self.overlay.len() <= (rows / share).max(256) {
            return;
        }
        let mut offsets = Vec::with_capacity(rows + 1);
        let mut items = Vec::with_capacity(self.packed.items.len());
        offsets.push(0);
        for row in 0..rows as u32 {
            items.extend_from_slice(self.row(row));
            offsets.push(items.len() as u32);
        }
        *self = Self::new(Csr { offsets, items });
    }

    fn bytes(&self) -> usize {
        self.packed.bytes()
            + self.changed.bytes()
            + self
                .overlay
                .values()
                .map(|row| row.capacity() * 4 + 16)
                .sum::<usize>()
    }
}

/// `row` without `gone`, with `added` (all sorted, `added` disjoint from
/// `row`).
fn merged(row: &[u32], gone: &[u32], added: &[u32]) -> Vec<u32> {
    let mut out = Vec::with_capacity(row.len() + added.len());
    let mut added = added.iter().peekable();
    for &item in row {
        while let Some(&&next) = added.peek() {
            if next >= item {
                break;
            }
            out.push(next);
            added.next();
        }
        if gone.binary_search(&item).is_err() {
            out.push(item);
        }
    }
    out.extend(added);
    out
}

const GONE: u32 = u32::MAX;

/// One field: its values, by slot, in the order they joined the index; the
/// order they are listed in; and the links both ways, by book position and
/// value slot.
#[derive(Clone, Debug)]
struct FieldIndex {
    field: BookListField,
    values: Vec<FieldValue>,
    folded: Vec<Box<str>>,
    lookup: HashMap<FieldValueId, u32>,
    /// Slots in the field's order.
    order: Vec<u32>,
    /// Each slot's place in `order`, or [`GONE`].
    rank: Vec<u32>,
    by_book: Postings,
    by_value: Postings,
}

/// Value slots added to and removed from books, gathered over a delta and
/// applied to the value side at once.
#[derive(Default)]
struct PostingEdits(HashMap<u32, (Vec<u32>, Vec<u32>)>);

impl PostingEdits {
    fn add(&mut self, slot: u32, book: u32) {
        self.0.entry(slot).or_default().0.push(book);
    }

    fn remove(&mut self, slot: u32, book: u32) {
        self.0.entry(slot).or_default().1.push(book);
    }
}

impl FieldIndex {
    fn build(
        field: BookListField,
        links: FieldLinks,
        books: usize,
        book_at: impl Fn(i32) -> Option<u32>,
    ) -> Self {
        let FieldLinks { values, links, .. } = links;
        let pairs: Vec<(u32, u32)> = links
            .iter()
            .filter_map(|(book, value)| book_at(book.as_i32()).map(|at| (at, *value)))
            .collect();
        let by_book = Csr::new(books, pairs.iter().copied());
        let by_value = Csr::new(
            values.len(),
            pairs.iter().map(|&(book, value)| (value, book)),
        );
        let lookup = values
            .iter()
            .enumerate()
            .map(|(at, value)| (lookup_key(field, &value.id), at as u32))
            .collect();
        let folded = values
            .iter()
            .map(|value| libcalibre::fold_case(&value.name).into_boxed_str())
            .collect();
        let order: Vec<u32> = (0..values.len() as u32).collect();
        Self {
            field,
            rank: order.clone(),
            order,
            values,
            folded,
            lookup,
            by_book: Postings::new(by_book),
            by_value: Postings::new(by_value),
        }
    }

    fn of_book(&self, book: u32) -> &[u32] {
        self.by_book.row(book)
    }

    fn books_of(&self, value: u32) -> &[u32] {
        self.by_value.row(value)
    }

    fn slot_of(&self, id: &FieldValueId) -> Option<u32> {
        self.lookup.get(&lookup_key(self.field, id)).copied()
    }

    /// Where `value` goes in `order`.
    fn place(&self, value: &FieldValue) -> usize {
        let key = value.order_key(self.field);
        self.order
            .partition_point(|&slot| self.values[slot as usize].order_key(self.field) < key)
    }

    fn rerank(&mut self, from: usize) {
        for (at, &slot) in self.order.iter().enumerate().skip(from) {
            self.rank[slot as usize] = at as u32;
        }
    }

    fn add_value(&mut self, value: FieldValue) -> u32 {
        let slot = self.values.len() as u32;
        let at = self.place(&value);
        self.lookup.insert(lookup_key(self.field, &value.id), slot);
        self.folded
            .push(libcalibre::fold_case(&value.name).into_boxed_str());
        self.values.push(value);
        self.rank.push(GONE);
        self.order.insert(at, slot);
        self.rerank(at);
        slot
    }

    /// A value's new name or sort name.
    fn rename(&mut self, slot: u32, value: FieldValue) {
        let from = self.rank[slot as usize] as usize;
        self.order.remove(from);
        let at = self.place(&value);
        self.order.insert(at, slot);
        self.rerank(from.min(at));
        self.folded[slot as usize] = libcalibre::fold_case(&value.name).into_boxed_str();
        self.values[slot as usize] = value;
    }

    /// A value that no longer exists: its books lose it.
    fn remove_value(&mut self, slot: u32) {
        for book in self.books_of(slot).to_vec() {
            let row: Vec<u32> = self
                .of_book(book)
                .iter()
                .copied()
                .filter(|&value| value != slot)
                .collect();
            self.by_book.set(book, row);
        }
        self.by_value.set(slot, Vec::new());
        let id = lookup_key(self.field, &self.values[slot as usize].id);
        self.lookup.remove(&id);
        let from = self.rank[slot as usize] as usize;
        self.order.remove(from);
        self.rank[slot as usize] = GONE;
        self.rerank(from);
    }

    /// Gives `book` exactly the value `slots` (sorted).
    fn set_book(&mut self, book: u32, slots: Vec<u32>, edits: &mut PostingEdits) {
        let old = self.of_book(book);
        if old == slots.as_slice() {
            return;
        }
        for &slot in old {
            if slots.binary_search(&slot).is_err() {
                edits.remove(slot, book);
            }
        }
        for &slot in &slots {
            if old.binary_search(&slot).is_err() {
                edits.add(slot, book);
            }
        }
        self.by_book.set(book, slots);
    }

    fn apply(&mut self, edits: PostingEdits, books: usize) {
        for (slot, (mut added, mut gone)) in edits.0 {
            added.sort_unstable();
            gone.sort_unstable();
            let row = merged(self.books_of(slot), &gone, &added);
            self.by_value.set(slot, row);
        }
        // Queries look up a book's row for every book they test, so changed
        // book rows are repacked sooner than changed value rows.
        self.by_book.settle(books, 16);
        self.by_value.settle(self.values.len(), 4);
    }

    fn bytes(&self) -> usize {
        let names: usize = self
            .values
            .iter()
            .map(|value| {
                std::mem::size_of::<FieldValue>()
                    + value.name.capacity()
                    + value.sort_name.capacity()
                    + match &value.id {
                        FieldValueId::Code(code) => code.capacity(),
                        FieldValueId::Id(_) => 0,
                    }
            })
            .sum();
        let folded: usize = self.folded.iter().map(|name| name.len() + 16).sum();
        let lookup = self.lookup.capacity()
            * (std::mem::size_of::<FieldValueId>() + std::mem::size_of::<u32>() + 8);
        names
            + folded
            + lookup
            + (self.order.capacity() + self.rank.capacity()) * 4
            + self.by_book.bytes()
            + self.by_value.bytes()
    }
}

/// How the query's lists compare a value: languages as SQLite's `NOCASE`
/// does (ASCII case ignored), formats upper-cased.
fn lookup_key(field: BookListField, id: &FieldValueId) -> FieldValueId {
    match (field, id) {
        (BookListField::Languages, FieldValueId::Code(code)) => {
            FieldValueId::Code(code.to_ascii_lowercase())
        }
        (BookListField::Formats, FieldValueId::Code(code)) => {
            FieldValueId::Code(code.to_ascii_uppercase())
        }
        _ => id.clone(),
    }
}

fn field_at(field: BookListField) -> usize {
    match field {
        BookListField::Authors => 0,
        BookListField::Series => 1,
        BookListField::Tags => 2,
        BookListField::Publishers => 3,
        BookListField::Languages => 4,
        BookListField::Formats => 5,
    }
}

fn non_blank(text: Option<&str>) -> Option<&str> {
    text.map(str::trim).filter(|text| !text.is_empty())
}

type TextCache = HashMap<String, Bits>;

/// `query` with `change` applied to it, its narrowing queries and the
/// queries directly under a top-level all, but not inside an any or a
/// nested group; this echoes libcalibre's facet-query scoping.
fn everywhere(query: &BookQuery, change: &dyn Fn(&mut BookQuery)) -> BookQuery {
    let mut out = query.clone();
    change(&mut out);
    out.narrow = out
        .narrow
        .as_deref()
        .map(|narrow| Box::new(everywhere(narrow, change)));
    out.rules = out
        .rules
        .as_ref()
        .map(|rules| rules_everywhere(rules, change));
    out
}

fn rules_everywhere(rules: &BookRules, change: &dyn Fn(&mut BookQuery)) -> BookRules {
    match rules {
        BookRules::Query(query) => BookRules::Query(Box::new(everywhere(query, change))),
        BookRules::All(children) => BookRules::All(
            children
                .iter()
                .map(|child| match child {
                    BookRules::Query(query) => {
                        BookRules::Query(Box::new(everywhere(query, change)))
                    }
                    other => other.clone(),
                })
                .collect(),
        ),
        BookRules::Any(children) => BookRules::Any(children.clone()),
    }
}

/// The library's books and their values, in memory. Shared as immutable;
/// a delta patches a copy no query holds.
#[derive(Clone, Debug)]
pub struct FilterIndex {
    token: ChangeToken,
    /// Book ids, ascending; a book's position here stands for it. Removed
    /// books keep their place, out of `live`.
    book_ids: Vec<i32>,
    live: Bits,
    /// Titles folded as the book search folds them.
    titles: Vec<Box<str>>,
    series_index_one: Bits,
    read: Bits,
    has_read_column: bool,
    fields: [FieldIndex; 6],
}

/// One list filter, resolved to value slots.
struct ListCondition<'a> {
    index: &'a FieldIndex,
    all: Vec<u32>,
    any: Option<Vec<u32>>,
    none: Vec<u32>,
    /// With `any`: having no value will do too. Without: no value at all.
    empty: bool,
    /// At least one value.
    not_empty: bool,
}

impl ListCondition<'_> {
    /// Whether every book meets it.
    fn is_trivial(&self) -> bool {
        self.all.is_empty()
            && self.any.is_none()
            && self.none.is_empty()
            && !self.empty
            && !self.not_empty
    }

    fn holds(&self, book: u32) -> bool {
        let values = self.index.of_book(book);
        let has = |value: &u32| values.binary_search(value).is_ok();
        let any_holds = match &self.any {
            Some(any) => any.iter().any(has) || (self.empty && values.is_empty()),
            None => !self.empty || values.is_empty(),
        };
        any_holds
            && self.all.iter().all(has)
            && !self.none.iter().any(has)
            && !(self.not_empty && values.is_empty())
    }

    /// The books that can match, when fewer than all: the smallest list of
    /// one value's books, or the books of any value.
    fn candidates(&self) -> Option<Vec<&[u32]>> {
        let smallest_all = self
            .all
            .iter()
            .map(|&value| vec![self.index.books_of(value)])
            .min_by_key(|lists| lists[0].len());
        let any = self.any.as_ref().filter(|_| !self.empty).map(|any| {
            any.iter()
                .map(|&value| self.index.books_of(value))
                .collect::<Vec<_>>()
        });
        let size = |lists: &Vec<&[u32]>| lists.iter().map(|list| list.len()).sum::<usize>();
        match (smallest_all, any) {
            (Some(all), Some(any)) => Some(if size(&all) <= size(&any) { all } else { any }),
            (all, any) => all.or(any),
        }
    }
}

impl FilterIndex {
    fn build(token: ChangeToken, links: BookLinks) -> Self {
        let BookLinks {
            books,
            has_read_column,
            authors,
            series,
            tags,
            publishers,
            languages,
            formats,
            ..
        } = links;
        let book_ids: Vec<i32> = books.iter().map(|book| book.id.as_i32()).collect();
        debug_assert!(book_ids.windows(2).all(|pair| pair[0] < pair[1]));
        let book_at = |id: i32| book_ids.binary_search(&id).ok().map(|at| at as u32);
        let mut series_index_one = Bits::new(books.len());
        let mut read = Bits::new(books.len());
        let mut live = Bits::new(books.len());
        for (at, book) in books.iter().enumerate() {
            live.insert(at as u32);
            series_index_one.set(at as u32, book.series_index_one);
            read.set(at as u32, book.is_read);
        }
        let count = books.len();
        let (titles, fields) = std::thread::scope(|scope| {
            let titles = scope.spawn(|| {
                books
                    .iter()
                    .map(|book| libcalibre::fold_case(&book.title).into_boxed_str())
                    .collect::<Vec<_>>()
            });
            let fields = [
                FieldIndex::build(BookListField::Authors, authors, count, book_at),
                FieldIndex::build(BookListField::Series, series, count, book_at),
                FieldIndex::build(BookListField::Tags, tags, count, book_at),
                FieldIndex::build(BookListField::Publishers, publishers, count, book_at),
                FieldIndex::build(BookListField::Languages, languages, count, book_at),
                FieldIndex::build(BookListField::Formats, formats, count, book_at),
            ];
            (titles.join().expect("folding the titles"), fields)
        });
        Self {
            token,
            book_ids,
            live,
            titles,
            series_index_one,
            read,
            has_read_column,
            fields,
        }
    }

    fn field(&self, field: BookListField) -> &FieldIndex {
        &self.fields[field_at(field)]
    }

    /// Books in the library as the index has it.
    pub fn book_count(&self) -> usize {
        self.live.len()
    }

    /// Roughly how much memory the index holds, in bytes.
    pub fn heap_bytes(&self) -> usize {
        self.book_ids.capacity() * 4
            + self
                .titles
                .iter()
                .map(|title| title.len() + 16)
                .sum::<usize>()
            + self.live.bytes()
            + self.series_index_one.bytes()
            + self.read.bytes()
            + self.fields.iter().map(FieldIndex::bytes).sum::<usize>()
    }

    /// The query's values for one list, resolved, or `None` if the list
    /// can match no book.
    fn list_condition(&self, query: &BookQuery, field: BookListField) -> Option<ListCondition<'_>> {
        let index = self.field(field);
        let ids = |ids: &[i32]| {
            ids.iter()
                .map(|&id| FieldValueId::Id(id))
                .collect::<Vec<_>>()
        };
        let codes = |codes: &[String]| {
            codes
                .iter()
                .filter_map(|code| non_blank(Some(code)))
                .map(|code| FieldValueId::Code(code.to_string()))
                .collect::<Vec<_>>()
        };
        let authors = |authors: &[libcalibre::AuthorId]| {
            authors
                .iter()
                .map(|id| FieldValueId::Id(id.as_i32()))
                .collect::<Vec<_>>()
        };
        let (included, excluded) = match field {
            BookListField::Authors => (
                authors(&query.author_ids),
                authors(&query.excluded_author_ids),
            ),
            BookListField::Series => (ids(&query.series_ids), ids(&query.excluded_series_ids)),
            BookListField::Tags => (ids(&query.tag_ids), ids(&query.excluded_tag_ids)),
            BookListField::Publishers => (
                ids(&query.publisher_ids),
                ids(&query.excluded_publisher_ids),
            ),
            BookListField::Languages => (codes(&query.languages), codes(&query.excluded_languages)),
            BookListField::Formats => (codes(&query.formats), codes(&query.excluded_formats)),
        };
        let resolve = |id: FieldValueId| index.slot_of(&id);
        let none: Vec<u32> = excluded.into_iter().filter_map(resolve).collect();
        let mut condition = ListCondition {
            index,
            all: Vec::new(),
            any: None,
            none,
            empty: query.empty_fields.contains(&field),
            not_empty: query.excluded_empty_fields.contains(&field),
        };
        if included.is_empty() {
            return Some(condition);
        }
        if query.match_any.contains(&field) {
            let any: Vec<u32> = included.into_iter().filter_map(resolve).collect();
            if any.is_empty() && !condition.empty {
                return None;
            }
            condition.any = Some(any);
        } else {
            condition.all = included
                .into_iter()
                .map(resolve)
                .collect::<Option<Vec<u32>>>()?;
        }
        Some(condition)
    }

    /// The books `query` matches, or `None` when the index can't answer it
    /// (custom column values, which it doesn't hold).
    pub fn matching(&self, query: &BookQuery) -> Option<MatchedBooks> {
        Some(MatchedBooks(self.match_query(query)?))
    }

    /// The query's facet counts, computed from the index without SQL. The
    /// query must not filter on custom column values, which the index does
    /// not hold; use [`FilterIndex::facets_for`] to fall back instead.
    pub fn facets(&self, query: &BookQuery) -> BookFacets {
        self.facets_for(query)
            .expect("FilterIndex cannot answer custom column filters")
    }

    /// Like [`FilterIndex::facets`], or `None` when the index can't answer
    /// the query. Mirrors `Library::query_book_facets`: language, format,
    /// tag and author counts keep the query's own choice on that dimension,
    /// while read state and series position are counted with their own
    /// choice left out everywhere in the query.
    pub fn facets_for(&self, query: &BookQuery) -> Option<BookFacets> {
        let mut text = TextCache::default();
        let matched = MatchedBooks(self.match_query_cached(query, &mut text)?);
        let total = matched.len() as u64;

        let unread_query = everywhere(query, &|query| {
            query.read_state = None;
            query.hide_read = false;
        });
        let unread_matched = self.match_query_cached(&unread_query, &mut text)?;
        let read = if self.has_read_column {
            unread_matched.intersection_len(&self.read) as u64
        } else {
            0
        };
        let unread = unread_matched.len() as u64 - read;

        let sequence_query = everywhere(query, &|query| query.sequence = None);
        let sequence_matched = self.match_query_cached(&sequence_query, &mut text)?;
        let series = self.field(BookListField::Series);
        let mut in_series = 0u64;
        let mut first_in_series = 0u64;
        for book in sequence_matched.ones() {
            if !series.of_book(book).is_empty() {
                in_series += 1;
                if self.series_index_one.contains(book) {
                    first_in_series += 1;
                }
            }
        }
        let standalone = sequence_matched.len() as u64 - in_series;

        let languages = self
            .value_facets(&matched.0, BookListField::Languages)
            .into_iter()
            .map(|(value, count)| ValueFacet::new(value, count))
            .collect();
        let formats = self
            .value_facets(&matched.0, BookListField::Formats)
            .into_iter()
            .map(|(value, count)| ValueFacet::new(value, count))
            .collect();
        let tags = self
            .entity_facets(&matched.0, BookListField::Tags)
            .into_iter()
            .map(|(count, id, name)| TagFacet::new(id, name, count))
            .collect();
        let authors = self
            .entity_facets(&matched.0, BookListField::Authors)
            .into_iter()
            .map(|(count, id, name)| AuthorFacet::new(AuthorId::from(id), name, count))
            .collect();
        let mut facets = BookFacets::empty(self.has_read_column);
        facets.total = total;
        facets.read = read;
        facets.unread = unread;
        facets.first_in_series = first_in_series;
        facets.in_series = in_series;
        facets.standalone = standalone;
        facets.languages = languages;
        facets.formats = formats;
        facets.tags = tags;
        facets.authors = authors;
        Some(facets)
    }

    fn value_facets(&self, matched: &Bits, field: BookListField) -> Vec<(String, u64)> {
        let index = self.field(field);
        let mut counts = vec![0u64; index.values.len()];
        for book in matched.ones() {
            for &slot in index.of_book(book) {
                if let Some(count) = counts.get_mut(slot as usize) {
                    *count += 1;
                }
            }
        }
        let mut values: Vec<(String, u64)> = index
            .order
            .iter()
            .filter_map(|&slot| {
                let count = counts[slot as usize];
                (count > 0).then(|| (index.values[slot as usize].name.clone(), count))
            })
            .collect();
        values.sort_by(|a, b| {
            b.1.cmp(&a.1)
                .then_with(|| a.0.as_bytes().cmp(b.0.as_bytes()))
        });
        values
    }

    /// The top eight entities of `field` linked to the `matched` books,
    /// ordered as SQL's entity facet query does.
    fn entity_facets(&self, matched: &Bits, field: BookListField) -> Vec<(u64, i32, String)> {
        let index = self.field(field);
        let mut counts = vec![0u64; index.values.len()];
        for book in matched.ones() {
            for &slot in index.of_book(book) {
                if let Some(count) = counts.get_mut(slot as usize) {
                    *count += 1;
                }
            }
        }
        let mut rows: Vec<(u64, Vec<u8>, String, i32)> = index
            .order
            .iter()
            .filter_map(|&slot| {
                let count = counts[slot as usize];
                if count == 0 {
                    return None;
                }
                let value = &index.values[slot as usize];
                let id = match value.id {
                    FieldValueId::Id(id) => id,
                    FieldValueId::Code(_) => 0,
                };
                Some((
                    count,
                    libcalibre::collation_key(&value.name),
                    value.name.clone(),
                    id,
                ))
            })
            .collect();
        rows.sort_by(|a, b| {
            b.0.cmp(&a.0)
                .then_with(|| a.1.cmp(&b.1))
                .then_with(|| a.2.as_bytes().cmp(b.2.as_bytes()))
                .then_with(|| a.3.cmp(&b.3))
        });
        rows.truncate(8);
        rows.into_iter()
            .map(|(count, _, name, id)| (count, id, name))
            .collect()
    }

    /// The live books among `ids`, by position.
    fn live_books(&self, ids: &[BookId]) -> Bits {
        let mut books = Bits::new(self.book_ids.len());
        for id in ids {
            if let Ok(at) = self.book_ids.binary_search(&id.as_i32()) {
                if self.live.contains(at as u32) {
                    books.insert(at as u32);
                }
            }
        }
        books
    }

    fn match_query(&self, query: &BookQuery) -> Option<Bits> {
        let mut text = TextCache::default();
        self.match_query_cached(query, &mut text)
    }

    fn match_query_cached(&self, query: &BookQuery, text: &mut TextCache) -> Option<Bits> {
        if !query.custom_values.is_empty() {
            return None;
        }
        let mut matched = Bits::new(self.book_ids.len());
        if let Some(conditions) = VALUE_FIELDS
            .iter()
            .map(|&field| self.list_condition(query, field))
            .filter(|condition| !condition.as_ref().is_some_and(ListCondition::is_trivial))
            .collect::<Option<Vec<_>>>()
        {
            self.match_filters(query, &conditions, &mut matched, text);
        }
        let included = self.live_books(&query.include_book_ids);
        if query.only_included {
            matched.intersect(&included);
        }
        if let Some(rules) = &query.rules {
            matched.intersect(&self.match_rules(rules, text)?);
        }
        if !query.only_included {
            matched.union(&included);
        }
        for id in &query.exclude_book_ids {
            if let Ok(at) = self.book_ids.binary_search(&id.as_i32()) {
                matched.remove(at as u32);
            }
        }
        if let Some(narrow) = &query.narrow {
            matched.intersect(&self.match_query_cached(narrow, text)?);
        }
        Some(matched)
    }

    fn match_rules(&self, rules: &BookRules, text: &mut TextCache) -> Option<Bits> {
        match rules {
            BookRules::Query(query) => self.match_query_cached(query, text),
            BookRules::All(children) => {
                if children.is_empty() {
                    return Some(self.live.clone());
                }
                let mut matched = self.live.clone();
                for child in children {
                    matched.intersect(&self.match_rules(child, text)?);
                }
                Some(matched)
            }
            BookRules::Any(children) => {
                if children.is_empty() {
                    return Some(self.live.clone());
                }
                let mut matched = Bits::new(self.book_ids.len());
                for child in children {
                    matched.union(&self.match_rules(child, text)?);
                }
                Some(matched)
            }
        }
    }

    /// Books whose title, author names or series name contain the folded
    /// `needle`, computed once and reusable across every field's scope.
    fn text_matches(&self, needle: &str) -> Bits {
        let mut matched = Bits::new(self.book_ids.len());
        for book in self.live.ones() {
            if self.titles[book as usize].contains(needle) {
                matched.insert(book);
            }
        }
        for field in [BookListField::Authors, BookListField::Series] {
            let index = self.field(field);
            for (slot, name) in index.folded.iter().enumerate() {
                if name.contains(needle) {
                    for &book in index.books_of(slot as u32) {
                        if self.live.contains(book) {
                            matched.insert(book);
                        }
                    }
                }
            }
        }
        matched
    }

    fn match_filters(
        &self,
        query: &BookQuery,
        conditions: &[ListCondition<'_>],
        matched: &mut Bits,
        text_cache: &mut TextCache,
    ) {
        let only_read = query.read_state == Some(ReadState::Read);
        let only_unread = query.hide_read || query.read_state == Some(ReadState::Unread);
        if only_read && !self.has_read_column {
            return;
        }
        let series = self.field(BookListField::Series);
        let holds = |book: u32| {
            if !self.live.contains(book)
                || !conditions.iter().all(|condition| condition.holds(book))
            {
                return false;
            }
            let in_series = !series.of_book(book).is_empty();
            let sequence_holds = match query.sequence {
                None => true,
                Some(BookSequence::InSeries) => in_series,
                Some(BookSequence::Standalone) => !in_series,
                Some(BookSequence::FirstInSeries) => {
                    in_series && self.series_index_one.contains(book)
                }
            };
            if !sequence_holds {
                return false;
            }
            let is_read = self.has_read_column && self.read.contains(book);
            !(only_read && !is_read) && !(only_unread && is_read)
        };
        let candidates = conditions
            .iter()
            .filter_map(ListCondition::candidates)
            .min_by_key(|lists| lists.iter().map(|list| list.len()).sum::<usize>());
        match candidates {
            Some(lists) => {
                for &book in lists.into_iter().flatten() {
                    if holds(book) {
                        matched.insert(book);
                    }
                }
            }
            None => {
                for book in 0..self.book_ids.len() as u32 {
                    if holds(book) {
                        matched.insert(book);
                    }
                }
            }
        }
        if let Some(needle) = non_blank(query.text.as_deref()) {
            let key = libcalibre::fold_case(needle);
            if !text_cache.contains_key(&key) {
                let bits = self.text_matches(&key);
                text_cache.insert(key.clone(), bits);
            }
            matched.intersect(&text_cache[&key]);
        }
    }

    /// Up to `limit` values of `field` linked to the `matched` books (all
    /// with `None`), searched and ordered as
    /// [`Library::query_field_values`] does, and whether one of the books
    /// has no value in the field.
    pub fn values_of(
        &self,
        matched: &MatchedBooks,
        field: BookListField,
        search: Option<&str>,
        limit: Option<usize>,
    ) -> ValuePage {
        let index = self.field(field);
        let mut has_empty = false;
        // By rank, so the values come out in the field's order.
        let mut present = Bits::new(index.order.len());
        for book in matched.0.ones() {
            let values = index.of_book(book);
            has_empty |= values.is_empty();
            for &value in values {
                present.insert(index.rank[value as usize]);
            }
        }
        let limit = limit.unwrap_or(usize::MAX);
        let chosen: Vec<u32> = match non_blank(search) {
            None => present.ones().take(limit.saturating_add(1)).collect(),
            Some(search) => {
                let needle = libcalibre::fold_case(search);
                let word = format!(" {needle}");
                let mut ranked: Vec<(u8, u32)> = present
                    .ones()
                    .filter_map(|rank| {
                        let name = &index.folded[index.order[rank as usize] as usize];
                        if name.starts_with(needle.as_str()) {
                            Some((0, rank))
                        } else if name.contains(word.as_str()) {
                            Some((1, rank))
                        } else if name.contains(needle.as_str()) {
                            Some((2, rank))
                        } else {
                            None
                        }
                    })
                    .collect();
                ranked.sort_unstable();
                ranked.into_iter().map(|(_, rank)| rank).collect()
            }
        };
        let more = chosen.len() > limit;
        ValuePage {
            values: chosen
                .into_iter()
                .take(limit)
                .map(|rank| index.values[index.order[rank as usize] as usize].clone())
                .collect(),
            more,
            has_empty,
        }
    }

    /// Whether any of the `matched` books links to a value of `field`.
    pub fn has_values(&self, matched: &MatchedBooks, field: BookListField) -> bool {
        let index = self.field(field);
        matched.0.ones().any(|book| !index.of_book(book).is_empty())
    }

    /// [`FilterIndex::values_of`] the books [`scope_for`] the field keeps.
    /// `None` when the index can't answer the query.
    pub fn values(
        &self,
        query: &BookQuery,
        field: BookListField,
        search: Option<&str>,
        limit: Option<usize>,
    ) -> Option<ValuePage> {
        self.values_at(query, field, search, limit, None)
    }

    /// [`FilterIndex::values`] for the condition named by `at` in the
    /// innermost query's rules.
    pub fn values_at(
        &self,
        query: &BookQuery,
        field: BookListField,
        search: Option<&str>,
        limit: Option<usize>,
        at: Option<&FilterPath>,
    ) -> Option<ValuePage> {
        let matched = self.matching(&scope_for_at(query, field, at))?;
        Some(self.values_of(&matched, field, search, limit))
    }

    /// The value fields with at least one value among the books
    /// [`scope_for`] each keeps, in [`VALUE_FIELDS`] order.
    pub fn fields_with_values(&self, query: &BookQuery) -> Option<Vec<BookListField>> {
        let mut fields = Vec::new();
        let mut text = TextCache::default();
        for field in VALUE_FIELDS {
            let scope = scope_for_field(query, field);
            let matched = MatchedBooks(self.match_query_cached(&scope, &mut text)?);
            if self.has_values(&matched, field) {
                fields.push(field);
            }
        }
        Some(fields)
    }

    /// The ids of the `matched` books, ascending.
    pub fn book_ids(&self, matched: &MatchedBooks) -> Vec<BookId> {
        matched
            .0
            .ones()
            .map(|at| BookId::from(self.book_ids[at as usize]))
            .collect()
    }

    /// Patches the index with a delta read for it.
    fn apply(&mut self, delta: Delta) {
        let Delta {
            token,
            books,
            links,
            values,
            languages,
        } = delta;
        for (field, ids, rows) in values {
            let index = &mut self.fields[field_at(field)];
            let rows: HashMap<FieldValueId, FieldValue> =
                rows.into_iter().map(|row| (row.id.clone(), row)).collect();
            for id in ids {
                let id = FieldValueId::Id(id);
                match (index.slot_of(&id), rows.get(&id)) {
                    (Some(slot), Some(row)) if index.values[slot as usize] != *row => {
                        index.rename(slot, row.clone())
                    }
                    (Some(_), Some(_)) => {}
                    (None, Some(row)) => {
                        index.add_value(row.clone());
                    }
                    (Some(slot), None) => index.remove_value(slot),
                    (None, None) => {}
                }
            }
        }
        if let Some(languages) = languages {
            let index = &mut self.fields[field_at(BookListField::Languages)];
            for value in languages {
                if index.slot_of(&value.id).is_none() {
                    index.add_value(value);
                }
            }
        }

        let BookLinks {
            books: rows,
            authors,
            series,
            tags,
            publishers,
            languages,
            formats,
            ..
        } = links;
        let rows: HashMap<i32, BookLinkRow> =
            rows.into_iter().map(|row| (row.id.as_i32(), row)).collect();
        let field_links = [authors, series, tags, publishers, languages, formats];
        let mut slots: Vec<HashMap<i32, Vec<u32>>> = Vec::with_capacity(6);
        for (index, links) in self.fields.iter_mut().zip(field_links) {
            let FieldLinks { values, links, .. } = links;
            let local: Vec<u32> = values
                .into_iter()
                .map(|value| match index.slot_of(&value.id) {
                    Some(slot) => slot,
                    None => index.add_value(value),
                })
                .collect();
            let mut by_book: HashMap<i32, Vec<u32>> = HashMap::new();
            for (book, at) in links {
                by_book
                    .entry(book.as_i32())
                    .or_default()
                    .push(local[at as usize]);
            }
            for row in by_book.values_mut() {
                row.sort_unstable();
                row.dedup();
            }
            slots.push(by_book);
        }

        let mut edits: Vec<PostingEdits> = (0..6).map(|_| PostingEdits::default()).collect();
        for id in books {
            let row = rows.get(&id);
            let at = match self.book_ids.binary_search(&id) {
                Ok(at) => at as u32,
                Err(_) if row.is_none() => continue,
                Err(_) => {
                    // Delta::read made sure new ids come after the last.
                    self.book_ids.push(id);
                    self.titles.push("".into());
                    (self.book_ids.len() - 1) as u32
                }
            };
            match row {
                Some(row) => {
                    self.live.insert(at);
                    self.titles[at as usize] = libcalibre::fold_case(&row.title).into_boxed_str();
                    self.series_index_one.set(at, row.series_index_one);
                    self.read.set(at, row.is_read);
                }
                None => {
                    self.live.remove(at);
                    self.titles[at as usize] = "".into();
                    self.series_index_one.remove(at);
                    self.read.remove(at);
                }
            }
            for ((index, slots), edits) in self.fields.iter_mut().zip(&mut slots).zip(&mut edits) {
                let book_slots = match row {
                    Some(_) => slots.remove(&id).unwrap_or_default(),
                    None => Vec::new(),
                };
                index.set_book(at, book_slots, edits);
            }
        }
        let books = self.book_ids.len();
        for (index, edits) in self.fields.iter_mut().zip(edits) {
            index.apply(edits, books);
        }
        self.token = token;
    }
}

/// What a delta re-reads, all of it before the index changes.
struct Delta {
    token: ChangeToken,
    /// The books to bring up to date; those missing from `links` are gone.
    books: Vec<i32>,
    links: BookLinks,
    /// Per entity field, the changed ids and those of them that exist.
    values: Vec<(BookListField, Vec<i32>, Vec<FieldValue>)>,
    /// Every language, when a language row changed.
    languages: Option<Vec<FieldValue>>,
}

impl Delta {
    /// The fewest books to justify a rebuild instead.
    const MIN_REBUILD: usize = 2048;

    /// Reads what `changes` touched, or `None` when the index should be
    /// rebuilt instead.
    fn read(
        index: &FilterIndex,
        library: &mut Library,
        changes: LibraryChanges,
    ) -> Result<Option<Self>, CalibreError> {
        if changes.books.len() > (index.book_ids.len() / 8).max(Self::MIN_REBUILD) {
            return Ok(None);
        }
        let mut values = Vec::new();
        let mut languages = None;
        for field in VALUE_FIELDS {
            let ids: Vec<i32> = changes
                .values
                .iter()
                .filter(|(changed, _)| *changed == field)
                .map(|(_, id)| *id)
                .collect();
            if ids.is_empty() {
                continue;
            }
            if field == BookListField::Languages {
                // Language links name a row; the index knows codes. A code
                // that went away may leave books on another: rebuild.
                let list = library.field_value_list(field)?;
                let index = index.field(field);
                let keys: std::collections::HashSet<FieldValueId> = list
                    .iter()
                    .map(|value| lookup_key(field, &value.id))
                    .collect();
                if index.lookup.keys().any(|key| !keys.contains(key)) {
                    return Ok(None);
                }
                languages = Some(list);
            } else {
                let rows = library.field_values_by_id(field, &ids)?;
                values.push((field, ids, rows));
            }
        }
        let books: Vec<i32> = changes.books.iter().map(|id| id.as_i32()).collect();
        let links = library.book_links_for(&changes.books)?;
        let last = index.book_ids.last().copied().unwrap_or(i32::MIN);
        let mut new_ids = links
            .books
            .iter()
            .map(|book| book.id.as_i32())
            .filter(|id| index.book_ids.binary_search(id).is_err());
        if new_ids.any(|id| id < last) {
            return Ok(None);
        }
        Ok(Some(Self {
            token: changes.token,
            books,
            links,
            values,
            languages,
        }))
    }
}

/// The books a query matched, from [`FilterIndex::matching`].
#[derive(Clone, Debug)]
pub struct MatchedBooks(Bits);

impl MatchedBooks {
    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// How many books matched.
    pub fn len(&self) -> usize {
        self.0.len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use libcalibre::{BookAdd, BookUpdate};

    #[test]
    fn unshared_delta_patches_the_cached_allocation_in_place() {
        let directory = tempfile::tempdir().unwrap();
        let mut library = Library::create_library_at(directory.path()).unwrap();
        let id = library
            .add_book(BookAdd {
                title: "Patch Me".into(),
                author_names: vec!["Author".into()],
                tags: Some(vec!["before".into()]),
                series: None,
                series_index: None,
                publisher: None,
                publication_date: None,
                rating: None,
                description: None,
                identifiers: HashMap::new(),
                language: None,
                file_paths: Vec::new(),
            })
            .unwrap()
            .id;
        let cache = FilterValueCache::new();
        let first = cache.index(&mut library).unwrap();
        drop(first);
        let pointer = {
            let slot = cache.slot.read().unwrap();
            Arc::as_ptr(&slot.as_ref().unwrap().index) as usize
        };
        library
            .update_book(
                id,
                BookUpdate {
                    tags: Some(vec!["after".into()]),
                    ..BookUpdate::default()
                },
            )
            .unwrap();
        let patched = cache.index(&mut library).unwrap();
        assert_eq!(cache.refreshes().deltas, 1);
        let after = {
            let slot = cache.slot.read().unwrap();
            Arc::as_ptr(&slot.as_ref().unwrap().index) as usize
        };
        assert_eq!(pointer, after, "unshared delta cloned the index");
        assert_eq!(
            patched
                .values(
                    &BookQuery::default(),
                    BookListField::Tags,
                    Some("after"),
                    None
                )
                .unwrap()
                .values
                .len(),
            1
        );
    }
}
