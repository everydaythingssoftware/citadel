// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::sync::{
    atomic::{AtomicU8, Ordering},
    Arc,
};

#[cfg(debug_assertions)]
use specta_typescript::Typescript;
use tauri::Manager;
use tauri_specta::{collect_commands, collect_events, Builder};

mod account;
mod app_updates;
mod drag_image;
pub mod libs {
    pub mod cover_thumbs;
    pub mod pdf_cover;
}
mod library;
mod menu;
mod metadata;
mod native_files;
mod opds;
mod recovery;
mod shelves;
mod state;
mod window;

fn command_builder() -> Builder<tauri::Wry> {
    Builder::<tauri::Wry>::new()
        .constant("MENU_ACCELERATORS", menu::MENU_ACCELERATORS)
        .events(collect_events![
            library::registry::LibrariesChanged,
            app_updates::SoftwareUpdateChanged,
            app_updates::ShowSoftwareUpdate,
            menu::MenuCommandChosen,
            menu::ShowSettingsSources,
            opds::OpdsStatusChanged,
            opds::OpdsDeviceKeyUsed,
        ])
        .commands(collect_commands![
            // Library and initialization commands
            library::init_client,
            // citadel.db recovery at startup (ADR 0009)
            recovery::clb_query_database_problem,
            recovery::clb_query_database_restored,
            recovery::clb_cmd_recover_database,
            library::query::clb_query_is_path_valid_library,
            library::command::clb_cmd_create_library,
            // First-run onboarding: detection-led library setup (CDL-19)
            library::query::clb_query_detect_calibre_library,
            library::query::clb_query_library_stats,
            library::query::clb_query_path_sync_status,
            library::query::clb_query_default_new_library_path,
            library::query::clb_query_inspect_library_folder,
            // Library registry (citadel.db)
            library::registry::clb_query_libraries,
            library::registry::clb_cmd_register_library,
            library::registry::clb_cmd_rename_library,
            library::registry::clb_cmd_remove_library,
            library::registry::clb_cmd_import_legacy_libraries,
            // Shelf commands (citadel.db, ADR 0024)
            shelves::clb_query_shelves,
            shelves::clb_query_book_shelves,
            shelves::clb_cmd_create_shelf,
            shelves::clb_cmd_update_shelf,
            shelves::clb_cmd_ensure_default_shelf,
            shelves::clb_cmd_rename_shelf,
            shelves::clb_cmd_delete_shelf,
            shelves::clb_cmd_reorder_shelves,
            shelves::clb_cmd_import_legacy_shelves,
            // Shelf source commands (ADR 0023, ADR 0024)
            shelves::clb_query_source_connections,
            shelves::clb_query_source_feeds,
            shelves::clb_cmd_add_shelf_source,
            shelves::clb_cmd_copy_shelf_sources,
            shelves::clb_cmd_remove_shelf_source,
            shelves::clb_cmd_prepare_source_feed,
            shelves::clb_cmd_refresh_shelf_source,
            shelves::clb_query_shelf_sources,
            metadata::commands::clb_cmd_import_legacy_provider_key,
            metadata::commands::clb_query_provider_credentials,
            metadata::commands::clb_cmd_save_provider_credential,
            metadata::commands::clb_cmd_delete_provider_credential,
            // Book query commands
            library::query::clb_query_search_books,
            library::query::clb_query_books,
            library::query::clb_query_book_view,
            library::query::clb_query_subject_view,
            library::query::clb_query_book_facets,
            library::query::clb_query_filter_values,
            library::query::clb_query_filter_fields,
            library::query::clb_query_get_book,
            library::query::clb_query_book_matches,
            // Series query commands
            library::query::clb_query_list_series,
            // Tag query commands
            library::query::clb_query_list_tags,
            // Publisher query commands
            library::query::clb_query_list_publishers,
            // Book manipulation commands
            // Adding books by review, like uploads on the web (CDL-54)
            library::staging::clb_query_staged_books,
            library::staging::clb_cmd_stage_book,
            library::staging::clb_cmd_add_staged_book,
            library::staging::clb_cmd_discard_staged_book,
            library::command::clb_cmd_update_book,
            library::command::clb_cmd_upsert_book_identifier,
            library::command::clb_cmd_delete_book_identifier,
            library::command::clb_cmd_set_book_cover_from_metadata,
            library::command::clb_cmd_set_book_cover_from_file,
            library::command::clb_cmd_ensure_cover_thumbnails,
            library::command::clb_cmd_warm_cover_thumbnails,
            library::query::clb_query_list_cover_thumbnails,
            // Custom column commands
            library::query::clb_query_list_custom_columns,
            library::query::clb_query_get_custom_values_for_book,
            library::command::clb_cmd_set_custom_value,
            library::command::clb_cmd_add_book_genres,
            // Author query and manipulation commands
            library::query::clb_query_list_all_authors,
            library::command::clb_cmd_create_authors,
            library::command::clb_cmd_update_author,
            library::command::clb_cmd_delete_author,
            library::command::clb_cmd_delete_books,
            // Metadata-provider commands (Hardcover, LoC, DNB, Open Library)
            metadata::commands::clb_cmd_test_metadata_provider,
            metadata::commands::clb_query_metadata_search,
            metadata::commands::clb_query_metadata_by_isbn,
            metadata::commands::clb_cmd_prefetch_metadata_cover,
            // Software Update (CDL-51)
            app_updates::clb_query_software_update,
            app_updates::clb_cmd_check_for_updates,
            app_updates::clb_cmd_update_later,
            app_updates::clb_cmd_update_now,
            // OPDS sharing commands
            opds::clb_query_opds_device_keys,
            opds::clb_cmd_create_opds_device_key,
            opds::clb_cmd_rotate_opds_device_key,
            opds::clb_cmd_revoke_opds_device_key,
            opds::clb_cmd_rename_opds_user,
            opds::clb_cmd_start_opds,
            opds::clb_cmd_stop_opds,
            opds::clb_cmd_reconfigure_opds,
            opds::clb_query_opds_status,
            // Window commands
            menu::clb_cmd_open_settings,
            menu::clb_cmd_open_settings_sources,
            menu::clb_query_settings_sources_request,
            menu::clb_cmd_open_software_update,
            menu::clb_cmd_set_menu_state,
            // The system's view of book files (CDL-90)
            native_files::clb_query_default_app,
            native_files::clb_query_file_icon,
            native_files::clb_query_drag_image,
            native_files::clb_cmd_quick_look,
        ])
}

