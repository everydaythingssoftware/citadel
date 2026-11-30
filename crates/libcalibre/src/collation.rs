//! The order of titles and names: the root collation of the Unicode Collation
//! Algorithm, from the CLDR data that ICU4X compiles in. See
//! `docs/adr/0019-unicode-sort-order.md`.

use std::sync::LazyLock;

use icu_collator::options::CollatorOptions;
use icu_collator::{Collator, CollatorBorrowed};

static ROOT_COLLATOR: LazyLock<CollatorBorrowed<'static>> = LazyLock::new(|| {
    Collator::try_new(Default::default(), CollatorOptions::default())
        .expect("the compiled data holds the root collation")
});

/// The collation key of `text`. A bytewise comparison of two keys gives the
/// order of the root collation: letters first, then accents, then case.
/// Bytes that are not UTF-8 count as U+FFFD, thus each `TEXT` value has a key.
pub(crate) fn collation_key(text: &[u8]) -> Vec<u8> {
    let mut key = Vec::new();
    let Ok(()) = ROOT_COLLATOR.write_sort_key_utf8_to(text, &mut key);
    key
}
