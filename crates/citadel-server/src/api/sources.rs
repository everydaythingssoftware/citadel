//! Source connections, feeds, shelf sources and manual refresh for the
//! signed-in reader (ADR 0023, ADR 0024). Like shelves, these routes are
//! scoped to the reader and never change the Calibre library.
use axum::{
    extract::{rejection::JsonRejection, Extension, Path, State},
    http::{header, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use citadel_core::{
    contracts::{
        NewShelfSource, PreparedSourceFeed, ShelfSourceStatus, ShelfSourcesCopy, SourceConnection,
        SourceSnapshot,
    },
    error::{LibraryError, LibraryErrorCode},
    sources::{unix_now, SourceError, SourceService},
    store::CitadelStore,
    vault::Vault,
};
use citadel_metadata::MetadataClient;

use super::{session::SignedIn, ApiState};

fn served_library(state: &ApiState) -> Result<String, SourceFailure> {
    state
        .access
        .served
        .library_id()
        .ok_or_else(|| SourceFailure(crate::served::no_library_yet().into()))
}

pub(super) struct SourceFailure(pub(super) SourceError);

impl From<SourceError> for SourceFailure {
    fn from(error: SourceError) -> Self {
        Self(error)
    }
}

impl IntoResponse for SourceFailure {
    fn into_response(self) -> Response {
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
        let message = if self.0.code == LibraryErrorCode::Internal {
            "Library operation failed".into()
        } else {
            self.0.message
        };
        let error = LibraryError {
            code: self.0.code,
            message,
        };
        let mut response = (status, Json(error)).into_response();
        let retry_after = self
            .0
            .retry_after_secs
            .or((status == StatusCode::SERVICE_UNAVAILABLE).then_some(1));
        if let Some(seconds) = retry_after {
            response.headers_mut().insert(
                header::RETRY_AFTER,
                HeaderValue::from_str(&seconds.max(1).to_string())
                    .expect("digits are a header value"),
            );
        }
        response
    }
}

async fn blocking_source<T: Send + 'static>(
    state: &ApiState,
    operation: impl FnOnce(&CitadelStore, &Vault, &MetadataClient) -> Result<T, SourceError>
        + Send
        + 'static,
) -> Result<T, SourceFailure> {
    let permit = state
        .work
        .clone()
        .try_acquire_owned()
        .map_err(|_| SourceFailure(SourceError::unavailable("Library unavailable")))?;
    let accounts = state.access.accounts.clone();
    let vault = state.secrets.clone();
    let client = state.metadata.client();
    tokio::task::spawn_blocking(move || {
        let _permit = permit;
        operation(&accounts, &vault, &client)
    })
    .await
    .map_err(|_| SourceFailure(SourceError::unavailable("Library unavailable")))?
    .map_err(SourceFailure::from)
}

fn body<T>(request: Result<Json<T>, JsonRejection>, what: &str) -> Result<T, SourceFailure> {
    request
        .map(|Json(body)| body)
        .map_err(|_| SourceFailure(SourceError::invalid(format!("Invalid {what} JSON"))))
}

#[utoipa::path(get, path = "/api/v0/sources/connections", operation_id = "listSourceConnections",
    description = "The signed-in reader's connected sources that can feed shelves.",
    responses((status = 200, body = Vec<SourceConnection>), (status = 401, body = LibraryError),
        (status = 503, body = LibraryError), (status = 500, body = LibraryError)),
    security(("session" = [])))]
pub(super) async fn connections(
    State(state): State<ApiState>,
    Extension(SignedIn(user)): Extension<SignedIn>,
) -> Result<Json<Vec<SourceConnection>>, SourceFailure> {
    let connections = blocking_source(&state, move |accounts, vault, client| {
        SourceService::new(accounts, vault, client).list_connections(&user.id)
    })
    .await?;
    Ok(Json(connections))
}

