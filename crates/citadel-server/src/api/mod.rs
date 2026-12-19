//! JSON library API. Contracts and application behavior live in citadel-core;
//! browsers authenticate with a Citadel session cookie (see `session`).
use std::{net::SocketAddr, sync::Arc};

use axum::{
    body::{to_bytes, Body},
    extract::{rejection::JsonRejection, Extension, Path, Request, State},
    http::{header, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
    Json, Router,
};
use citadel_core::{
    contracts::{
        BookCandidate, BookListField, BookMatch, BookViewQuery, BookViewResponse,
        DeleteBooksOutcome, FilterValuePage, FilterValuesQuery, LibraryBookFacets, LibraryBookPage,
        LibraryBookQuery, SubjectViewQuery, SubjectViewResponse,
    },
    error::{LibraryError, LibraryErrorCode},
    filter_values::FilterValueCache,
    library::{remove_permanently, BookPageCache, LibraryService},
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
mod shelves;
mod sources;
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
// unlimited work waiting for the shared SQLite writer connection.
async fn run<T: Send + 'static>(
    state: ApiState,
    operation: impl FnOnce(&mut LibraryService<'_>) -> Result<T, LibraryError> + Send + 'static,
) -> Result<T, ApiFailure> {
    let permit = state
        .work
        .try_acquire_owned()
        .map_err(|_| LibraryError::unavailable())?;
    tokio::task::spawn_blocking(move || {
        let _permit = permit;
        state.source.with_library(|library| {
            operation(&mut LibraryService::new(library, &HttpUrlBuilder::new("")))
        })
    })
    .await
    .map_err(|_| LibraryError::unavailable())?
    .map_err(Into::into)
}

async fn run_read<T: Send + 'static>(
    state: ApiState,
    operation: impl FnOnce(&mut LibraryService<'_>) -> Result<T, LibraryError> + Send + 'static,
) -> Result<T, ApiFailure> {
    run_read_resources(state, move |service, _, _| operation(service)).await
}

async fn run_read_resources<T: Send + 'static>(
    state: ApiState,
    operation: impl FnOnce(
            &mut LibraryService<'_>,
            &FilterValueCache,
            &BookPageCache,
        ) -> Result<T, LibraryError>
        + Send
        + 'static,
) -> Result<T, ApiFailure> {
    let permit = state
        .work
        .try_acquire_owned()
        .map_err(|_| LibraryError::unavailable())?;
    tokio::task::spawn_blocking(move || {
        let _permit = permit;
        state
            .source
            .with_read_resources(move |library, filter_values, pages| {
                let urls = HttpUrlBuilder::new("");
                let mut service = LibraryService::new(library, &urls);
                operation(&mut service, filter_values, pages)
            })
    })
    .await
    .map_err(|_| LibraryError::unavailable())?
    .map_err(Into::into)
}

fn resolve_query_source(
    accounts: &CitadelStore,
    served: &ServedLibrary,
    user_id: &str,
    query: &mut LibraryBookQuery,
) -> Result<(), LibraryError> {
    if query.source_shelf_id.is_none() && query.draft_source_feeds.is_empty() {
        return Ok(());
    }
    let library_id = served
        .library_id()
        .ok_or_else(crate::served::no_library_yet)?;
    citadel_core::sources::resolve_query_sources(accounts, user_id, &library_id, query)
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
        state.source.with_read_library(operation)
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
            LibraryErrorCode::Unavailable => StatusCode::SERVICE_UNAVAILABLE,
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

#[utoipa::path(post, path = "/api/v0/books/query", operation_id = "queryBooks",
    request_body = LibraryBookQuery,
    description = "Query the configured library. HTTP requires an explicit limit between 0 and 200; zero returns only the total. No arbitrary library paths are accepted.",
    responses((status = 200, body = LibraryBookPage), (status = 400, body = LibraryError),
        (status = 401, body = LibraryError), (status = 429, body = LibraryError), (status = 413, body = LibraryError),
        (status = 503, body = LibraryError), (status = 500, body = LibraryError)),
    security(("session" = [])))]
