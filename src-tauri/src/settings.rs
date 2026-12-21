//! Desktop app settings kept in `citadel.db`, with a one-time import from
//! the old `settings.json` plugin store.
use std::{io::ErrorKind, path::Path};

use citadel_core::store::CitadelStore;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};
use tauri_specta::Event;

use crate::account::LocalAccount;

const LEGACY_SETTINGS_FILE: &str = "settings.json";

/// One persisted setting changed; every window mirrors it.
#[derive(Clone, Debug, Deserialize, Serialize, specta::Type, tauri_specta::Event)]
#[serde(rename_all = "camelCase")]
pub struct SettingsChanged {
    pub key: String,
    pub value_json: String,
}

fn import_legacy_settings(store: &CitadelStore, path: &Path) -> Result<bool, String> {
    if store.has_settings().map_err(|error| error.to_string())? {
        return Ok(false);
    }
    let raw = match std::fs::read_to_string(path) {
        Ok(raw) => raw,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(false),
        Err(error) => return Err(format!("Could not read {}: {error}", path.display())),
    };
    let parsed: serde_json::Value = serde_json::from_str(&raw)
        .map_err(|error| format!("Could not parse {}: {error}", path.display()))?;
    let object = parsed
        .as_object()
        .ok_or_else(|| format!("{} does not contain a settings object", path.display()))?;
    let entries: Vec<(String, String)> = object
        .iter()
        .map(|(key, value)| (key.clone(), value.to_string()))
        .collect();
    store
        .set_settings(&entries)
        .map_err(|error| error.to_string())?;
    match std::fs::remove_file(path) {
        Ok(()) => {}
        Err(error) if error.kind() == ErrorKind::NotFound => {}
        Err(error) => return Err(format!("Could not remove {}: {error}", path.display())),
    }
    Ok(true)
}

#[tauri::command]
#[specta::specta]
pub fn clb_cmd_import_legacy_settings(
    app: AppHandle,
    account: State<'_, LocalAccount>,
) -> Result<bool, String> {
    let directory = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    import_legacy_settings(account.store(), &directory.join(LEGACY_SETTINGS_FILE))
}

#[tauri::command]
#[specta::specta]
pub fn clb_query_setting(
    account: State<'_, LocalAccount>,
    key: String,
) -> Result<Option<String>, String> {
    account
        .store()
        .setting(&key)
        .map_err(|error| error.to_string())
}

#[tauri::command]
#[specta::specta]
pub fn clb_cmd_set_setting(
    handle: AppHandle,
    account: State<'_, LocalAccount>,
    key: String,
    value_json: String,
) -> Result<(), String> {
    serde_json::from_str::<serde_json::Value>(&value_json)
        .map_err(|error| format!("Invalid setting value: {error}"))?;
    account
        .store()
        .set_setting(&key, &value_json)
        .map_err(|error| error.to_string())?;
    SettingsChanged { key, value_json }
        .emit(&handle)
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn store(directory: &TempDir) -> CitadelStore {
        CitadelStore::open(&directory.path().join("citadel.db")).unwrap()
    }

    #[test]
    fn imports_legacy_settings_and_removes_the_file() {
        let directory = tempfile::tempdir().unwrap();
        let store = store(&directory);
        let legacy = directory.path().join(LEGACY_SETTINGS_FILE);
        std::fs::write(
            &legacy,
            r#"{"theme":"dark","sharing":{"port":9028,"target":"localNetworks"},"hiddenUpdateVersion":null}"#,
        )
        .unwrap();

        assert!(import_legacy_settings(&store, &legacy).unwrap());
        assert_eq!(store.setting("theme").unwrap().as_deref(), Some("\"dark\""));
        assert_eq!(
            store.setting("sharing").unwrap().as_deref(),
            Some(r#"{"port":9028,"target":"localNetworks"}"#)
        );
        assert_eq!(
            store.setting("hiddenUpdateVersion").unwrap().as_deref(),
            Some("null")
        );
        assert!(!legacy.exists());
        assert!(!import_legacy_settings(&store, &legacy).unwrap());
    }

    #[test]
    fn existing_settings_are_never_overwritten() {
        let directory = tempfile::tempdir().unwrap();
        let store = store(&directory);
        store.set_setting("theme", "\"light\"").unwrap();
        let legacy = directory.path().join(LEGACY_SETTINGS_FILE);
        std::fs::write(&legacy, r#"{"theme":"dark","startFullscreen":true}"#).unwrap();

        assert!(!import_legacy_settings(&store, &legacy).unwrap());
        assert_eq!(
            store.setting("theme").unwrap().as_deref(),
            Some("\"light\"")
        );
        assert_eq!(store.setting("startFullscreen").unwrap(), None);
        assert!(legacy.exists());
    }

    #[test]
    fn invalid_legacy_settings_change_nothing_and_keep_the_file() {
        let directory = tempfile::tempdir().unwrap();
        let store = store(&directory);
        let legacy = directory.path().join(LEGACY_SETTINGS_FILE);
        std::fs::write(&legacy, "{not json").unwrap();

        assert!(import_legacy_settings(&store, &legacy).is_err());
        assert!(!store.has_settings().unwrap());
        assert!(legacy.exists());

        std::fs::write(&legacy, "[]").unwrap();
        assert!(import_legacy_settings(&store, &legacy).is_err());
        assert!(!store.has_settings().unwrap());
        assert!(legacy.exists());
    }

    #[test]
    fn missing_legacy_file_is_a_no_op() {
        let directory = tempfile::tempdir().unwrap();
        let store = store(&directory);
        let legacy = directory.path().join(LEGACY_SETTINGS_FILE);

        assert!(!import_legacy_settings(&store, &legacy).unwrap());
        assert!(!store.has_settings().unwrap());
    }
}