#[utoipa::path(get, path = "/api/v0/sources/{source}/feeds", operation_id = "listSourceFeeds",
    params(("source" = String, Path, description = "Source ID")),
    description = "List the feeds one connected source offers the signed-in reader.",
    responses((status = 200, body = Vec<citadel_core::contracts::Feed>),
        (status = 400, body = LibraryError), (status = 401, body = LibraryError),
        (status = 429, body = LibraryError), (status = 503, body = LibraryError),
        (status = 500, body = LibraryError)),
    security(("session" = [])))]
pub(super) async fn feeds(
    State(state): State<ApiState>,
    Extension(SignedIn(user)): Extension<SignedIn>,
    Path(source): Path<String>,
) -> Result<Json<Vec<citadel_core::contracts::Feed>>, SourceFailure> {
    let client = state.metadata.client();
    let service = SourceService::new(&state.access.accounts, &state.secrets, &*client);
    let feeds = service.list_feeds(&user.id, &source).await?;
    Ok(Json(feeds))
}

#[utoipa::path(get, path = "/api/v0/shelves/{shelf_id}/sources", operation_id = "listShelfSources",
    params(("shelf_id" = String, Path, description = "Shelf ID")),
    description = "The signed-in reader's sources on a shelf, with snapshot state and unmatched entries.",
    responses((status = 200, body = Vec<ShelfSourceStatus>), (status = 401, body = LibraryError),
        (status = 404, body = LibraryError), (status = 503, body = LibraryError),
        (status = 500, body = LibraryError)),
    security(("session" = [])))]
pub(super) async fn shelf_sources(
    State(state): State<ApiState>,
    Extension(SignedIn(user)): Extension<SignedIn>,
    Path(shelf_id): Path<String>,
) -> Result<Json<Vec<ShelfSourceStatus>>, SourceFailure> {
    let statuses = blocking_source(&state, move |accounts, vault, client| {
        SourceService::new(accounts, vault, client).shelf_source_status(&user.id, &shelf_id)
    })
    .await?;
    Ok(Json(statuses))
}

#[utoipa::path(post, path = "/api/v0/shelves/{shelf_id}/sources", operation_id = "addShelfSource",
    params(("shelf_id" = String, Path, description = "Shelf ID")),
    request_body = NewShelfSource,
    description = "Attach one of the reader's source feeds to a shelf, creating or refreshing its snapshot and matching it to the shelf's library.",
    responses((status = 201, body = ShelfSourceStatus), (status = 400, body = LibraryError),
        (status = 401, body = LibraryError), (status = 404, body = LibraryError),
        (status = 409, body = LibraryError), (status = 429, body = LibraryError),
        (status = 503, body = LibraryError), (status = 500, body = LibraryError)),
    security(("session" = [])))]
pub(super) async fn add_shelf_source(
    State(state): State<ApiState>,
    Extension(SignedIn(user)): Extension<SignedIn>,
    Path(shelf_id): Path<String>,
    request: Result<Json<NewShelfSource>, JsonRejection>,
) -> Result<(StatusCode, Json<ShelfSourceStatus>), SourceFailure> {
    let input = body(request, "shelf source")?;
    let client = state.metadata.client();
    let service = SourceService::new(&state.access.accounts, &state.secrets, &*client);
    let added = service
        .add_shelf_source(
            &user.id,
            &shelf_id,
            &input.source.0,
            &input.feed_id,
            unix_now(),
        )
        .await?;
    Ok((StatusCode::CREATED, Json(added)))
}

#[utoipa::path(post, path = "/api/v0/shelves/{shelf_id}/sources/copy",
    operation_id = "copyShelfSources",
    params(("shelf_id" = String, Path, description = "Shelf ID that takes the feeds")),
    request_body = ShelfSourcesCopy,
    description = "Link a shelf to every source feed another of the reader's shelves uses, in the same order, reusing their snapshots. Fetches nothing.",
    responses((status = 200, body = Vec<ShelfSourceStatus>), (status = 400, body = LibraryError),
        (status = 401, body = LibraryError), (status = 404, body = LibraryError),
        (status = 503, body = LibraryError), (status = 500, body = LibraryError)),
    security(("session" = [])))]
