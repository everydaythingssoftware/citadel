//! The macOS menu bar: Citadel · Library · Edit · Book · View · Go · Window ·
//! Help. Items that change with the library window's state are kept here
//! and updated from [`MenuView`]s.

use tauri::{
    menu::{AboutMetadataBuilder, CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu},
    AppHandle, Runtime,
};

use super::model::{
    menu_changes, GoDestination, ItemView, MenuCommand, MenuSortOrder, MenuView,
    LIBRARY_SHELF_ITEMS, MENU_ACCELERATORS, RESTART_TO_UPDATE_LABEL,
};

pub const MENU_ID_SETTINGS: &str = "settings";
pub const MENU_ID_RESTART_TO_UPDATE: &str = "restart-to-update";
pub const MENU_ID_CHECK_FOR_UPDATES: &str = "check-for-updates";
pub const MENU_ID_HELP: &str = "help";
pub const FILE_MANAGER_NAME: &str = "Finder";

/// Below About and Check for Updates….
const RESTART_POSITION: usize = 2;

/// Below Undo, Redo, a separator, Cut, Copy and Paste.
const SELECT_ALL_POSITION: usize = 6;

struct BookItems<R: Runtime> {
    show_details: MenuItem<R>,
    open: MenuItem<R>,
    edit: MenuItem<R>,
    mark_finished: MenuItem<R>,
    show_in_file_manager: MenuItem<R>,
    delete: MenuItem<R>,
}

struct ShelfItems<R: Runtime> {
    update: MenuItem<R>,
    save_as_new: MenuItem<R>,
}

pub struct MenuBar<R: Runtime> {
    app: AppHandle<R>,
    app_menu: Submenu<R>,
    restart: MenuItem<R>,
    edit_menu: Submenu<R>,
    native_undo: PredefinedMenuItem<R>,
    native_redo: PredefinedMenuItem<R>,
    app_undo: MenuItem<R>,
    app_redo: MenuItem<R>,
    native_select_all: PredefinedMenuItem<R>,
    app_select_all: MenuItem<R>,
    switch_library: Submenu<R>,
    book: BookItems<R>,
    shelf: ShelfItems<R>,
    sidebar: MenuItem<R>,
    unread_only: CheckMenuItem<R>,
    sort: Vec<(MenuSortOrder, CheckMenuItem<R>)>,
    view_as_grid: CheckMenuItem<R>,
    view_as_list: CheckMenuItem<R>,
}

fn command_item<R: Runtime>(
    app: &AppHandle<R>,
    command: MenuCommand,
    label: &str,
) -> tauri::Result<MenuItem<R>> {
    let accelerator = command.accelerator();
    MenuItem::with_id(app, command.menu_id(), label, true, accelerator)
}

fn set_item<R: Runtime>(item: &MenuItem<R>, view: &ItemView) -> tauri::Result<()> {
    item.set_text(&view.label)?;
    item.set_enabled(view.enabled)
}

pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<(Menu<R>, MenuBar<R>)> {
    let app_name = app.package_info().name.clone();
    let separator = || PredefinedMenuItem::separator(app);

    let about_metadata = AboutMetadataBuilder::new()
        .name(Some(app_name.clone()))
        .version(Some(app.package_info().version.to_string()))
        .build();
    let restart = MenuItem::with_id(
        app,
        MENU_ID_RESTART_TO_UPDATE,
        RESTART_TO_UPDATE_LABEL,
        true,
        None::<&str>,
    )?;
    let app_menu = Submenu::with_items(
        app,
        &app_name,
        true,
        &[
            &PredefinedMenuItem::about(
                app,
                Some(&format!("About {app_name}")),
                Some(about_metadata),
            )?,
            &MenuItem::with_id(
                app,
                MENU_ID_CHECK_FOR_UPDATES,
                "Check for Updates…",
                true,
                None::<&str>,
            )?,
            &separator()?,
            &MenuItem::with_id(
                app,
                MENU_ID_SETTINGS,
                "Settings…",
                true,
                Some(MENU_ACCELERATORS.settings),
            )?,
            &separator()?,
            &PredefinedMenuItem::services(app, None)?,
            &separator()?,
            &PredefinedMenuItem::hide(app, Some(&format!("Hide {app_name}")))?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::show_all(app, None)?,
            &separator()?,
            &PredefinedMenuItem::quit(app, Some(&format!("Quit {app_name}")))?,
        ],
    )?;

    let switch_library = Submenu::new(app, "Switch Library", false)?;
    let [(new_command, new_label), (update_command, update_label), (save_command, save_label)] =
        LIBRARY_SHELF_ITEMS;
    let new_shelf = command_item(app, new_command, new_label)?;
    let shelf = ShelfItems {
        update: command_item(app, update_command, update_label)?,
        save_as_new: command_item(app, save_command, save_label)?,
    };
    let library_menu = Submenu::with_items(
        app,
        "Library",
        true,
        &[
            &command_item(app, MenuCommand::AddBook, "Add Book…")?,
            &new_shelf,
            &shelf.update,
            &shelf.save_as_new,
            &command_item(app, MenuCommand::AddLibrary, "Add Library…")?,
            &separator()?,
            &switch_library,
            &command_item(
                app,
                MenuCommand::ShowLibraryInFileManager,
                &format!("Show Library in {FILE_MANAGER_NAME}"),
            )?,
            &separator()?,
            &PredefinedMenuItem::close_window(app, None)?,
        ],
    )?;

    // Undo/Redo are the native responder-chain items while a text field has
    // the keyboard, so ⌘Z keeps undoing typing there; otherwise they swap for
    // items that send `undo`/`redo` to the app's undo history, named after
    // its top entry and disabled when it is empty.
    let native_undo = PredefinedMenuItem::undo(app, None)?;
    let native_redo = PredefinedMenuItem::redo(app, None)?;
    let app_undo = command_item(app, MenuCommand::Undo, "Undo")?;
    let app_redo = command_item(app, MenuCommand::Redo, "Redo")?;
    let native_select_all = PredefinedMenuItem::select_all(app, None)?;
    let app_select_all = command_item(app, MenuCommand::SelectAll, "Select All")?;
    let edit_menu = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &native_undo,
            &native_redo,
            &separator()?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &native_select_all,
            &separator()?,
            &command_item(app, MenuCommand::Find, "Find")?,
        ],
    )?;

    let book = BookItems {
        show_details: command_item(app, MenuCommand::BookShowDetails, "Show Details")?,
        open: command_item(app, MenuCommand::BookOpen, "Open")?,
        edit: command_item(app, MenuCommand::BookEdit, "Edit…")?,
        mark_finished: command_item(app, MenuCommand::BookMarkFinished, "Mark as Finished")?,
        show_in_file_manager: command_item(
            app,
            MenuCommand::BookShowInFileManager,
            &format!("Show in {FILE_MANAGER_NAME}"),
        )?,
        delete: command_item(app, MenuCommand::BookDelete, "Delete…")?,
    };
    let book_menu = Submenu::with_items(
        app,
        "Book",
        true,
        &[
            &book.show_details,
            &book.open,
            &book.edit,
            &separator()?,
            &book.mark_finished,
            &separator()?,
            &book.show_in_file_manager,
            &separator()?,
            &book.delete,
        ],
    )?;

    let view_as = |command: MenuCommand, label: &str| {
        let accelerator = command.accelerator();
        CheckMenuItem::with_id(app, command.menu_id(), label, true, false, accelerator)
    };
    let view_as_grid = view_as(MenuCommand::ViewAsGrid, "as Grid")?;
    let view_as_list = view_as(MenuCommand::ViewAsList, "as List")?;
    let sidebar = command_item(app, MenuCommand::ToggleSidebar, "Hide Sidebar")?;
    let sort = MenuSortOrder::ALL
        .iter()
        .map(|order| {
            CheckMenuItem::with_id(
                app,
                MenuCommand::Sort(*order).menu_id(),
                order.label(),
                true,
                false,
                None::<&str>,
            )
            .map(|item| (*order, item))
        })
        .collect::<tauri::Result<Vec<_>>>()?;
    let sort_menu = Submenu::new(app, "Sort By", true)?;
    for (_, item) in &sort {
        sort_menu.append(item)?;
    }
    let unread_only = CheckMenuItem::with_id(
        app,
        MenuCommand::ToggleUnreadOnly.menu_id(),
        "Unread Only",
        true,
        false,
        None::<&str>,
    )?;
    let view_menu = Submenu::with_items(
        app,
        "View",
        true,
        &[
            &view_as_grid,
            &view_as_list,
            &separator()?,
            &sidebar,
            &separator()?,
            &sort_menu,
            &unread_only,
            &separator()?,
            &PredefinedMenuItem::fullscreen(app, None)?,
        ],
    )?;

    let go_menu = Submenu::with_items(
        app,
        "Go",
        true,
        &[
            &command_item(app, MenuCommand::Go(GoDestination::AllBooks), "All Books")?,
            &command_item(app, MenuCommand::Go(GoDestination::Authors), "Authors")?,
            &command_item(app, MenuCommand::Go(GoDestination::Series), "Series")?,
            &command_item(app, MenuCommand::Go(GoDestination::Tags), "Tags")?,
            &command_item(
                app,
                MenuCommand::Go(GoDestination::Publishers),
                "Publishers",
            )?,
            &separator()?,
            &command_item(app, MenuCommand::GoBack, "Back")?,
            &command_item(app, MenuCommand::GoForward, "Forward")?,
        ],
    )?;

    let window_menu = Submenu::with_items(
        app,
        "Window",
        true,
        &[
            &PredefinedMenuItem::minimize(app, None)?,
            &PredefinedMenuItem::maximize(app, None)?,
            &separator()?,
            &PredefinedMenuItem::bring_all_to_front(app, None)?,
        ],
    )?;
    window_menu.set_as_windows_menu_for_nsapp()?;

    let help_menu = Submenu::with_items(
        app,
        "Help",
        true,
        &[&MenuItem::with_id(
            app,
            MENU_ID_HELP,
            format!("{app_name} Help"),
            true,
            None::<&str>,
        )?],
    )?;
    help_menu.set_as_help_menu_for_nsapp()?;

    let menu = Menu::with_items(
        app,
        &[
            &app_menu,
            &library_menu,
            &edit_menu,
            &book_menu,
            &view_menu,
            &go_menu,
            &window_menu,
            &help_menu,
        ],
    )?;

    Ok((
        menu,
        MenuBar {
            app: app.clone(),
            app_menu,
            restart,
            edit_menu,
            native_undo,
            native_redo,
            app_undo,
            app_redo,
            native_select_all,
            app_select_all,
            switch_library,
            book,
            shelf,
            sidebar,
            unread_only,
            sort,
            view_as_grid,
            view_as_list,
        },
    ))
}

