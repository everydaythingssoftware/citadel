diesel::table! {
    users (id) {
        id -> Text,
        username -> Text,
        password_hash -> Nullable<Text>,
        created_at -> BigInt,
        role -> Text,
    }
}
diesel::table! {
    external_identities (issuer, subject) {
        issuer -> Text,
        subject -> Text,
        user_id -> Text,
        created_at -> BigInt,
    }
}
diesel::table! {
    sessions (token_hash) {
        token_hash -> Text,
        user_id -> Text,
        created_at -> BigInt,
        expires_at -> BigInt,
    }
}
diesel::table! {
    libraries (id) {
        id -> Text,
        path -> Text,
        display_name -> Text,
        created_at -> BigInt,
        read_only -> Bool,
    }
}
diesel::table! {
    properties (key) {
        key -> Text,
        value -> Text,
    }
}
diesel::table! {
    library_grants (user_id, library_id) {
        user_id -> Text,
        library_id -> Text,
        created_at -> BigInt,
        can_edit -> Bool,
    }
}
diesel::table! {
    provider_credentials (user_id, provider) {
        user_id -> Text,
        provider -> Text,
        key_id -> Text,
        nonce -> Binary,
        ciphertext -> Binary,
        label -> Nullable<Text>,
        created_at -> BigInt,
        verified_at -> Nullable<BigInt>,
    }
}
diesel::table! {
    device_keys (id) {
        id -> Text,
        user_id -> Text,
        name -> Text,
        salt -> Text,
        key_hash -> Text,
        created_at -> BigInt,
        last_used_at -> Nullable<BigInt>,
    }
}
diesel::table! {
    shelves (id) {
        id -> Text,
        user_id -> Text,
        library_id -> Text,
        name -> Text,
        position -> Integer,
        rules_json -> Text,
        query -> Text,
        sort_order -> Text,
        hide_read -> Bool,
        created_at -> BigInt,
        updated_at -> BigInt,
    }
}
diesel::table! {
    shelf_books (shelf_id, book_id) {
        shelf_id -> Text,
        book_id -> Text,
        kind -> Text,
    }
}
diesel::table! {
    shelf_defaults (user_id, library_id) {
        user_id -> Text,
        library_id -> Text,
        created_at -> BigInt,
    }
}
diesel::table! {
    shelf_sources (id) {
        id -> Text,
        shelf_id -> Text,
        source -> Text,
        feed_id -> Text,
        feed_kind -> Text,
        feed_name -> Text,
        feed_web_url -> Nullable<Text>,
        position -> Integer,
        created_at -> BigInt,
    }
}
diesel::table! {
    source_snapshots (id) {
        id -> Integer,
        user_id -> Text,
        source -> Text,
        feed_id -> Text,
        fetched_at -> Nullable<BigInt>,
        last_attempt_at -> BigInt,
        status -> Text,
        error_code -> Nullable<Text>,
        error_message -> Nullable<Text>,
        etag -> Nullable<Text>,
    }
}
diesel::table! {
    snapshot_entries (snapshot_id, entry_id) {
        snapshot_id -> Integer,
        entry_id -> Text,
        title -> Text,
        authors_json -> Text,
        added_at -> Nullable<Text>,
        position -> Nullable<BigInt>,
        web_url -> Nullable<Text>,
    }
}
diesel::table! {
    snapshot_identifiers (snapshot_id, entry_id, kind, value) {
        snapshot_id -> Integer,
        entry_id -> Text,
        kind -> Text,
        value -> Text,
    }
}
diesel::table! {
    source_matches (snapshot_id, library_id, entry_id, book_id) {
        snapshot_id -> Integer,
        library_id -> Text,
        entry_id -> Text,
        book_id -> Text,
        matched_at -> BigInt,
    }
}
diesel::table! {
    source_match_states (snapshot_id, library_id) {
        snapshot_id -> Integer,
        library_id -> Text,
        library_hash -> Text,
        matched_at -> BigInt,
    }
}
diesel::table! {
    source_manual_refreshes (user_id, source, attempted_at) {
        user_id -> Text,
        source -> Text,
        attempted_at -> BigInt,
    }
}
diesel::joinable!(sessions -> users (user_id));
diesel::joinable!(shelf_defaults -> users (user_id));
diesel::joinable!(shelf_defaults -> libraries (library_id));
diesel::joinable!(shelf_sources -> shelves (shelf_id));
diesel::joinable!(source_snapshots -> users (user_id));
diesel::joinable!(snapshot_entries -> source_snapshots (snapshot_id));
diesel::joinable!(source_matches -> source_snapshots (snapshot_id));
diesel::joinable!(source_matches -> libraries (library_id));
diesel::joinable!(source_match_states -> source_snapshots (snapshot_id));
diesel::joinable!(source_match_states -> libraries (library_id));
diesel::joinable!(source_manual_refreshes -> users (user_id));
diesel::joinable!(shelves -> users (user_id));
diesel::joinable!(shelves -> libraries (library_id));
diesel::joinable!(shelf_books -> shelves (shelf_id));
diesel::joinable!(device_keys -> users (user_id));
diesel::joinable!(provider_credentials -> users (user_id));
diesel::joinable!(library_grants -> users (user_id));
diesel::joinable!(library_grants -> libraries (library_id));
diesel::joinable!(external_identities -> users (user_id));
diesel::allow_tables_to_appear_in_same_query!(
    users,
    external_identities,
    sessions,
    device_keys,
    libraries,
    library_grants,
    properties,
    provider_credentials,
    shelves,
    shelf_books,
    shelf_defaults,
    shelf_sources,
    source_snapshots,
    snapshot_entries,
    snapshot_identifiers,
    source_matches,
    source_match_states,
    source_manual_refreshes
);
