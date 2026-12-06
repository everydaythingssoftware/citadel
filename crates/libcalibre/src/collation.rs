//! The order of titles and names: the root collation of the Unicode Collation
//! Algorithm, from the CLDR data that ICU4X compiles in. See
//! `docs/adr/0019-unicode-sort-order.md`.

use std::sync::LazyLock;

use icu_collator::options::{CollatorOptions, Strength};
use icu_collator::{CollationKeySink, Collator, CollatorBorrowed};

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

static PRIMARY_COLLATOR: LazyLock<CollatorBorrowed<'static>> = LazyLock::new(|| {
    let mut options = CollatorOptions::default();
    options.strength = Some(Strength::Primary);
    Collator::try_new(Default::default(), options)
        .expect("the compiled data holds the root collation")
});

/// The primary key bytes of each ASCII character, read from ICU4X once. No
/// ASCII character has more than two.
static ASCII_PRIMARIES: LazyLock<[([u8; 2], usize); 128]> = LazyLock::new(|| {
    std::array::from_fn(|byte| {
        let mut key = Vec::new();
        let Ok(()) = PRIMARY_COLLATOR.write_sort_key_utf8_to(&[byte as u8], &mut key);
        let mut bytes = [0; 2];
        bytes[..key.len()].copy_from_slice(&key);
        (bytes, key.len())
    })
});

/// Collects the first 8 bytes of a sort key and then stops ICU4X.
struct PrefixSink {
    bytes: [u8; 8],
    len: usize,
}

struct PrefixFull;

impl CollationKeySink for PrefixSink {
    type Error = PrefixFull;
    type State = ();
    type Output = ();

    fn write(&mut self, _: &mut (), buf: &[u8]) -> Result<(), PrefixFull> {
        for &byte in buf {
            let slot = self.bytes.get_mut(self.len).ok_or(PrefixFull)?;
            *slot = byte;
            self.len += 1;
        }
        Ok(())
    }

    fn finish(&mut self, _: ()) -> Result<(), PrefixFull> {
        Ok(())
    }
}

/// The first 8 bytes of the primary collation key of `text`, zero-padded, as
/// a big-endian integer. Prefixes order like the full keys, except that
/// values whose prefixes are equal need [`compare`] to decide.
///
/// ASCII text is mapped through [`ASCII_PRIMARIES`] instead of ICU4X, which
/// gives the same bytes several times faster.
#[cfg_attr(not(feature = "__internals"), allow(dead_code))]
pub fn primary_prefix(text: &[u8]) -> u64 {
    if !text.is_ascii() {
        let mut sink = PrefixSink {
            bytes: [0; 8],
            len: 0,
        };
        let _ = PRIMARY_COLLATOR.write_sort_key_utf8_to(text, &mut sink);
        return u64::from_be_bytes(sink.bytes);
    }
    let table = &*ASCII_PRIMARIES;
    let mut bytes = [0; 8];
    let mut len = 0;
    for &byte in text {
        let (weights, count) = &table[usize::from(byte)];
        for &weight in &weights[..*count] {
            let Some(slot) = bytes.get_mut(len) else {
                return u64::from_be_bytes(bytes);
            };
            *slot = weight;
            len += 1;
        }
    }
    u64::from_be_bytes(bytes)
}

/// The order of the root collation, the same order as [`collation_key`].
#[cfg_attr(not(feature = "__internals"), allow(dead_code))]
pub fn compare(a: &[u8], b: &[u8]) -> std::cmp::Ordering {
    ROOT_COLLATOR.compare_utf8(a, b)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn icu_prefix(text: &[u8]) -> u64 {
        let mut sink = PrefixSink {
            bytes: [0; 8],
            len: 0,
        };
        let _ = PRIMARY_COLLATOR.write_sort_key_utf8_to(text, &mut sink);
        u64::from_be_bytes(sink.bytes)
    }

    #[test]
    fn ascii_prefix_matches_icu_for_every_string_of_two_characters() {
        for a in 0u8..128 {
            assert_eq!(primary_prefix(&[a]), icu_prefix(&[a]), "{a:#04x}");
            for b in 0u8..128 {
                let text = [a, b];
                assert_eq!(primary_prefix(&text), icu_prefix(&text), "{text:?}");
            }
        }
    }

    #[test]
    fn ascii_prefix_matches_icu_for_random_titles() {
        let mut rng = fastrand::Rng::with_seed(253);
        for _ in 0..100_000 {
            let len = rng.usize(0..24);
            let text: Vec<u8> = (0..len)
                .map(|_| {
                    if rng.u8(..100) < 3 {
                        rng.u8(..32)
                    } else {
                        rng.u8(32..127)
                    }
                })
                .collect();
            assert_eq!(primary_prefix(&text), icu_prefix(&text), "{text:?}");
        }
    }

    #[test]
    fn prefix_then_compare_gives_the_collation_key_order() {
        let titles: [&[u8]; 9] = [
            "Zadig".as_bytes(),
            "Œuvres complètes".as_bytes(),
            "History of Rome, vol. 2".as_bytes(),
            "history of Rome, vol. 1".as_bytes(),
            "Éloge de l'ombre".as_bytes(),
            "À rebours".as_bytes(),
            "Ёлка".as_bytes(),
            "апельсин".as_bytes(),
            b"bad \xff bytes",
        ];
        let mut by_key = titles.to_vec();
        by_key.sort_by_key(|text| collation_key(text));
        let mut by_prefix = titles.to_vec();
        by_prefix.sort_by(|a, b| {
            primary_prefix(a)
                .cmp(&primary_prefix(b))
                .then_with(|| compare(a, b))
        });
        assert_eq!(by_prefix, by_key);
    }
}
