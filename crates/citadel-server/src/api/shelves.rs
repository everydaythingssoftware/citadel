//! A signed-in reader's own shelves in `citadel.db` (ADR 0024). These routes
//! never change the Calibre library, so view-only grants may use them too.
use axum::{
    extract::{rejection::JsonRejection, Extension, Path, State},
    http::StatusCode,
    Json,
};
use citadel_core::{
    contracts::{BookShelfPlacement, NewShelf, Shelf, ShelfOrder, ShelfRename, ShelfUpdate},
    error::LibraryError,
    shelves::ShelfService,
    store::CitadelStore,
};

use super::{session::SignedIn, ApiFailure, ApiState};

async fn blocking<T: Send + 'static>(
    state: &ApiState,
    operation: impl FnOnce(&CitadelStore) -> Result<T, LibraryError> + Send + 'static,
) -> Result<T, ApiFailure> {
    let permit = state
        .work
        .clone()
        .try_acquire_owned()
        .map_err(|_| LibraryError::unavailable())?;
    let accounts = state.access.accounts.clone();
    tokio::task::spawn_blocking(move || {
        let _permit = permit;
        operation(&accounts)
    })
    .await
    .map_err(|_| LibraryError::unavailable())?
    .map_err(ApiFailure::from)
}

fn served_library(state: &ApiState) -> Result<String, ApiFailure> {
    state
        .access
        .served
        .library_id()
        .ok_or_else(|| crate::served::no_library_yet().into())
}

fn body<T>(request: Result<Json<T>, JsonRejection>, what: &str) -> Result<T, ApiFailure> {
    request
        .map(|Json(body)| body)
        .map_err(|_| LibraryError::invalid(format!("Invalid {what} JSON")).into())
}

#[utoipa::path(get, path = "/api/v0/shelves", operation_id = "listShelves",
    description = "The signed-in user's shelves for the served library, in sidebar order.",
    responses((status = 200, body = Vec<Shelf>), (status = 401, body = LibraryError),
        (status = 404, body = LibraryError), (status = 503, body = LibraryError), (status = 500, body = LibraryError)),
    security(("session" = [])))]
pub(super) async fn list(
    State(state): State<ApiState>,
    Extension(SignedIn(user)): Extension<SignedIn>,
) -> Result<Json<Vec<Shelf>>, ApiFailure> {
    let library_id = served_library(&state)?;
    let shelves = blocking(&state, move |accounts| {
        ShelfService::new(accounts).list_shelves(&user.id, &library_id)
    })
    .await?;
    Ok(Json(shelves))
}

#[utoipa::path(post, path = "/api/v0/shelves", operation_id = "createShelf",
    request_body = NewShelf,
    description = "Create a shelf for the signed-in user in the served library. Names are unique per user and library, ignoring case.",
    responses((status = 201, body = Shelf), (status = 400, body = LibraryError),
        (status = 401, body = LibraryError), (status = 404, body = LibraryError),
        (status = 409, body = LibraryError), (status = 503, body = LibraryError), (status = 500, body = LibraryError)),
    security(("session" = [])))]
pub(super) async fn create(
    State(state): State<ApiState>,
    Extension(SignedIn(user)): Extension<SignedIn>,
    request: Result<Json<NewShelf>, JsonRejection>,
) -> Result<(StatusCode, Json<Shelf>), ApiFailure> {
    let shelf = body(request, "shelf")?;
    let library_id = served_library(&state)?;
    let created = blocking(&state, move |accounts| {
        ShelfService::new(accounts).create_shelf(&user.id, &library_id, shelf)
    })
    .await?;
    Ok((StatusCode::CREATED, Json(created)))
}

#[utoipa::path(put, path = "/api/v0/shelves/{shelf_id}", operation_id = "updateShelf",
    params(("shelf_id" = String, Path, description = "Shelf ID")),
    request_body = ShelfUpdate,
    description = "Replace a shelf's name, rules, scalar settings and hand-picked members atomically.",
    responses((status = 200, body = Shelf), (status = 400, body = LibraryError),
        (status = 401, body = LibraryError), (status = 404, body = LibraryError),
        (status = 409, body = LibraryError), (status = 503, body = LibraryError), (status = 500, body = LibraryError)),
    security(("session" = [])))]
pub(super) async fn update(
    State(state): State<ApiState>,
    Extension(SignedIn(user)): Extension<SignedIn>,
    Path(shelf_id): Path<String>,
    request: Result<Json<ShelfUpdate>, JsonRejection>,
) -> Result<Json<Shelf>, ApiFailure> {
    let update = body(request, "shelf update")?;
    let updated = blocking(&state, move |accounts| {
        ShelfService::new(accounts).update_shelf(&user.id, &shelf_id, update)
    })
    .await?;
    Ok(Json(updated))
}