async fn query_books(
    State(state): State<ApiState>,
    Extension(session::SignedIn(user)): Extension<session::SignedIn>,
    query: Result<Json<LibraryBookQuery>, JsonRejection>,
) -> Result<Json<LibraryBookPage>, ApiFailure> {
    let Json(mut query) = query.map_err(|_| LibraryError::invalid("Invalid book query JSON"))?;
    if !matches!(query.limit, Some(0..=200)) {
        return Err(
            LibraryError::invalid("HTTP book queries require a limit between 0 and 200").into(),
        );
    }
    let accounts = state.access.accounts.clone();
    let served = state.access.served.clone();
    Ok(Json(
        run_read_resources(state, move |service, _, pages| {
            resolve_query_source(&accounts, &served, &user.id, &mut query)?;
            service.query_books_cached(pages, query)
        })
        .await?,
    ))
}

#[utoipa::path(post, path = "/api/v0/views/books", operation_id = "queryBookView",
    request_body = BookViewQuery,
    description = "One batched book view: a sorted page of books plus only the requested sidecars (facets, base total, base facets, filter fields). Pass the previous response's next_cursor with empty include to scroll sequentially, or offset for random jumps; a cursor whose query hash does not match is rejected with 400. HTTP requires an explicit limit between 0 and 200.",
    responses((status = 200, body = BookViewResponse), (status = 400, body = LibraryError),
        (status = 401, body = LibraryError), (status = 429, body = LibraryError), (status = 413, body = LibraryError),
        (status = 503, body = LibraryError), (status = 500, body = LibraryError)),
    security(("session" = [])))]
async fn query_book_view(
    State(state): State<ApiState>,
    Extension(session::SignedIn(user)): Extension<session::SignedIn>,
    request: Result<Json<BookViewQuery>, JsonRejection>,
) -> Result<Json<BookViewResponse>, ApiFailure> {
    let Json(mut request) = request.map_err(|_| LibraryError::invalid("Invalid book view JSON"))?;
    if !matches!(request.query.limit, Some(0..=200)) {
        return Err(
            LibraryError::invalid("HTTP book queries require a limit between 0 and 200").into(),
        );
    }
    let accounts = state.access.accounts.clone();
    let served = state.access.served.clone();
    Ok(Json(
        run_read_resources(state, move |service, filter_values, pages| {
            resolve_query_source(&accounts, &served, &user.id, &mut request.query)?;
            if let Some(base) = &mut request.base_query {
                resolve_query_source(&accounts, &served, &user.id, base)?;
            }
            service.query_book_view(filter_values, pages, request)
        })
        .await?,
    ))
}

#[utoipa::path(post, path = "/api/v0/views/subjects", operation_id = "querySubjectView",
    request_body = SubjectViewQuery,
    description = "A batched listing of subject values (authors, series, tags, publishers) with their book counts. Choose one kind or omit kind for all four in one response.",
    responses((status = 200, body = SubjectViewResponse), (status = 400, body = LibraryError),
        (status = 401, body = LibraryError), (status = 429, body = LibraryError), (status = 413, body = LibraryError),
        (status = 503, body = LibraryError), (status = 500, body = LibraryError)),
    security(("session" = [])))]
async fn query_subject_view(
    State(state): State<ApiState>,
    request: Result<Json<SubjectViewQuery>, JsonRejection>,
) -> Result<Json<SubjectViewResponse>, ApiFailure> {
    let Json(request) = request.map_err(|_| LibraryError::invalid("Invalid subject view JSON"))?;
    Ok(Json(
        run_read(state, move |service| service.query_subject_view(request)).await?,
    ))
}