fn run_tauri_backend() -> std::io::Result<()> {
    let builder = command_builder();

    #[cfg(debug_assertions)] // <- Only export on non-release builds
    builder
        .export(
            // i64 fields (LibraryStats counts) export as `number`; fine for
            // values far below 2^53, which library counts always are.
            Typescript::default().bigint(specta_typescript::BigIntExportBehavior::Number),
            "../src/bindings.ts",
        )
        .expect("Failed to export typescript bindings");

    let tauri_builder = tauri::Builder::default();

    // WebDriver server for automated e2e testing; debug builds only.
    #[cfg(debug_assertions)]
    let tauri_builder = tauri_builder.plugin(tauri_plugin_webdriver_automation::init());

    let state = state::CitadelState::new();
    let opds_state = state.clone();
    let app = tauri_builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(window::state_plugin())
        .manage(state)
        .manage(menu::MenuController::default())
        .on_window_event(window::handle_window_event)
        .manage(metadata::client())
        .register_asynchronous_uri_scheme_protocol(
            metadata::COVER_SCHEME,
            metadata::serve_cover_preview,
        )
        .invoke_handler(builder.invoke_handler())
        .plugin(tauri_plugin_store::Builder::new().build())
        .setup(move |app| {
            builder.mount_events(app);

            // Before anything that can stop startup: the recovery screen
            // offers "Update Citadel" too.
            app.manage(app_updates::SoftwareUpdates::new(
                app.package_info().version.to_string(),
            ));

            // Books waiting for review show cover previews from the app
            // cache over the asset protocol.
            let staging = library::staging::DesktopStaging::new(
                app.path()
                    .app_cache_dir()?
                    .join(library::staging::COVER_DIR),
            );
            app.asset_protocol_scope()
                .allow_directory(staging.cover_dir(), false)?;
            app.manage(staging);

            // citadel.db lives in app data: the local user, its sharing
            // password and the library list (ADR 0009).
            let account = match recovery::open(&app.path().app_data_dir()?) {
                recovery::Startup::Opened { account, restored } => {
                    if let Some(restored) = restored {
                        app.manage(restored);
                    }
                    account
                }
                recovery::Startup::NeedsRecovery(pending) => {
                    // The window shows the recovery screen instead of the app.
                    app.manage(pending);
                    return Ok(());
                }
            };
            #[cfg(debug_assertions)]
            metadata::seed_fake_hardcover_key(&account);
            let sharing = citadel_opds::OpdsService::with_ephemeral_credentials(
                Arc::new(opds_state.clone()),
                Vec::new(),
                Arc::new(citadel_host::SystemHost),
            );
            opds::sync_credentials(&sharing, &account).map_err(|error| error.message)?;
            let store = account.shared_store();
            let windows = app.handle().clone();
            sharing.on_device_key_used(move |key_id| {
                if let Err(error) = store.touch_device_key(key_id) {
                    log::warn!("could not record device key use: {error}");
                    return;
                }
                let used = opds::OpdsDeviceKeyUsed {
                    key_id: key_id.to_string(),
                };
                if let Err(error) = tauri_specta::Event::emit(&used, &windows) {
                    log::warn!("could not announce a device key's use: {error}");
                }
            });
            opds::broadcast_status_changes(&sharing, app.handle().clone());
            let source_store = account.shared_store();
            let source_vault = account.vault();
            app.manage(account);
            app.manage(sharing);

            let source_client = app
                .state::<Arc<citadel_metadata::MetadataClient>>()
                .inner()
                .clone();
            {
                let store = source_store.clone();
                let vault = source_vault.clone();
                let client = source_client.clone();
                let listener: Arc<dyn Fn() + Send + Sync> = Arc::new(move || {
                    let service =
                        citadel_core::sources::SourceService::new(&store, &vault, &*client);
                    if let Err(error) =
                        service.rematch_changed_libraries(citadel_core::sources::unix_now())
                    {
                        log::warn!("could not re-match shelf sources: {error}");
                    }
                });
                app.state::<state::CitadelState>()
                    .set_library_change_listener(listener);
            }
            tauri::async_runtime::spawn(async move {
                let mut interval = tokio::time::interval(std::time::Duration::from_secs(
                    citadel_core::sources::SCHEDULER_TICK_SECONDS,
                ));
                interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
                loop {
                    interval.tick().await;
                    let now = citadel_core::sources::unix_now();
                    let service = citadel_core::sources::SourceService::new(
                        &source_store,
                        &source_vault,
                        &*source_client,
                    );
                    if let Err(error) = service.rematch_changed_libraries(now) {
                        log::warn!("could not re-match shelf sources: {error}");
                    }
                    if let Err(error) = service.refresh_due(now).await {
                        log::warn!("could not refresh shelf sources: {error}");
                    }
                }
            });

            // The macOS menu bar (Citadel · Library · Edit · Book · View ·
            // Go · Window · Help); Windows and Linux keep none.
            menu::install(app.handle())?;

            if let Some(main_window) = app.get_webview_window(window::MAIN_WINDOW) {
                window::place_main_window(&main_window);
                #[cfg(target_os = "macos")]
                window::apply_glass(&main_window);
                // The library draws Windows' title bar itself: Back, the
                // search box and the caption buttons share one row, as in
                // File Explorer. The recovery screen above keeps the system's.
                #[cfg(target_os = "windows")]
                if let Err(error) = main_window.set_decorations(false) {
                    log::warn!("could not hand the title bar to the app: {error}");
                }
            }

            Ok(())
        })
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_persisted_scope::init())
        .plugin(tauri_plugin_drag::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .build({
            #[allow(unused_mut)]
            let mut context = tauri::generate_context!();
            #[cfg(target_os = "macos")]
            for window in &mut context.config_mut().app.windows {
                if window.label == window::MAIN_WINDOW {
                    window.transparent = true;
                }
            }
            context
        })
        .expect("error while building tauri application");

    const OPDS_EXIT_DEADLINE: std::time::Duration = std::time::Duration::from_secs(5);
    const RUNNING: u8 = 0;
    const STOPPING: u8 = 1;
    const EXITING: u8 = 2;
    let exit_phase = Arc::new(AtomicU8::new(RUNNING));
    app.run(move |app_handle, event| {
        // The Dock icon brings back the library window closed with ⌘W.
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen { .. } = event {
            window::show_main_window(app_handle);
        }
        if let tauri::RunEvent::Exit = event {
            // ⌘Q on macOS reaches Exit without ExitRequested, so sharing
            // hasn't stopped yet; give its downloads a moment to finish.
            if exit_phase.load(Ordering::Acquire) == RUNNING {
                if let Some(opds_service) = app_handle.try_state::<citadel_opds::OpdsService>() {
                    let opds_service = opds_service.inner().clone();
                    tauri::async_runtime::block_on(async move {
                        let _ = tokio::time::timeout(OPDS_EXIT_DEADLINE, opds_service.stop()).await;
                    });
                }
            }
            app_updates::install_pending_at_exit(app_handle);
        }
        if let tauri::RunEvent::ExitRequested { code, api, .. } = event {
            match exit_phase.compare_exchange(
                RUNNING,
                STOPPING,
                Ordering::AcqRel,
                Ordering::Acquire,
            ) {
                Ok(_) => {
                    // Absent when startup stopped to offer database recovery.
                    let Some(opds_service) = app_handle.try_state::<citadel_opds::OpdsService>()
                    else {
                        return;
                    };
                    let opds_service = opds_service.inner().clone();
                    api.prevent_exit();
                    let app_handle = app_handle.clone();
                    let exit_phase = exit_phase.clone();
                    let exit_code = code.unwrap_or(0);
                    tauri::async_runtime::spawn(async move {
                        opds_service.stop().await;
                        exit_phase.store(EXITING, Ordering::Release);
                        app_handle.exit(exit_code);
                    });
                }
                Err(STOPPING) => api.prevent_exit(),
                Err(EXITING) => {}
                Err(_) => unreachable!(),
            }
        }
    });

    Ok(())
}

fn main() -> std::io::Result<()> {
    #[cfg(debug_assertions)]
    if std::env::args().nth(1).as_deref() == Some("--export-bindings") {
        command_builder()
            .export(
                Typescript::default().bigint(specta_typescript::BigIntExportBehavior::Number),
                std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../src/bindings.ts"),
            )
            .map_err(std::io::Error::other)?;
        return Ok(());
    }
    run_tauri_backend()
}

#[cfg(test)]
mod contract_tests {
    #[test]
    fn ipc_bindings_match_committed_contract() {
        let output = tempfile::tempdir().unwrap();
        let path = output.path().join("bindings.ts");
        super::command_builder()
            .export(
                specta_typescript::Typescript::default()
                    .bigint(specta_typescript::BigIntExportBehavior::Number),
                &path,
            )
            .unwrap();
        let committed = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../src/bindings.ts");
        assert_eq!(
            std::fs::read_to_string(path).unwrap(),
            std::fs::read_to_string(committed).unwrap(),
            "Regenerate IPC bindings with cargo run -p citadel-desktop -- --export-bindings"
        );
    }
}
