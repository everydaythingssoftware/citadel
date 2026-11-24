//! JSON library API. Contracts and application behavior live in citadel-core;
//! browsers authenticate with a Citadel session cookie (see `session`).
use std::{net::SocketAddr, sync::Arc};

use axum::{
    body::{to_bytes, Body},
    extract::{rejection::JsonRejection, DefaultBodyLimit, Extension, Path, Request, State},
    http::{header, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
    Json, Router,
};
use citadel_core::{
    contracts::{BookCandidate, BookMatch, DeleteBooksOutcome, LibraryBookPage, LibraryBookQuery},
    error::{LibraryError, LibraryErrorCode},
    library::{remove_permanently, LibraryService},
    HttpUrlBuilder, LibraryBook,
};
use citadel_opds::{
    client::{resolve_client, ClientResolver, ForwardedHeader, IpRange, ProxyTrust},
    limits::{Limits, RequestClass, API_CAPACITIES},
};
use serde::{Deserialize, Serialize};
use tokio::sync::Semaphore;
use utoipa::openapi::{
    security::{ApiKey, ApiKeyValue, SecurityScheme},
    OpenApi,
};
use utoipa_axum::{router::OpenApiRouter, routes};

use crate::{served::ServedLibrary, CalibreCatalogSource};
use citadel_core::{
    store::{CitadelStore, LibraryPermission},
    vault::Vault,
};

mod account;
pub mod addresses;
mod edits;
pub mod health;
mod metadata;
mod server;
mod session;
mod setup;
mod thumbnails;
mod uploads;
pub(crate) mod web;

pub use metadata::{Metadata, MetadataConfig};
pub use session::{PublicUrl, SESSION_COOKIE};
pub use uploads::{Staging, UploadConfig};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ApiConfig {
    pub listen: SocketAddr,
    /// Removed setting, kept only to explain the migration to `publicUrls`.
    #[serde(default)]
    pub public_url: Option<String>,
    /// The public URLs browsers reach Citadel at. With none, Citadel
    /// answers at any address.
    #[serde(default)]
    pub public_urls: Vec<String>,
    /// Proxies whose `Forwarded`/`X-Forwarded-*` headers are believed, for
    /// client addresses and for how the browser reached Citadel alike. When
    /// unset, client addresses trust this machine only while scheme and host
    /// also trust private networks (ADR 0017).
    pub trusted_proxies: Option<Vec<String>>,
    /// Which header a trusted proxy names the client in: `x-forwarded-for`
    /// (the default) or `forwarded`.
    pub forwarded_header: Option<String>,
    pub web_directory: Option<std::path::PathBuf>,
    #[serde(default)]
    pub uploads: UploadConfig,
    #[serde(default)]
    pub metadata: MetadataConfig,
}

/// Who may use the API: the accounts database, the library this server
/// serves (or will, once set up), and the origin browsers sign in from.
pub struct ApiAccess {
    pub accounts: Arc<CitadelStore>,
    pub served: Arc<ServedLibrary>,
    /// Where browsers may reach Citadel.
    pub addresses: Arc<addresses::Addresses>,
    /// Seals users' provider keys in `citadel.db` (ADR 0011).
    pub secrets: Arc<Vault>,
    /// The one-time code for creating the first administrator, while none
    /// exists.
    pub setup_code: Option<String>,
    /// What administrators are told about new releases.
    pub updates: Arc<crate::updates::Updates>,
    /// The threads that check sign-in passwords (ADR 0017).
    pub verifier: citadel_opds::verifier::VerifierPool,
}

#[derive(Clone)]
struct ApiState {
    source: Arc<CalibreCatalogSource>,
    access: Arc<session::Access>,
    work: Arc<Semaphore>,
    thumbnails: thumbnails::ThumbnailCache,
    uploads: Arc<Staging>,
    metadata: Arc<Metadata>,
    secrets: Arc<Vault>,
    updates: Arc<crate::updates::Updates>,
    /// For health checks.
    opds: citadel_opds::OpdsService,
    web_directory: Option<std::path::PathBuf>,
}

// Keep slots inside blocking tasks so timed-out HTTP requests cannot queue
// unlimited work waiting for the shared SQLite connection.
async fn run<T: Send + 'static>(
    state: ApiState,
    operation: impl FnOnce(&mut LibraryService<'_>) -> Result<T, LibraryError> + Send + 'static,
) -> Result<T, ApiFailure> {
    run_library(state, move |library| {
        operation(&mut LibraryService::new(library, &HttpUrlBuilder::new("")))
    })
    .await
}

// Writes are refused up front on a read-only library rather than left for
// SQLite to reject as an internal error.
fn ensure_can_edit(state: &ApiState, permission: LibraryPermission) -> Result<(), LibraryError> {
    if state.source.read_only() {
        return Err(LibraryError::read_only());
    }
    if !permission.can_edit() {
        return Err(LibraryError::view_only());
    }
    Ok(())
}

async fn write<T: Send + 'static>(
    state: ApiState,
    permission: LibraryPermission,
    operation: impl FnOnce(&mut LibraryService<'_>) -> Result<T, LibraryError> + Send + 'static,
) -> Result<T, ApiFailure> {
    ensure_can_edit(&state, permission)?;
    run(state, operation).await
}

/// Refuses a write with the same error as `write`, before the route reads the
/// body. It needs the permission that `session::require_session` adds.
async fn require_edit(
    State(state): State<ApiState>,
    Extension(permission): Extension<LibraryPermission>,
    request: Request,
    next: Next,
) -> Response {
    match ensure_can_edit(&state, permission) {
        Ok(()) => next.run(request).await,
        Err(error) => ApiFailure(error).into_response(),
    }
}

async fn run_library<T: Send + 'static>(
    state: ApiState,
    operation: impl FnOnce(&mut libcalibre::Library) -> Result<T, LibraryError> + Send + 'static,
) -> Result<T, ApiFailure> {
    let permit = state
        .work
        .try_acquire_owned()
        .map_err(|_| LibraryError::unavailable())?;
    tokio::task::spawn_blocking(move || {
        let _permit = permit;
        state.source.with_library(operation)
    })
    .await
    .map_err(|_| LibraryError::unavailable())?
    .map_err(Into::into)
}

