//! Desktop shelf commands, backed by the local user's shelves in `citadel.db`
//! (ADR 0024).
use std::sync::Arc;

use citadel_core::{
    contracts::{
        BookShelfPlacement, Feed, LegacyShelf, LegacyShelfImportReport, NewShelf,
        PreparedSourceFeed, Shelf, ShelfSourceStatus, ShelfUpdate, SourceConnection, SourceId,
        SourceSnapshot,
    },
    shelves::ShelfService,
    sources::{unix_now, SourceService},
};
use citadel_metadata::MetadataClient;

use crate::account::LocalAccount;
use crate::state::CitadelState;

fn user_id(account: &LocalAccount) -> Result<String, String> {
    account.user().map(|user| user.id)
}

#[tauri::command]
#[specta::specta]
pub fn clb_query_shelves(
    account: tauri::State<'_, LocalAccount>,
    library_id: String,
) -> Result<Vec<Shelf>, String> {
    let user_id = user_id(&account)?;
    ShelfService::new(account.store())
        .list_shelves(&user_id, &library_id)
        .map_err(|error| error.to_string())
}

#[tauri::command]
#[specta::specta]
pub fn clb_query_book_shelves(
    account: tauri::State<'_, LocalAccount>,
    library_id: String,
    book_id: String,
) -> Result<Vec<BookShelfPlacement>, String> {
    let user_id = user_id(&account)?;
    ShelfService::new(account.store())
        .book_shelves(&user_id, &library_id, &book_id)
        .map_err(|error| error.to_string())
}

#[tauri::command]
#[specta::specta]
pub fn clb_cmd_create_shelf(
    account: tauri::State<'_, LocalAccount>,
    library_id: String,
    shelf: NewShelf,
) -> Result<Shelf, String> {
    let user_id = user_id(&account)?;
    ShelfService::new(account.store())
        .create_shelf(&user_id, &library_id, shelf)
        .map_err(|error| error.to_string())
}

#[tauri::command]
#[specta::specta]
pub fn clb_cmd_update_shelf(
    account: tauri::State<'_, LocalAccount>,
    shelf_id: String,
    update: ShelfUpdate,
) -> Result<Shelf, String> {
    let user_id = user_id(&account)?;
    ShelfService::new(account.store())
        .update_shelf(&user_id, &shelf_id, update)
        .map_err(|error| error.to_string())
}

#[tauri::command]
#[specta::specta]
pub fn clb_cmd_ensure_default_shelf(
    account: tauri::State<'_, LocalAccount>,
    library_id: String,
    shelf: NewShelf,
) -> Result<Option<Shelf>, String> {
    let user_id = user_id(&account)?;
    ShelfService::new(account.store())
        .ensure_default_shelf(&user_id, &library_id, shelf)
        .map_err(|error| error.to_string())
}

#[tauri::command]
#[specta::specta]
pub fn clb_cmd_rename_shelf(
    account: tauri::State<'_, LocalAccount>,
    shelf_id: String,
    name: String,
) -> Result<Shelf, String> {
    let user_id = user_id(&account)?;
    ShelfService::new(account.store())
        .rename_shelf(&user_id, &shelf_id, &name)
        .map_err(|error| error.to_string())
}

#[tauri::command]
#[specta::specta]
pub fn clb_cmd_delete_shelf(
    account: tauri::State<'_, LocalAccount>,
    shelf_id: String,
) -> Result<(), String> {
    let user_id = user_id(&account)?;
    ShelfService::new(account.store())
        .delete_shelf(&user_id, &shelf_id)
        .map_err(|error| error.to_string())
}

#[tauri::command]
#[specta::specta]
pub fn clb_cmd_reorder_shelves(
    account: tauri::State<'_, LocalAccount>,
    library_id: String,
    ordered_ids: Vec<String>,
) -> Result<(), String> {
    let user_id = user_id(&account)?;
    ShelfService::new(account.store())
        .reorder_shelves(&user_id, &library_id, &ordered_ids)
        .map_err(|error| error.to_string())
}

#[tauri::command]
#[specta::specta]
pub fn clb_cmd_import_legacy_shelves(
    account: tauri::State<'_, LocalAccount>,
    entries: Vec<LegacyShelf>,
) -> Result<LegacyShelfImportReport, String> {
    let user_id = user_id(&account)?;
    ShelfService::new(account.store())
        .import_legacy_shelves(&user_id, entries)
        .map_err(|error| error.to_string())
}