impl<R: Runtime> MenuBar<R> {
    /// Brings the menu bar from `previous` (what it shows now; `None` right
    /// after [`build`]) to `next`.
    pub fn apply(&self, previous: Option<&MenuView>, next: &MenuView) -> tauri::Result<()> {
        let changes = menu_changes(previous, next);
        if changes.book {
            let (items, views) = (&self.book, &next.book);
            set_item(&items.show_details, &views.show_details)?;
            set_item(&items.open, &views.open)?;
            set_item(&items.edit, &views.edit)?;
            set_item(&items.mark_finished, &views.mark_finished)?;
            set_item(&items.show_in_file_manager, &views.show_in_file_manager)?;
            set_item(&items.delete, &views.delete)?;
        }
        if changes.shelf {
            set_item(&self.shelf.update, &next.shelf.update)?;
            set_item(&self.shelf.save_as_new, &next.shelf.save_as_new)?;
        }
        if changes.sidebar {
            self.sidebar.set_text(next.sidebar_label)?;
        }
        if changes.libraries {
            self.rebuild_libraries(next)?;
        }
        if changes.unread_only || changes.sort_order || changes.list_view {
            self.set_checks(next)?;
        }

        let restart_shown = previous.is_some_and(|view| view.restart_to_update);
        if next.restart_to_update != restart_shown {
            if next.restart_to_update {
                self.app_menu.insert(&self.restart, RESTART_POSITION)?;
            } else {
                self.app_menu.remove(&self.restart)?;
            }
        }

        let app_undo_shown = previous.is_some_and(|view| view.undo.is_some());
        if next.undo.is_some() != app_undo_shown {
            if next.undo.is_some() {
                self.edit_menu.remove(&self.native_undo)?;
                self.edit_menu.remove(&self.native_redo)?;
                self.edit_menu.insert(&self.app_undo, 0)?;
                self.edit_menu.insert(&self.app_redo, 1)?;
            } else {
                self.edit_menu.remove(&self.app_undo)?;
                self.edit_menu.remove(&self.app_redo)?;
                self.edit_menu.insert(&self.native_undo, 0)?;
                self.edit_menu.insert(&self.native_redo, 1)?;
            }
        }
        if changes.undo {
            if let Some(undo) = &next.undo {
                set_item(&self.app_undo, &undo.undo)?;
                set_item(&self.app_redo, &undo.redo)?;
            }
        }

        let app_select_all_shown = previous.is_some_and(|view| view.select_all_books);
        if next.select_all_books != app_select_all_shown {
            if next.select_all_books {
                self.edit_menu.remove(&self.native_select_all)?;
                self.edit_menu
                    .insert(&self.app_select_all, SELECT_ALL_POSITION)?;
            } else {
                self.edit_menu.remove(&self.app_select_all)?;
                self.edit_menu
                    .insert(&self.native_select_all, SELECT_ALL_POSITION)?;
            }
        }
        Ok(())
    }

    /// Check items flip themselves when clicked; the frontend's state, not
    /// the click, decides what they show.
    pub fn set_checks(&self, view: &MenuView) -> tauri::Result<()> {
        self.unread_only.set_checked(view.unread_only)?;
        self.view_as_grid.set_checked(!view.list_view)?;
        self.view_as_list.set_checked(view.list_view)?;
        for (order, item) in &self.sort {
            item.set_checked(*order == view.sort_order)?;
        }
        for item in self.switch_library.items()? {
            if let Some(check) = item.as_check_menuitem() {
                let active = view.libraries.iter().any(|library| {
                    library.active
                        && MenuCommand::SwitchLibrary(library.id.clone()).menu_id()
                            == check.id().as_ref()
                });
                check.set_checked(active)?;
            }
        }
        Ok(())
    }

    fn rebuild_libraries(&self, view: &MenuView) -> tauri::Result<()> {
        for item in self.switch_library.items()? {
            self.switch_library.remove(&item)?;
        }
        for library in &view.libraries {
            let item = CheckMenuItem::with_id(
                &self.app,
                MenuCommand::SwitchLibrary(library.id.clone()).menu_id(),
                &library.name,
                true,
                library.active,
                None::<&str>,
            )?;
            self.switch_library.append(&item)?;
        }
        self.switch_library.set_enabled(!view.libraries.is_empty())
    }
}