pub struct ApiFailure(LibraryError);
impl From<LibraryError> for ApiFailure {
    fn from(error: LibraryError) -> Self {
        Self(error)
    }
}
impl IntoResponse for ApiFailure {
    fn into_response(mut self) -> Response {
        let status = match self.0.code {
            LibraryErrorCode::InvalidArgument => StatusCode::BAD_REQUEST,
            LibraryErrorCode::Unauthorized => StatusCode::UNAUTHORIZED,
            LibraryErrorCode::RateLimited => StatusCode::TOO_MANY_REQUESTS,
            LibraryErrorCode::NotFound => StatusCode::NOT_FOUND,
            LibraryErrorCode::ReadOnly => StatusCode::FORBIDDEN,
            LibraryErrorCode::Unavailable | LibraryErrorCode::TimedOut => {
                StatusCode::SERVICE_UNAVAILABLE
            }
            LibraryErrorCode::TooLarge => StatusCode::PAYLOAD_TOO_LARGE,
            LibraryErrorCode::Conflict => StatusCode::CONFLICT,
            LibraryErrorCode::StorageFull => StatusCode::INSUFFICIENT_STORAGE,
            LibraryErrorCode::Unprocessable => StatusCode::UNPROCESSABLE_ENTITY,
            LibraryErrorCode::Internal => StatusCode::INTERNAL_SERVER_ERROR,
        };
        if self.0.code == LibraryErrorCode::Internal {
            // Database/filesystem diagnostics may include private server paths.
            self.0.message = "Library operation failed".into();
        }
        let mut response = (status, Json(self.0)).into_response();
        if status == StatusCode::SERVICE_UNAVAILABLE {
            response
                .headers_mut()
                .insert(header::RETRY_AFTER, "1".parse().unwrap());
        }
        response
    }
}

#[utoipa::path(post, path = "/api/books/query", operation_id = "queryBooks",
    request_body = LibraryBookQuery,
    description = "Query the configured library. HTTP requires an explicit limit between 0 and 200; zero returns only the total. No arbitrary library paths are accepted.",
    responses((status = 200, body = LibraryBookPage), (status = 400, body = LibraryError),
        (status = 401, body = LibraryError), (status = 429, body = LibraryError), (status = 413, body = LibraryError),
        (status = 503, body = LibraryError), (status = 500, body = LibraryError)),
    security(("session" = [])))]
async fn query_books(
    State(state): State<ApiState>,
    query: Result<Json<LibraryBookQuery>, JsonRejection>,
) -> Result<Json<LibraryBookPage>, ApiFailure> {
    let Json(query) = query.map_err(|_| LibraryError::invalid("Invalid book query JSON"))?;
    if !matches!(query.limit, Some(0..=200)) {
        return Err(
            LibraryError::invalid("HTTP book queries require a limit between 0 and 200").into(),
        );
    }
    Ok(Json(
        run(state, move |service| service.query_books(query)).await?,
    ))
}

#[utoipa::path(post, path = "/api/books/matches", operation_id = "findBookMatches",
    request_body = BookCandidate,
    description = "Books the library may already hold for a book about to be added, strongest match first (at most five): the same ISBN, the same title with an author in common, or the same title where one has no author. Matches only inform; adding is never refused.",
    responses((status = 200, body = Vec<BookMatch>), (status = 400, body = LibraryError),
        (status = 401, body = LibraryError), (status = 503, body = LibraryError), (status = 500, body = LibraryError)),
    security(("session" = [])))]
async fn book_matches(
    State(state): State<ApiState>,
    candidate: Result<Json<BookCandidate>, JsonRejection>,
) -> Result<Json<Vec<BookMatch>>, ApiFailure> {
    let Json(candidate) = candidate.map_err(|_| LibraryError::invalid("Invalid book JSON"))?;
    // Debug builds log each check, to watch it live while testing.
    #[cfg(debug_assertions)]
    let described = format!("{:?} by {:?}", candidate.title, candidate.author_names);
    let mut found = run(state, move |service| service.find_matches(&[candidate])).await?;
    let matches = found.pop().unwrap_or_default();
    #[cfg(debug_assertions)]
    eprintln!(
        "citadel_server debug=\"book matches\" candidate={described} matches={}",
        matches.len()
    );
    Ok(Json(matches))
}