#[utoipa::path(post, path = "/api/v0/books/facets", operation_id = "queryBookFacets",
    request_body = LibraryBookQuery,
    description = "Count the books a query matches by read state, series, language, format, tag and author. Each count leaves out the query's own filter on that dimension. Sort, limit and offset are ignored.",
    responses((status = 200, body = LibraryBookFacets), (status = 400, body = LibraryError),
        (status = 401, body = LibraryError), (status = 429, body = LibraryError), (status = 413, body = LibraryError),
        (status = 503, body = LibraryError), (status = 500, body = LibraryError)),
    security(("session" = [])))]
async fn query_book_facets(
    State(state): State<ApiState>,
    Extension(session::SignedIn(user)): Extension<session::SignedIn>,
    query: Result<Json<LibraryBookQuery>, JsonRejection>,
) -> Result<Json<LibraryBookFacets>, ApiFailure> {
    let Json(mut query) = query.map_err(|_| LibraryError::invalid("Invalid book query JSON"))?;
    let accounts = state.access.accounts.clone();
    let served = state.access.served.clone();
    Ok(Json(
        run_read_resources(state, move |service, cache, _| {
            resolve_query_source(&accounts, &served, &user.id, &mut query)?;
            service.query_book_facets(cache, query)
        })
        .await?,
    ))
}

/// The most values one HTTP filter value request lists.
const MAX_FILTER_VALUES: u32 = 1000;

#[utoipa::path(post, path = "/api/v0/books/filter-values", operation_id = "listFilterValues",
    request_body = FilterValuesQuery,
    description = "The values of one filter field (authors, series, tags, publishers, languages or formats) that the books a query keeps have, for the Filter menu. A field whose values combine by any of leaves its own included values out of the scope, so it can widen; one combining by all of keeps them. An optional search keeps values whose name contains it, best matches first. HTTP requires a limit between 1 and 1000. Sort, limit and offset of the book query are ignored.",
    responses((status = 200, body = FilterValuePage), (status = 400, body = LibraryError),
        (status = 401, body = LibraryError), (status = 429, body = LibraryError), (status = 413, body = LibraryError),
        (status = 503, body = LibraryError), (status = 500, body = LibraryError)),
    security(("session" = [])))]
async fn list_filter_values(
    State(state): State<ApiState>,
    Extension(session::SignedIn(user)): Extension<session::SignedIn>,
    request: Result<Json<FilterValuesQuery>, JsonRejection>,
) -> Result<Json<FilterValuePage>, ApiFailure> {
    let Json(mut request) =
        request.map_err(|_| LibraryError::invalid("Invalid filter values JSON"))?;
    if !matches!(request.limit, Some(1..=MAX_FILTER_VALUES)) {
        return Err(LibraryError::invalid(
            "HTTP filter value requests require a limit between 1 and 1000",
        )
        .into());
    }
    let accounts = state.access.accounts.clone();
    let served = state.access.served.clone();
    Ok(Json(
        run_read_resources(state, move |service, cache, _| {
            resolve_query_source(&accounts, &served, &user.id, &mut request.query)?;
            service.list_filter_values(cache, request)
        })
        .await?,
    ))
}

#[utoipa::path(post, path = "/api/v0/books/filter-fields", operation_id = "listFilterFields",
    request_body = LibraryBookQuery,
    description = "The filter fields with at least one value among the books a query keeps, each scoped as listFilterValues scopes it, in the Filter menu's order. Sort, limit and offset are ignored.",
    responses((status = 200, body = Vec<BookListField>), (status = 400, body = LibraryError),
        (status = 401, body = LibraryError), (status = 429, body = LibraryError), (status = 413, body = LibraryError),
        (status = 503, body = LibraryError), (status = 500, body = LibraryError)),
    security(("session" = [])))]
async fn list_filter_fields(
    State(state): State<ApiState>,
    Extension(session::SignedIn(user)): Extension<session::SignedIn>,
    query: Result<Json<LibraryBookQuery>, JsonRejection>,
) -> Result<Json<Vec<BookListField>>, ApiFailure> {
    let Json(mut query) = query.map_err(|_| LibraryError::invalid("Invalid book query JSON"))?;
    let accounts = state.access.accounts.clone();
    let served = state.access.served.clone();
    Ok(Json(
        run_read_resources(state, move |service, cache, _| {
            resolve_query_source(&accounts, &served, &user.id, &mut query)?;
            service.list_filter_fields(cache, query)
        })
        .await?,
    ))
}

