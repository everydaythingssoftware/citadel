//! Desktop shelf commands, backed by the local user's shelves in `citadel.db`
//! (ADR 0024).
use citadel_core::{
    contracts::{LegacyShelf, LegacyShelfImportReport, NewShelf, Shelf, ShelfUpdate},
    shelves::ShelfService,
};

use crate::account::LocalAccount;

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