#[utoipa::path(get, path = "/api/books/{book_id}", operation_id = "getBook",
    params(("book_id" = String, Path, description = "Library book ID")),
    responses((status = 200, body = LibraryBook), (status = 400, body = LibraryError),
        (status = 401, body = LibraryError), (status = 429, body = LibraryError), (status = 404, body = LibraryError),
        (status = 503, body = LibraryError), (status = 500, body = LibraryError)),
    security(("session" = [])))]
async fn get_book(
    State(state): State<ApiState>,
    Path(id): Path<String>,
) -> Result<Json<LibraryBook>, ApiFailure> {
    Ok(Json(
        run(state, move |service| service.get_book(&id)).await?,
    ))
}

#[derive(Serialize, utoipa::ToSchema)]
#[serde(rename_all = "camelCase")]
struct LibraryDescriptor {
    id: String,
    name: String,
    /// The whole library is served read-only, for everyone.
    read_only: bool,
    /// This user may change the library: it isn't read-only and their grant
    /// isn't view-only.
    can_edit: bool,
}

#[utoipa::path(get, path = "/api/library", operation_id = "getLibrary",
    responses((status = 200, body = LibraryDescriptor), (status = 401, body = LibraryError),
        (status = 503, body = LibraryError), (status = 500, body = LibraryError)), security(("session" = [])))]
async fn library_descriptor(
    State(state): State<ApiState>,
    Extension(permission): Extension<LibraryPermission>,
) -> Result<Json<LibraryDescriptor>, ApiFailure> {
    let registered = state
        .access
        .served
        .registered()
        .ok_or_else(crate::served::no_library_yet)?;
    let read_only = state.source.read_only();
    let can_edit = !read_only && permission.can_edit();
    run_library(state, |library| Ok(library.library_uuid()?)).await?;
    Ok(Json(LibraryDescriptor {
        id: registered.id,
        name: registered.display_name,
        read_only,
        can_edit,
    }))
}

#[utoipa::path(get, path = "/api/authors", operation_id = "listAuthors",
    responses((status = 200, body = Vec<citadel_core::LibraryAuthor>), (status = 401, body = LibraryError),
        (status = 503, body = LibraryError), (status = 500, body = LibraryError)), security(("session" = [])))]
async fn authors(
    State(state): State<ApiState>,
) -> Result<Json<Vec<citadel_core::LibraryAuthor>>, ApiFailure> {
    Ok(Json(run(state, |service| service.list_authors()).await?))
}

#[utoipa::path(get, path = "/api/series", operation_id = "listSeries",
    responses((status = 200, body = Vec<citadel_core::contracts::LibrarySeries>), (status = 401, body = LibraryError),
        (status = 503, body = LibraryError), (status = 500, body = LibraryError)), security(("session" = [])))]
async fn series(
    State(state): State<ApiState>,
) -> Result<Json<Vec<citadel_core::contracts::LibrarySeries>>, ApiFailure> {
    Ok(Json(run(state, |service| service.list_series()).await?))
}

#[utoipa::path(get, path = "/api/tags", operation_id = "listTags",
    responses((status = 200, body = Vec<citadel_core::contracts::LibraryTag>), (status = 401, body = LibraryError),
        (status = 503, body = LibraryError), (status = 500, body = LibraryError)), security(("session" = [])))]
async fn tags(
    State(state): State<ApiState>,
) -> Result<Json<Vec<citadel_core::contracts::LibraryTag>>, ApiFailure> {
    Ok(Json(run(state, |service| service.list_tags()).await?))
}

#[utoipa::path(get, path = "/api/publishers", operation_id = "listPublishers",
    responses((status = 200, body = Vec<citadel_core::contracts::LibraryPublisher>), (status = 401, body = LibraryError),
        (status = 503, body = LibraryError), (status = 500, body = LibraryError)), security(("session" = [])))]
async fn publishers(
    State(state): State<ApiState>,
) -> Result<Json<Vec<citadel_core::contracts::LibraryPublisher>>, ApiFailure> {
    Ok(Json(run(state, |service| service.list_publishers()).await?))
}

#[utoipa::path(get, path = "/api/custom-columns", operation_id = "listCustomColumns",
    responses((status = 200, body = Vec<citadel_core::contracts::custom_columns::CustomColumnDef>), (status = 401, body = LibraryError),
        (status = 503, body = LibraryError), (status = 500, body = LibraryError)), security(("session" = [])))]
async fn custom_columns(
    State(state): State<ApiState>,
) -> Result<Json<Vec<citadel_core::contracts::custom_columns::CustomColumnDef>>, ApiFailure> {
    Ok(Json(
        run(state, |service| service.list_custom_columns()).await?,
    ))
}

#[utoipa::path(get, path = "/api/books/{book_id}/custom-values", operation_id = "getCustomValues",
    params(("book_id" = String, Path)),
    responses((status = 200, body = Vec<citadel_core::contracts::custom_columns::BookCustomValue>),
        (status = 400, body = LibraryError), (status = 401, body = LibraryError),
        (status = 404, body = LibraryError), (status = 503, body = LibraryError), (status = 500, body = LibraryError)),
    security(("session" = [])))]