#[utoipa::path(post, path = "/api/v0/books/matches", operation_id = "findBookMatches",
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
    let mut found = run_read(state, move |service| service.find_matches(&[candidate])).await?;
    let matches = found.pop().unwrap_or_default();
    #[cfg(debug_assertions)]
    eprintln!(
        "citadel_server debug=\"book matches\" candidate={described} matches={}",
        matches.len()
    );
    Ok(Json(matches))
}

#[utoipa::path(get, path = "/api/v0/books/{book_id}", operation_id = "getBook",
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
        run_read(state, move |service| service.get_book(&id)).await?,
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

#[utoipa::path(get, path = "/api/v0/library", operation_id = "getLibrary",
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

#[utoipa::path(get, path = "/api/v0/authors", operation_id = "listAuthors",
    responses((status = 200, body = Vec<citadel_core::LibraryAuthor>), (status = 401, body = LibraryError),
        (status = 503, body = LibraryError), (status = 500, body = LibraryError)), security(("session" = [])))]
async fn authors(
    State(state): State<ApiState>,
) -> Result<Json<Vec<citadel_core::LibraryAuthor>>, ApiFailure> {
    Ok(Json(
        run_read(state, |service| service.list_authors()).await?,
    ))
}

#[utoipa::path(get, path = "/api/v0/series", operation_id = "listSeries",
    responses((status = 200, body = Vec<citadel_core::contracts::LibrarySeries>), (status = 401, body = LibraryError),
        (status = 503, body = LibraryError), (status = 500, body = LibraryError)), security(("session" = [])))]
async fn series(
    State(state): State<ApiState>,
) -> Result<Json<Vec<citadel_core::contracts::LibrarySeries>>, ApiFailure> {
    Ok(Json(
        run_read(state, |service| service.list_series()).await?,
    ))
}

#[utoipa::path(get, path = "/api/v0/tags", operation_id = "listTags",
    responses((status = 200, body = Vec<citadel_core::contracts::LibraryTag>), (status = 401, body = LibraryError),
        (status = 503, body = LibraryError), (status = 500, body = LibraryError)), security(("session" = [])))]
async fn tags(
    State(state): State<ApiState>,
) -> Result<Json<Vec<citadel_core::contracts::LibraryTag>>, ApiFailure> {
    Ok(Json(run_read(state, |service| service.list_tags()).await?))
}

#[utoipa::path(get, path = "/api/v0/publishers", operation_id = "listPublishers",
    responses((status = 200, body = Vec<citadel_core::contracts::LibraryPublisher>), (status = 401, body = LibraryError),
        (status = 503, body = LibraryError), (status = 500, body = LibraryError)), security(("session" = [])))]
async fn publishers(
    State(state): State<ApiState>,
) -> Result<Json<Vec<citadel_core::contracts::LibraryPublisher>>, ApiFailure> {
    Ok(Json(
        run_read(state, |service| service.list_publishers()).await?,
    ))
}

#[utoipa::path(get, path = "/api/v0/custom-columns", operation_id = "listCustomColumns",
    responses((status = 200, body = Vec<citadel_core::contracts::custom_columns::CustomColumnDef>), (status = 401, body = LibraryError),
        (status = 503, body = LibraryError), (status = 500, body = LibraryError)), security(("session" = [])))]
async fn custom_columns(
    State(state): State<ApiState>,
) -> Result<Json<Vec<citadel_core::contracts::custom_columns::CustomColumnDef>>, ApiFailure> {
    Ok(Json(
        run_read(state, |service| service.list_custom_columns()).await?,
    ))
}