pub(super) async fn copy_shelf_sources(
    State(state): State<ApiState>,
    Extension(SignedIn(user)): Extension<SignedIn>,
    Path(shelf_id): Path<String>,
    request: Result<Json<ShelfSourcesCopy>, JsonRejection>,
) -> Result<Json<Vec<ShelfSourceStatus>>, SourceFailure> {
    let input = body(request, "shelf sources copy")?;
    let statuses = blocking_source(&state, move |accounts, vault, client| {
        SourceService::new(accounts, vault, client).copy_shelf_sources(
            &user.id,
            &input.from_shelf_id,
            &shelf_id,
            unix_now(),
        )
    })
    .await?;
    Ok(Json(statuses))
}

#[utoipa::path(delete, path = "/api/v0/shelves/{shelf_id}/sources/{source}/{feed_id}",
    operation_id = "removeShelfSource",
    params(("shelf_id" = String, Path, description = "Shelf ID"),
        ("source" = String, Path, description = "Source ID"),
        ("feed_id" = String, Path, description = "Feed ID")),
    description = "Detach a source feed from a shelf without touching the library or other shelves.",
    responses((status = 204), (status = 401, body = LibraryError),
        (status = 404, body = LibraryError), (status = 503, body = LibraryError),
        (status = 500, body = LibraryError)),
    security(("session" = [])))]
pub(super) async fn remove_shelf_source(
    State(state): State<ApiState>,
    Extension(SignedIn(user)): Extension<SignedIn>,
    Path((shelf_id, source, feed_id)): Path<(String, String, String)>,
) -> Result<StatusCode, SourceFailure> {
    blocking_source(&state, move |accounts, vault, client| {
        SourceService::new(accounts, vault, client)
            .remove_shelf_source(&user.id, &shelf_id, &source, &feed_id)
    })
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(post, path = "/api/v0/sources/{source}/feeds/{feed_id}/prepare",
    operation_id = "prepareSourceFeed",
    params(("source" = String, Path, description = "Source ID"),
        ("feed_id" = String, Path, description = "Feed ID")),
    description = "Ensure a feed snapshot is fresh, match it against the served library and report its state without linking it to a shelf.",
    responses((status = 200, body = PreparedSourceFeed), (status = 400, body = LibraryError),
        (status = 401, body = LibraryError), (status = 404, body = LibraryError),
        (status = 429, body = LibraryError), (status = 503, body = LibraryError),
        (status = 500, body = LibraryError)),
    security(("session" = [])))]
pub(super) async fn prepare_feed(
    State(state): State<ApiState>,
    Extension(SignedIn(user)): Extension<SignedIn>,
    Path((source, feed_id)): Path<(String, String)>,
) -> Result<Json<PreparedSourceFeed>, SourceFailure> {
    let library_id = served_library(&state)?;
    let client = state.metadata.client();
    let service = SourceService::new(&state.access.accounts, &state.secrets, &*client);
    let prepared = service
        .prepare_feed(&user.id, &library_id, &source, &feed_id, unix_now())
        .await?;
    Ok(Json(prepared))
}

#[utoipa::path(post, path = "/api/v0/sources/{source}/feeds/{feed_id}/refresh",
    operation_id = "refreshShelfSource",
    params(("source" = String, Path, description = "Source ID"),
        ("feed_id" = String, Path, description = "Feed ID")),
    description = "Refresh one feed snapshot now. Capped per reader and source; over the cap answers 429 with Retry-After.",
    responses((status = 200, body = SourceSnapshot), (status = 400, body = LibraryError),
        (status = 401, body = LibraryError), (status = 404, body = LibraryError),
        (status = 429, body = LibraryError), (status = 503, body = LibraryError),
        (status = 500, body = LibraryError)),
    security(("session" = [])))]
pub(super) async fn refresh(
    State(state): State<ApiState>,
    Extension(SignedIn(user)): Extension<SignedIn>,
    Path((source, feed_id)): Path<(String, String)>,
) -> Result<Json<SourceSnapshot>, SourceFailure> {
    let client = state.metadata.client();
    let service = SourceService::new(&state.access.accounts, &state.secrets, &*client);
    let snapshot = service
        .refresh(&user.id, &source, &feed_id, unix_now())
        .await?;
    Ok(Json(snapshot))
}