async fn custom_values(
    State(state): State<ApiState>,
    Path(id): Path<String>,
) -> Result<Json<Vec<citadel_core::contracts::custom_columns::BookCustomValue>>, ApiFailure> {
    Ok(Json(
        run(state, move |service| {
            service.get_book(&id)?;
            service.get_custom_values(&id)
        })
        .await?,
    ))
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
struct DeleteBooksRequest {
    book_ids: Vec<String>,
}

#[utoipa::path(post, path = "/api/books/delete", operation_id = "deleteBooks",
    request_body = DeleteBooksRequest,
    description = "Permanently delete books and their files; this can't be undone. Nothing is deleted if any ID is unknown. Folders that could not be removed are listed, relative to the library, in folder_failures.",
    responses((status = 200, body = DeleteBooksOutcome), (status = 400, body = LibraryError),
        (status = 401, body = LibraryError), (status = 403, body = LibraryError), (status = 404, body = LibraryError),
        (status = 429, body = LibraryError), (status = 503, body = LibraryError), (status = 500, body = LibraryError)),
    security(("session" = [])))]
async fn delete_books(
    State(state): State<ApiState>,
    Extension(session::SignedIn(user)): Extension<session::SignedIn>,
    Extension(permission): Extension<LibraryPermission>,
    request: Result<Json<DeleteBooksRequest>, JsonRejection>,
) -> Result<Json<DeleteBooksOutcome>, ApiFailure> {
    let Json(request) = request.map_err(|_| LibraryError::invalid("Invalid delete books JSON"))?;
    let deleted = write(state, permission, move |service| {
        service.delete_books(&user.actor(), &request.book_ids)
    })
    .await?;
    let outcome = tokio::task::spawn_blocking(move || deleted.remove_folders(remove_permanently))
        .await
        .map_err(|_| LibraryError::unavailable())?;
    for failure in &outcome.folder_failures {
        eprintln!("citadel_server warning=\"could not delete book folder: {failure}\"");
    }
    Ok(Json(outcome))
}

#[utoipa::path(delete, path = "/api/authors/{author_id}", operation_id = "deleteAuthor",
    params(("author_id" = String, Path, description = "Library author ID")),
    description = "Delete an author with no books. Deleting an author that doesn't exist succeeds: it's already gone.",
    responses((status = 204), (status = 400, body = LibraryError), (status = 401, body = LibraryError),
        (status = 403, body = LibraryError),
        (status = 503, body = LibraryError), (status = 500, body = LibraryError)),
    security(("session" = [])))]
async fn delete_author(
    State(state): State<ApiState>,
    Extension(session::SignedIn(user)): Extension<session::SignedIn>,
    Extension(permission): Extension<LibraryPermission>,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiFailure> {
    write(state, permission, move |service| {
        service.delete_author(&user.actor(), &id)
    })
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ApplyCover {
    /// A `cover_id` from a metadata result.
    cover_id: String,
}

#[utoipa::path(post, path = "/api/books/{book_id}/cover", operation_id = "setBookCoverFromMetadata",
    params(("book_id" = String, Path, description = "Library book ID")),
    request_body = ApplyCover,
    description = "Set a book's cover from a metadata result. The server fetches the full-size image from the provider; clients never send a URL. 410 when the cover ID has expired.",
    responses((status = 204), (status = 400, body = LibraryError), (status = 401, body = LibraryError),
        (status = 403, body = LibraryError), (status = 404, body = LibraryError), (status = 410, body = LibraryError),
        (status = 413, body = LibraryError), (status = 503, body = LibraryError)),
    security(("session" = [])))]
async fn set_cover_from_metadata(
    State(state): State<ApiState>,
    Extension(session::SignedIn(user)): Extension<session::SignedIn>,
    Extension(permission): Extension<LibraryPermission>,
    Path(id): Path<String>,
    request: Result<Json<ApplyCover>, JsonRejection>,
) -> Result<StatusCode, metadata::MetadataFailure> {
    let Json(request) = request.map_err(|_| LibraryError::invalid("Invalid cover JSON"))?;
    ensure_can_edit(&state, permission)?;
    let bytes = state.metadata.cover_image(&request.cover_id).await?;
    write(state, permission, move |service| {
        service.set_cover(&user.actor(), &id, bytes)
    })
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(put, path = "/api/books/{book_id}/cover", operation_id = "setBookCoverFromFile",
    params(("book_id" = String, Path, description = "Library book ID")),
    request_body(content = Vec<u8>, content_type = "image/*", description = "A JPEG, PNG or WebP image, up to `api.metadata.maxImageBytes`"),
    description = "Set a book's cover from an uploaded image. The image is decoded within limits and stored re-encoded as JPEG.",
    responses((status = 204), (status = 400, body = LibraryError), (status = 401, body = LibraryError),
        (status = 403, body = LibraryError), (status = 404, body = LibraryError),
        (status = 413, body = LibraryError), (status = 503, body = LibraryError)),
    security(("session" = [])))]
