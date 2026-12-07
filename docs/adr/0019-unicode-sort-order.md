# 19. Titles and names sort in the Unicode order

Status: Accepted - 2026-11-30

## Context

libcalibre sorted titles, author sorts, tags, series, publishers and custom column values in SQL with `COLLATE NOCASE`. Calibre's schema declares `books.sort`, `tags.name` and the other name columns with this collation, thus a plain `ORDER BY books.sort` also used it. `NOCASE` folds the case of ASCII letters only, and then compares code points. Thus "Ё" (U+0401) sorted before "А" (U+0410), and lowercase Cyrillic sorted after "Я". Titles that start with "À", "É" or "Œ" sorted after "Z". Issue 253 reports the problem for Russian tags and French titles.

Calibre sorts with the ICU collator of its interface language. Calibre opens the same `metadata.db`. A fix must not change the schema, and must not put anything in it that Calibre cannot run.

## Decision

1. **The order is the root collation of the Unicode Collation Algorithm.** libcalibre uses the CLDR root collation that `icu_collator` compiles in, at tertiary strength. The letters decide the order first, then the accents, then the case. There is no language setting, thus the desktop app, the web app and OPDS show the same order for a library. We rejected a language setting, because it needs a setting, its storage and a UI on the desktop and on the server. We rejected the language of the operating system, because the server and OPDS cannot know one language for all readers.
2. **The order runs only in queries, and never in the schema.** libcalibre registers the Rust function `collation_key` on each connection. The function returns the sort key of a value as a BLOB, and the queries use `ORDER BY collation_key(column)`. A bytewise comparison of two keys gives the order of the collator. No trigger, view or index may call the function, because Calibre does not have it. A test makes sure that no `sqlite_master` row refers to it.
3. **The order uses a sort key function, not a collation.** We rejected a custom SQLite collation, for example `COLLATE UNICODE`. Diesel's collation wrapper calls `std::process::abort()` when a value is not valid UTF-8, and SQLite does not check the UTF-8 of a `TEXT` value. Thus one bad tag name could stop the desktop app or the server. A function gets the raw bytes. `collation_key` reads each bad byte sequence as U+FFFD, thus a bad value sorts and the query does not fail. A NULL value has a NULL key, and it sorts first, as before.
4. **The `id` tie-breaks stay.** Two values with the same key keep the order of their ids, as before.
5. **The sorts in the frontend do not change.** The Authors page and the tag autocomplete sort in the browser with `localeCompare`, which already knows Unicode.

## Consequences

- Text in a script that the root collation covers sorts in the order of its alphabet. The tags "Ё", "АБВ", "Я", "а", "б", "в" sort as "а", "АБВ", "б", "в", "Ё", "Я". The titles sort as "À rebours", "Bel-Ami", "Éloge de l'ombre", "Œuvres complètes", "Zadig". This is true in the desktop app, the web app and OPDS.
- Latin sorts before Greek, and Greek sorts before Cyrillic. Letters that a language puts after "Z" sort with their base letter, for example Swedish "Å", "Ä" and "Ö" with "A" and "O". Spanish "Ñ" sorts with "N".
- Values that differ only in case sort lowercase first, for example "apple" before "Apple". Before the change, `NOCASE` sorted such a pair by the raw name, which put the uppercase value first.
- The Authors page and the tag autocomplete use the language of the browser. For a language with its own rules, for example Swedish, their order can differ from the order of the lists that the server sorts.
- A sorted query cannot use `books_idx`, which is an index on `sort COLLATE NOCASE`. Each sorted query computes one key for each matching row, and then SQLite sorts the rows. Thus the cost grows with the number of matching books. In a library of 12000 books, a page of 100 books by title took 1.3 to 1.9 ms before the change and 9.2 to 17.5 ms after it.
- A cache of keys in the process can remove most of this cost. Decision 2 excludes an index on the keys in `metadata.db`.
- libcalibre depends on `icu_collator` 2 and its compiled CLDR data.
- No key is stored. Thus an update of ICU4X or of CLDR can change the order of some characters, and nothing needs a rebuild.