#[utoipa::path(get, path = "/api/v0/books/{book_id}/custom-values", operation_id = "getCustomValues",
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
        run_read(state, move |service| {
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

#[utoipa::path(post, path = "/api/v0/books/delete", operation_id = "deleteBooks",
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

#[utoipa::path(delete, path = "/api/v0/authors/{author_id}", operation_id = "deleteAuthor",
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

#[utoipa::path(post, path = "/api/v0/books/{book_id}/cover", operation_id = "setBookCoverFromMetadata",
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

#[utoipa::path(put, path = "/api/v0/books/{book_id}/cover", operation_id = "setBookCoverFromFile",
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
        .routes(routes!(query_book_view))
        .routes(routes!(query_subject_view))
        .routes(routes!(query_book_facets))
        .routes(routes!(list_filter_values))
        .routes(routes!(list_filter_fields))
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
        .routes(routes!(shelves::list, shelves::create))
        .routes(routes!(shelves::book_shelves))
        .routes(routes!(shelves::ensure_default))
        .routes(routes!(shelves::update, shelves::delete))
        .routes(routes!(shelves::rename))
        .routes(routes!(shelves::reorder))
        .routes(routes!(sources::connections))
        .routes(routes!(sources::feeds))
        .routes(routes!(sources::shelf_sources, sources::add_shelf_source))
        .routes(routes!(sources::copy_shelf_sources))
        .routes(routes!(sources::remove_shelf_source))
        .routes(routes!(sources::prepare_feed))
        .routes(routes!(sources::refresh))
}

/// Upload chunks stream to disk and cover images have their own size limit,
/// so they bypass the JSON request bounds.
fn chunk_routes() -> OpenApiRouter<ApiState> {
    OpenApiRouter::new()
        .routes(routes!(uploads::receive))
        .routes(routes!(set_cover_from_file))
}

pub fn openapi() -> OpenApi {
    let (_, mut schema) = routes()
        .merge(chunk_routes())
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
            "/api/v0/books/{book_id}/cover",
            "getBookCover",
            "image/jpeg",
            vec![],
        ),
        (
            "/api/v0/books/{book_id}/files/{format}/{filename}",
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
    let limits = Limits::new(API_CAPACITIES, request_class);
    let assets = citadel_opds::asset_routes(source, &limits, "/api/v0");
    let schema = openapi();
    let library = library
        .with_state(state.clone())
        .merge(assets)
        .route(
            "/api/v0/openapi.json",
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
                .layer(axum::middleware::from_fn(bound_requests))
                .merge(chunks),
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
    if path == "/api/v0/version" || (path == "/api/v0/setup" && *method == Method::GET) {
        return RequestClass::Public;
    }
    let book_file = path.starts_with("/api/v0/books/") && path.contains("/files/");
    let upload_chunk = path.starts_with("/api/v0/uploads/") && path.ends_with("/content");
    let cover_upload =
        *method == Method::PUT && path.starts_with("/api/v0/books/") && path.ends_with("/cover");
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
            "/api/v0/version",
            axum::routing::get(|| async { server::version_json() }),
        )
        .route(
            "/api/v0/{*rest}",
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

// JSON requests are small: buffer the body (even when chunked) under the
// deadline so slow clients can't hold handlers, then bound the handler too.
// Asset responses only need their headers within the deadline.
async fn bound_requests(request: Request, next: Next) -> Response {
    let (parts, body) = request.into_parts();
    let body = match tokio::time::timeout(REQUEST_DEADLINE, to_bytes(body, JSON_BODY_BYTES)).await {
        Ok(Ok(bytes)) => bytes,
        Ok(Err(_)) => return StatusCode::PAYLOAD_TOO_LARGE.into_response(),
        Err(_) => return ApiFailure(LibraryError::unavailable()).into_response(),
    };
    match tokio::time::timeout(
        REQUEST_DEADLINE,
        next.run(Request::from_parts(parts, Body::from(body))),
    )
    .await
    {
        Ok(response) => response,
        Err(_) => ApiFailure(LibraryError::unavailable()).into_response(),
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