#[tauri::command]
#[specta::specta]
pub fn clb_query_source_connections(
    account: tauri::State<'_, LocalAccount>,
    metadata: tauri::State<'_, Arc<MetadataClient>>,
) -> Result<Vec<SourceConnection>, String> {
    let user_id = user_id(&account)?;
    let vault = account.vault();
    SourceService::new(account.store(), vault.as_ref(), &**metadata)
        .list_connections(&user_id)
        .map_err(|error| error.to_string())
}

#[tauri::command]
#[specta::specta]
pub async fn clb_query_source_feeds(
    account: tauri::State<'_, LocalAccount>,
    metadata: tauri::State<'_, Arc<MetadataClient>>,
    source: SourceId,
) -> Result<Vec<Feed>, String> {
    let user_id = user_id(&account)?;
    let vault = account.vault();
    SourceService::new(account.store(), vault.as_ref(), &**metadata)
        .list_feeds(&user_id, &source.0)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
#[specta::specta]
pub async fn clb_cmd_add_shelf_source(
    account: tauri::State<'_, LocalAccount>,
    metadata: tauri::State<'_, Arc<MetadataClient>>,
    shelf_id: String,
    source: SourceId,
    feed_id: String,
) -> Result<ShelfSourceStatus, String> {
    let user_id = user_id(&account)?;
    let vault = account.vault();
    SourceService::new(account.store(), vault.as_ref(), &**metadata)
        .add_shelf_source(&user_id, &shelf_id, &source.0, &feed_id, unix_now())
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
#[specta::specta]
pub fn clb_cmd_copy_shelf_sources(
    account: tauri::State<'_, LocalAccount>,
    metadata: tauri::State<'_, Arc<MetadataClient>>,
    from_shelf_id: String,
    to_shelf_id: String,
) -> Result<Vec<ShelfSourceStatus>, String> {
    let user_id = user_id(&account)?;
    let vault = account.vault();
    SourceService::new(account.store(), vault.as_ref(), &**metadata)
        .copy_shelf_sources(&user_id, &from_shelf_id, &to_shelf_id, unix_now())
        .map_err(|error| error.to_string())
}

#[tauri::command]
#[specta::specta]
pub fn clb_cmd_remove_shelf_source(
    account: tauri::State<'_, LocalAccount>,
    metadata: tauri::State<'_, Arc<MetadataClient>>,
    shelf_id: String,
    source: SourceId,
    feed_id: String,
) -> Result<(), String> {
    let user_id = user_id(&account)?;
    let vault = account.vault();
    SourceService::new(account.store(), vault.as_ref(), &**metadata)
        .remove_shelf_source(&user_id, &shelf_id, &source.0, &feed_id)
        .map_err(|error| error.to_string())
}

#[tauri::command]
#[specta::specta]
pub async fn clb_cmd_prepare_source_feed(
    state: tauri::State<'_, CitadelState>,
    account: tauri::State<'_, LocalAccount>,
    metadata: tauri::State<'_, Arc<MetadataClient>>,
    source: SourceId,
    feed_id: String,
) -> Result<PreparedSourceFeed, String> {
    let user_id = user_id(&account)?;
    let library_id = state
        .active_library_id()
        .map_err(|error| error.to_string())?;
    let vault = account.vault();
    SourceService::new(account.store(), vault.as_ref(), &**metadata)
        .prepare_feed(&user_id, &library_id, &source.0, &feed_id, unix_now())
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
#[specta::specta]
pub async fn clb_cmd_refresh_shelf_source(
    account: tauri::State<'_, LocalAccount>,
    metadata: tauri::State<'_, Arc<MetadataClient>>,
    source: SourceId,
    feed_id: String,
) -> Result<SourceSnapshot, String> {
    let user_id = user_id(&account)?;
    let vault = account.vault();
    SourceService::new(account.store(), vault.as_ref(), &**metadata)
        .refresh(&user_id, &source.0, &feed_id, unix_now())
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
#[specta::specta]
pub fn clb_query_shelf_sources(
    account: tauri::State<'_, LocalAccount>,
    metadata: tauri::State<'_, Arc<MetadataClient>>,
    shelf_id: String,
) -> Result<Vec<ShelfSourceStatus>, String> {
    let user_id = user_id(&account)?;
    let vault = account.vault();
    SourceService::new(account.store(), vault.as_ref(), &**metadata)
        .shelf_source_status(&user_id, &shelf_id)
        .map_err(|error| error.to_string())
}