#[utoipa::path(get, path = "/api/v0/shelves/by-book/{book_id}", operation_id = "listBookShelves",
    params(("book_id" = String, Path, description = "Book ID")),
    description = "The signed-in user's shelves holding a book, with the source feed that matched it when one did.",
    responses((status = 200, body = Vec<BookShelfPlacement>), (status = 401, body = LibraryError),
        (status = 404, body = LibraryError), (status = 503, body = LibraryError), (status = 500, body = LibraryError)),
    security(("session" = [])))]
pub(super) async fn book_shelves(
    State(state): State<ApiState>,
    Extension(SignedIn(user)): Extension<SignedIn>,
    Path(book_id): Path<String>,
) -> Result<Json<Vec<BookShelfPlacement>>, ApiFailure> {
    let library_id = served_library(&state)?;
    let shelves = blocking(&state, move |accounts| {
        ShelfService::new(accounts).book_shelves(&user.id, &library_id, &book_id)
    })
    .await?;
    Ok(Json(shelves))
}

#[utoipa::path(post, path = "/api/v0/shelves/default", operation_id = "ensureDefaultShelf",
    request_body = NewShelf,
    description = "Create the default shelf for the signed-in user in the served library once. Returns it when created, or null when shelves already exist or the default was settled.",
    responses((status = 200, body = Option<Shelf>), (status = 400, body = LibraryError),
        (status = 401, body = LibraryError), (status = 404, body = LibraryError),
        (status = 503, body = LibraryError), (status = 500, body = LibraryError)),
    security(("session" = [])))]
pub(super) async fn ensure_default(
    State(state): State<ApiState>,
    Extension(SignedIn(user)): Extension<SignedIn>,
    request: Result<Json<NewShelf>, JsonRejection>,
) -> Result<Json<Option<Shelf>>, ApiFailure> {
    let shelf = body(request, "shelf")?;
    let library_id = served_library(&state)?;
    let created = blocking(&state, move |accounts| {
        ShelfService::new(accounts).ensure_default_shelf(&user.id, &library_id, shelf)
    })
    .await?;
    Ok(Json(created))
}

#[utoipa::path(put, path = "/api/v0/shelves/{shelf_id}/name", operation_id = "renameShelf",
    params(("shelf_id" = String, Path, description = "Shelf ID")),
    request_body = ShelfRename,
    description = "Rename one of the signed-in user's shelves.",
    responses((status = 200, body = Shelf), (status = 400, body = LibraryError),
        (status = 401, body = LibraryError), (status = 404, body = LibraryError),
        (status = 409, body = LibraryError), (status = 503, body = LibraryError), (status = 500, body = LibraryError)),
    security(("session" = [])))]
pub(super) async fn rename(
    State(state): State<ApiState>,
    Extension(SignedIn(user)): Extension<SignedIn>,
    Path(shelf_id): Path<String>,
    request: Result<Json<ShelfRename>, JsonRejection>,
) -> Result<Json<Shelf>, ApiFailure> {
    let rename = body(request, "shelf name")?;
    let renamed = blocking(&state, move |accounts| {
        ShelfService::new(accounts).rename_shelf(&user.id, &shelf_id, &rename.name)
    })
    .await?;
    Ok(Json(renamed))
}

#[utoipa::path(delete, path = "/api/v0/shelves/{shelf_id}", operation_id = "deleteShelf",
    params(("shelf_id" = String, Path, description = "Shelf ID")),
    description = "Delete one of the signed-in user's shelves. Books in the library are untouched.",
    responses((status = 204), (status = 401, body = LibraryError),
        (status = 404, body = LibraryError), (status = 503, body = LibraryError), (status = 500, body = LibraryError)),
    security(("session" = [])))]
pub(super) async fn delete(
    State(state): State<ApiState>,
    Extension(SignedIn(user)): Extension<SignedIn>,
    Path(shelf_id): Path<String>,
) -> Result<StatusCode, ApiFailure> {
    blocking(&state, move |accounts| {
        ShelfService::new(accounts).delete_shelf(&user.id, &shelf_id)
    })
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(put, path = "/api/v0/shelves/order", operation_id = "reorderShelves",
    request_body = ShelfOrder,
    description = "Rewrite the sidebar order of the signed-in user's shelves in the served library.",
    responses((status = 204), (status = 400, body = LibraryError),
        (status = 401, body = LibraryError), (status = 404, body = LibraryError),
        (status = 503, body = LibraryError), (status = 500, body = LibraryError)),
    security(("session" = [])))]
pub(super) async fn reorder(
    State(state): State<ApiState>,
    Extension(SignedIn(user)): Extension<SignedIn>,
    request: Result<Json<ShelfOrder>, JsonRejection>,
) -> Result<StatusCode, ApiFailure> {
    let order = body(request, "shelf order")?;
    let library_id = served_library(&state)?;
    blocking(&state, move |accounts| {
        ShelfService::new(accounts).reorder_shelves(&user.id, &library_id, &order.ordered_ids)
    })
    .await?;
    Ok(StatusCode::NO_CONTENT)
}