async fn set_cover_from_file(
    State(state): State<ApiState>,
    Extension(session::SignedIn(user)): Extension<session::SignedIn>,
    Extension(permission): Extension<LibraryPermission>,
    Path(id): Path<String>,
    body: Body,
) -> Result<StatusCode, metadata::MetadataFailure> {
    ensure_can_edit(&state, permission)?;
    let limit = usize::try_from(state.metadata.max_image_bytes()).unwrap_or(usize::MAX);
    let bytes = match tokio::time::timeout(REQUEST_DEADLINE, to_bytes(body, limit)).await {
        Ok(Ok(bytes)) => bytes,
        Ok(Err(_)) => {
            return Err(LibraryError::new(
                LibraryErrorCode::TooLarge,
                format!("Cover images are limited to {} MiB", limit / (1024 * 1024)),
            )
            .into())
        }
        Err(_) => return Err(LibraryError::unavailable().into()),
    };
    let jpeg = state.metadata.reencode_upload(bytes.to_vec()).await?;
    write(state, permission, move |service| {
        service.set_cover(&user.actor(), &id, jpeg)
    })
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

fn routes() -> OpenApiRouter<ApiState> {
    OpenApiRouter::new()
        .routes(routes!(query_books))
        .routes(routes!(book_matches))
        .routes(routes!(get_book, edits::update_book))
        .routes(routes!(delete_books))
        .routes(routes!(delete_author, edits::update_author))
        .routes(routes!(library_descriptor))
        .routes(routes!(authors, edits::create_authors))
        .routes(routes!(edits::upsert_identifier))
        .routes(routes!(edits::delete_identifier))
        .routes(routes!(edits::set_custom_value))
        .routes(routes!(edits::add_genres))
        .routes(routes!(series))
        .routes(routes!(tags))
        .routes(routes!(publishers))
        .routes(routes!(custom_columns))
        .routes(routes!(custom_values))
        .routes(routes!(thumbnails::ensure, thumbnails::list))
        .routes(routes!(thumbnails::image))
        .routes(routes!(uploads::list, uploads::create))
        .routes(routes!(uploads::get, uploads::cancel))
        .routes(routes!(uploads::cover))
        .routes(routes!(uploads::commit))
        .routes(routes!(metadata::providers))
        .routes(routes!(metadata::search))
        .routes(routes!(metadata::by_isbn))
        .routes(routes!(metadata::test))
        .routes(routes!(metadata::cover_preview))
        .routes(routes!(metadata::prefetch_cover))
        .routes(routes!(set_cover_from_metadata))
        .routes(routes!(account::list))
        .routes(routes!(account::save, account::delete))
}

/// Upload chunks stream to disk and cover images have their own size limit,
/// so they bypass the JSON request bounds.
fn chunk_routes() -> OpenApiRouter<ApiState> {
    OpenApiRouter::new()
        .routes(routes!(uploads::receive))
        .routes(routes!(set_cover_from_file))
}

/// A bulk edit sends one edit for each book that it changes. The request can
/// be larger and slower than the other JSON requests, so it has its own bounds.
fn bulk_routes() -> OpenApiRouter<ApiState> {
    OpenApiRouter::new()
        .routes(routes!(edits::edit_books))
        .layer(DefaultBodyLimit::max(BULK_JSON_BODY_BYTES))
}

pub fn openapi() -> OpenApi {
    let (_, mut schema) = routes()
        .merge(chunk_routes())
        .merge(bulk_routes())
        .merge(session::routes())
        .merge(setup::public_routes())
        .merge(setup::administrator_routes())
        .merge(server::public_routes())
        .merge(server::administrator_routes())
        .merge(health::routes())
        .split_for_parts();
    // These handlers are mounted from OPDS so byte streaming, range support and
    // containment checks have one implementation across both transports.
    for (path, operation_id, content_type, extra_parameters) in [
        (
            "/api/books/{book_id}/cover",
            "getBookCover",
            "image/jpeg",
            vec![],
        ),
        (
            "/api/books/{book_id}/files/{format}/{filename}",
            "downloadBookFile",
            "application/octet-stream",
            vec!["format", "filename"],
        ),
    ] {
        let mut parameters = vec![
            serde_json::json!({"name":"book_id", "in":"path", "required":true, "schema":{"type":"integer", "format":"int32"}}),
        ];
        parameters.extend(extra_parameters.into_iter().map(|name| serde_json::json!({"name":name, "in":"path", "required":true, "schema":{"type":"string"}})));
        let operation = serde_json::json!({
            "operationId": operation_id,
            "parameters": parameters,
            "security": [{"session":[]}],
            "responses": {
                "200": {"description":"Book asset", "content":{content_type:{"schema":{"type":"string", "format":"binary"}}}},
                "206": {"description":"Partial book asset"},
                "400": {"description":"Invalid request"},
                "401": {"description":"Unauthorized"},
                "404": {"description":"Asset not found"},
                "416": {"description":"Range not satisfiable"},
                "503": {"description":"Library unavailable"}
            }
        });
        let mut head = operation.clone();
        head["operationId"] = serde_json::json!(format!("{operation_id}Head"));
        // Keep any operations the API itself defines on the same path.
        let mut item = schema
            .paths
            .paths
            .get(path)
            .map(|item| serde_json::to_value(item).expect("OpenAPI paths serialize"))
            .unwrap_or_else(|| serde_json::json!({}));
        item["get"] = operation;
        item["head"] = head;
        schema.paths.paths.insert(
            path.into(),
            serde_json::from_value(item).expect("asset OpenAPI paths are valid"),
        );
    }
    schema.info.title = "Citadel library API".into();
    schema.info.version = "1".into();
    schema
        .components
        .as_mut()
        .expect("API has schemas")
        .add_security_scheme(
            "session",
            SecurityScheme::ApiKey(ApiKey::Cookie(ApiKeyValue::new(SESSION_COOKIE))),
        );
    schema
}

pub fn router(
    source: Arc<CalibreCatalogSource>,
    service: &citadel_opds::OpdsService,
    access: ApiAccess,
    web_directory: Option<&std::path::Path>,
    uploads: Arc<Staging>,
    metadata: Arc<Metadata>,
) -> Router {
    uploads.spawn_sweeper();
    // The first unknown username shouldn't pay to make the dummy hash.
    citadel_core::store::warm_dummy_hash();
    let secrets = access.secrets;
    let updates = access.updates;
    let state = ApiState {
        source: source.clone(),
        access: Arc::new(session::Access::new(
            access.accounts,
            access.served,
            access.addresses,
            access.setup_code,
            // One guard for OPDS and the API, so every guess counts once.
            service.sign_in_guard(),
            access.verifier,
        )),
        work: Arc::new(Semaphore::new(64)),
        thumbnails: Default::default(),
        uploads,
        metadata,
        secrets,
        updates,
        opds: service.clone(),
        web_directory: web_directory.map(std::path::Path::to_path_buf),
    };
    let address_state = state.clone();
    let clients = state.access.addresses.clients().clone();
    let health = health::HealthCache::spawn(state.clone());
    let (library, _) = routes().split_for_parts();
    let (session, _) = session::routes()
        .merge(setup::public_routes())
        .merge(server::public_routes())
        .merge(health::routes())
        .split_for_parts();
    let (administration, _) = setup::administrator_routes()
        .merge(server::administrator_routes())
        .split_for_parts();
    let administration =
        administration
            .with_state(state.clone())
            .layer(axum::middleware::from_fn_with_state(
                state.clone(),
                setup::require_administrator,
            ));
    let (chunks, _) = chunk_routes().split_for_parts();
    let chunks = chunks
        .with_state(state.clone())
        .layer(axum::middleware::from_fn_with_state(
            state.clone(),
            session::require_session,
        ));
    // Axum runs the last layer first. The session check reads only the
    // headers, so it refuses a request with no session before the bounds
    // buffer up to 16 MiB of its body. The edit check then refuses a
    // read-only library or a view-only grant, also before the bounds.
    let (bulk, _) = bulk_routes().split_for_parts();
    let bulk = bulk
        .with_state(state.clone())
        .layer(axum::middleware::from_fn_with_state(
            BULK_BOUNDS,
            bound_requests,
        ))
        .layer(axum::middleware::from_fn_with_state(
            state.clone(),
            require_edit,
        ))
        .layer(axum::middleware::from_fn_with_state(
            state.clone(),
            session::require_session,
        ));
    let limits = Limits::new(API_CAPACITIES, request_class);
    let assets = citadel_opds::asset_routes(source, &limits, "/api");
    let schema = openapi();
    let library = library
        .with_state(state.clone())
        .merge(assets)
        .route(
            "/api/openapi.json",
            axum::routing::get(move || {
                let schema = schema.clone();
                async move { Json(schema) }
            }),
        )
        .layer(axum::middleware::from_fn_with_state(
            state.clone(),
            session::require_session,
        ));
    // The frontend build is public so a signed-out browser can load the
    // sign-in page; everything it reads afterwards goes through the API.
    let router = session
        .with_state(state)
        .merge(administration)
        .merge(library);
    let router = match web_directory {
        Some(directory) => router.fallback_service(web::router(directory)),
        None => router,
    };
    limits
        .admit(
            router
                .layer(axum::middleware::from_fn_with_state(
                    DEFAULT_BOUNDS,
                    bound_requests,
                ))
                .merge(chunks)
                .merge(bulk),
        )
        .layer(axum::middleware::from_fn(normalize_errors))
        .layer(axum::middleware::from_fn_with_state(
            health,
            health::outside_admission,
        ))
        .layer(axum::middleware::from_fn_with_state(
            address_state,
            addresses::check_address,
        ))
        .layer(axum::middleware::from_fn_with_state(
            clients,
            resolve_client,
        ))
        .layer(axum::middleware::from_fn(server::name_the_build))
}

/// Which admission pool a request waits in. The web app's files and the
/// setup status are public; book files, upload chunks and cover uploads are
/// streams; everything else, covers and thumbnails included, is short.
fn request_class(method: &axum::http::Method, path: &str) -> RequestClass {
    use axum::http::Method;
    if path != "/api" && !path.starts_with("/api/") {
        return RequestClass::Public;
    }
    if path == "/api/version" || (path == "/api/setup" && *method == Method::GET) {
        return RequestClass::Public;
    }
    let book_file = path.starts_with("/api/books/") && path.contains("/files/");
    let upload_chunk = path.starts_with("/api/uploads/") && path.ends_with("/content");
    let cover_upload =
        *method == Method::PUT && path.starts_with("/api/books/") && path.ends_with("/cover");
    if book_file || upload_chunk || cover_upload {
        RequestClass::Stream
    } else {
        RequestClass::Short
    }
}

impl ApiConfig {
    /// `publicUrls`, parsed.
    pub fn public_addresses(&self) -> Result<Vec<PublicUrl>, String> {
        self.public_urls
            .iter()
            .map(|url| PublicUrl::parse(url))
            .collect()
    }

    /// `trustedProxies`, parsed; `None` when unset.
    pub fn proxies(&self) -> Result<Option<Vec<IpRange>>, String> {
        self.trusted_proxies
            .as_ref()
            .map(|ranges| {
                ranges
                    .iter()
                    .map(|range| {
                        IpRange::parse(range)
                            .map_err(|error| format!("api.trustedProxies: {error}"))
                    })
                    .collect()
            })
            .transpose()
    }

    /// `forwardedHeader`, parsed.
    pub fn forwarded_header(&self) -> Result<ForwardedHeader, String> {
        self.forwarded_header
            .as_deref()
            .map(|header| {
                ForwardedHeader::parse(header)
                    .map_err(|error| format!("api.forwardedHeader: {error}"))
            })
            .transpose()
            .map(Option::unwrap_or_default)
    }

    /// Client addresses as configured.
    pub fn client_resolver(&self) -> Result<ClientResolver, String> {
        Ok(ClientResolver::new(
            ProxyTrust::new(self.proxies()?),
            self.forwarded_header()?,
        ))
    }
}

/// What the server answers when it can't open `citadel.db`: health fails
/// with the reason, every other API call answers 503 with it, and the web
/// app still loads to show it. Nobody can sign in, so the reason is public.
pub fn unavailable_router(reason: String, web_directory: Option<&std::path::Path>) -> Router {
    let reason = Arc::new(reason);
    let health_reason = reason.clone();
    let router = Router::new()
        .route(
            "/api/health",
            axum::routing::get(move || {
                let reason = health_reason.clone();
                async move {
                    health::Health::of(vec![health::HealthCheck {
                        name: "database".into(),
                        status: health::HealthStatus::Failing,
                        detail: Some(reason.to_string()),
                    }])
                    .into_response()
                }
            }),
        )
        .route(
            "/api/version",
            axum::routing::get(|| async { server::version_json() }),
        )
        .route(
            "/api/{*rest}",
            axum::routing::any(move || {
                let reason = reason.clone();
                async move {
                    ApiFailure(LibraryError::new(
                        LibraryErrorCode::Unavailable,
                        format!("Citadel can't start: {reason}"),
                    ))
                    .into_response()
                }
            }),
        );
    let router = match web_directory {
        Some(directory) => router.fallback_service(web::router(directory)),
        None => router,
    };
    router.layer(axum::middleware::from_fn(server::name_the_build))
}

const JSON_BODY_BYTES: usize = 1024 * 1024;
const REQUEST_DEADLINE: std::time::Duration = std::time::Duration::from_secs(30);
const BULK_JSON_BODY_BYTES: usize = 16 * 1024 * 1024;
const BULK_REQUEST_DEADLINE: std::time::Duration = std::time::Duration::from_secs(300);

/// The largest body that a route buffers, and the time that it allows for the
/// body. The handler then gets the same time again.
#[derive(Clone, Copy)]
struct RequestBounds {
    body_bytes: usize,
    deadline: std::time::Duration,
}

const DEFAULT_BOUNDS: RequestBounds = RequestBounds {
    body_bytes: JSON_BODY_BYTES,
    deadline: REQUEST_DEADLINE,
};
const BULK_BOUNDS: RequestBounds = RequestBounds {
    body_bytes: BULK_JSON_BODY_BYTES,
    deadline: BULK_REQUEST_DEADLINE,
};

// Buffer the body (even when chunked) within the route's bounds so slow
// clients can't hold handlers, then bound the handler too. Asset responses
// only need their headers within the deadline.
async fn bound_requests(
    State(bounds): State<RequestBounds>,
    request: Request,
    next: Next,
) -> Response {
    let (parts, body) = request.into_parts();
    let body = match tokio::time::timeout(bounds.deadline, to_bytes(body, bounds.body_bytes)).await
    {
        Ok(Ok(bytes)) => bytes,
        Ok(Err(_)) => return StatusCode::PAYLOAD_TOO_LARGE.into_response(),
        Err(_) => return ApiFailure(LibraryError::unavailable()).into_response(),
    };
    match tokio::time::timeout(
        bounds.deadline,
        next.run(Request::from_parts(parts, Body::from(body))),
    )
    .await
    {
        Ok(response) => response,
        Err(_) => ApiFailure(LibraryError::timed_out()).into_response(),
    }
}

// Admission middleware is shared with OPDS, which uses plain text errors.
// Preserve its status and headers while presenting a JSON API error.
async fn normalize_errors(request: Request, next: Next) -> Response {
    let response = next.run(request).await;
    if !response.status().is_client_error() && !response.status().is_server_error() {
        return response;
    }
    if response
        .headers()
        .get(header::CONTENT_TYPE)
        .is_some_and(|value| value == "application/json")
    {
        return response;
    }
    let (mut parts, body) = response.into_parts();
    drop(to_bytes(body, 16 * 1024).await);
    let code = match parts.status {
        StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => LibraryErrorCode::Unauthorized,
        StatusCode::NOT_FOUND => LibraryErrorCode::NotFound,
        StatusCode::TOO_MANY_REQUESTS => LibraryErrorCode::RateLimited,
        StatusCode::SERVICE_UNAVAILABLE => LibraryErrorCode::Unavailable,
        StatusCode::PAYLOAD_TOO_LARGE => LibraryErrorCode::TooLarge,
        StatusCode::CONFLICT => LibraryErrorCode::Conflict,
        status if status.is_client_error() => LibraryErrorCode::InvalidArgument,
        _ => LibraryErrorCode::Internal,
    };
    let error = LibraryError {
        code,
        message: parts
            .status
            .canonical_reason()
            .unwrap_or("Request failed")
            .into(),
    };
    let bytes = serde_json::to_vec(&error).expect("API error is serializable");
    parts.headers.remove(header::CONTENT_LENGTH);
    parts
        .headers
        .insert(header::CONTENT_TYPE, "application/json".parse().unwrap());
    Response::from_parts(parts, Body::from(bytes))
}

pub(crate) struct RunningApi {
    shutdown: Option<tokio::sync::oneshot::Sender<()>>,
    task: tokio::task::JoinHandle<std::io::Result<()>>,
}
impl RunningApi {
    pub async fn wait(&mut self) -> String {
        match (&mut self.task).await {
            Ok(Ok(())) => "JSON API stopped unexpectedly".into(),
            Ok(Err(error)) => format!("JSON API failed: {error}"),
            Err(error) => format!("JSON API task failed: {error}"),
        }
    }

    pub async fn stop(mut self) {
        if let Some(shutdown) = self.shutdown.take() {
            let _ = shutdown.send(());
        }
        if tokio::time::timeout(std::time::Duration::from_secs(5), &mut self.task)
            .await
            .is_err()
        {
            self.task.abort();
            let _ = (&mut self.task).await;
        }
    }
}
impl Drop for RunningApi {
    fn drop(&mut self) {
        self.task.abort();
    }
}

pub(crate) async fn start(
    config: &ApiConfig,
    router: Router,
    clients: ClientResolver,
) -> Result<RunningApi, String> {
    let listener = tokio::net::TcpListener::bind(config.listen)
        .await
        .map_err(|error| format!("could not bind API {}: {error}", config.listen))?;
    let (shutdown, receiver) = tokio::sync::oneshot::channel();
    let task = tokio::spawn(async move {
        // The peer's address decides whether its forwarded headers count.
        citadel_opds::listener::serve(listener, router, clients, async move {
            let _ = receiver.await;
        })
        .await
    });
    Ok(RunningApi {
        shutdown: Some(shutdown),
        task,
    })
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use axum::{http, routing::post};
    use tower::ServiceExt;

    use super::*;

    /// The status and the error code of a request with `body` to a handler that
    /// answers after `delay`, behind `bound_requests` with `bounds`.
    async fn answer_after(
        bounds: RequestBounds,
        body: Body,
        delay: Duration,
    ) -> (StatusCode, Option<LibraryErrorCode>) {
        let router = Router::new()
            .route(
                "/slow",
                post(move || async move {
                    tokio::time::sleep(delay).await;
                    StatusCode::NO_CONTENT
                }),
            )
            .layer(axum::middleware::from_fn_with_state(bounds, bound_requests));
        let request = http::Request::builder()
            .method("POST")
            .uri("/slow")
            .body(body)
            .unwrap();
        let response = router.oneshot(request).await.unwrap();
        let status = response.status();
        let bytes = to_bytes(response.into_body(), usize::MAX).await.unwrap();
        let code = (!bytes.is_empty())
            .then(|| serde_json::from_slice::<LibraryError>(&bytes).unwrap().code);
        (status, code)
    }

    #[tokio::test(start_paused = true)]
    async fn a_default_route_gives_up_after_30_seconds() {
        assert_eq!(
            answer_after(DEFAULT_BOUNDS, Body::empty(), Duration::from_secs(31)).await,
            (
                StatusCode::SERVICE_UNAVAILABLE,
                Some(LibraryErrorCode::TimedOut)
            )
        );
    }

    #[tokio::test(start_paused = true)]
    async fn a_body_that_takes_more_than_30_seconds_is_unavailable() {
        let body = Body::from_stream(futures_util::stream::pending::<
            Result<axum::body::Bytes, std::io::Error>,
        >());
        assert_eq!(
            answer_after(DEFAULT_BOUNDS, body, Duration::ZERO).await,
            (
                StatusCode::SERVICE_UNAVAILABLE,
                Some(LibraryErrorCode::Unavailable)
            )
        );
    }

    #[tokio::test(start_paused = true)]
    async fn a_bulk_route_waits_for_a_handler_of_31_seconds() {
        assert_eq!(
            answer_after(BULK_BOUNDS, Body::empty(), Duration::from_secs(31)).await,
            (StatusCode::NO_CONTENT, None)
        );
    }

    #[tokio::test(start_paused = true)]
    async fn a_bulk_route_gives_up_after_300_seconds() {
        assert_eq!(
            answer_after(BULK_BOUNDS, Body::empty(), Duration::from_secs(301)).await,
            (
                StatusCode::SERVICE_UNAVAILABLE,
                Some(LibraryErrorCode::TimedOut)
            )
        );
    }
}
