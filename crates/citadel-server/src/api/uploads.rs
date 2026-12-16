//! Staged book uploads. A browser declares a file, sends it in chunks that
//! stream straight to disk, and gets back the metadata and cover read from
//! it for review. Staged files live in the server's state directory, never
//! inside the library. An unfinished upload expires once it goes idle; a
//! finished one waits a fixed review window for the user to add or skip it.
//! A small record beside each file lets uploads survive a server restart.
use std::{
    collections::HashMap,
    io::Cursor,
    path::{Path as FsPath, PathBuf},
    sync::{Arc, Mutex, Weak},
    time::{Duration, SystemTime},
};

use axum::{
    body::Body,
    extract::{rejection::JsonRejection, Path, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Extension, Json,
};
use chrono::{DateTime, Utc};
use citadel_core::{
    contracts::BookMatch,
    error::{LibraryError, LibraryErrorCode},
    pdf_cover,
    staging::{book_format, read_book_file, AddTo, CommitUpload, StagedBook},
    store::LibraryPermission,
};
use futures_util::StreamExt;
use image::ImageReader;
use libcalibre::{book_file, mime_type::MimeType};
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncSeekExt, AsyncWriteExt};

use super::{ensure_can_edit, session::SignedIn, thumbnails::resized_jpeg, ApiFailure, ApiState};

const MIB: u64 = 1024 * 1024;
/// An unfinished upload that receives nothing for this long is discarded.
const IDLE_EXPIRY: Duration = Duration::from_secs(60 * 60);
const SWEEP_INTERVAL: Duration = Duration::from_secs(60);
/// A chunk that sends nothing for this long is abandoned.
const IDLE_TIMEOUT: Duration = Duration::from_secs(30);
const MAX_FILE_NAME_CHARS: usize = 255;
const UPLOAD_OFFSET: &str = "upload-offset";
/// The longest a view waits for the library to say which books it may
/// already have.
const FLAG_WAIT: Duration = Duration::from_secs(2);

/// `api.uploads` in the server config. Chunks stay well under reverse-proxy
/// body limits so the total size is Citadel's own choice.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct UploadConfig {
    pub max_file_bytes: u64,
    pub chunk_bytes: u64,
    pub max_staged_bytes: u64,
    pub max_uploads_per_user: usize,
    /// How long a finished upload waits for the user to add or skip it.
    pub review_hours: u64,
}

impl Default for UploadConfig {
    fn default() -> Self {
        Self {
            max_file_bytes: 200 * MIB,
            chunk_bytes: 8 * MIB,
            max_staged_bytes: 2048 * MIB,
            max_uploads_per_user: 100,
            review_hours: 24,
        }
    }
}

impl UploadConfig {
    pub(crate) fn validate(&self) -> Result<(), String> {
        if !(64 * 1024..=64 * MIB).contains(&self.chunk_bytes) {
            return Err(
                "api.uploads.chunkBytes must be between 65536 (64 KiB) and 67108864 (64 MiB)"
                    .into(),
            );
        }
        if self.max_file_bytes == 0 {
            return Err("api.uploads.maxFileBytes must be at least 1".into());
        }
        if self.max_staged_bytes < self.max_file_bytes {
            return Err("api.uploads.maxStagedBytes must be at least maxFileBytes".into());
        }
        if self.max_uploads_per_user == 0 {
            return Err("api.uploads.maxUploadsPerUser must be at least 1".into());
        }
        if !(1..=24 * 365).contains(&self.review_hours) {
            return Err("api.uploads.reviewHours must be between 1 and 8760 (a year)".into());
        }
        Ok(())
    }

    fn review_window(&self) -> Duration {
        Duration::from_secs(self.review_hours * 60 * 60)
    }
}

/// The uploads in progress and the directory holding their files.
pub struct Staging {
    directory: PathBuf,
    config: UploadConfig,
    uploads: Mutex<HashMap<String, Upload>>,
    /// Signalled whenever an upload stops being busy.
    released: tokio::sync::Notify,
    now: Box<dyn Fn() -> SystemTime + Send + Sync>,
}

struct Upload {
    user_id: String,
    library_id: String,
    file_name: String,
    extension: String,
    format: MimeType,
    size: u64,
    received: u64,
    last_active: SystemTime,
    /// A chunk is being written or the upload is being added to the
    /// library; one thing at a time.
    busy: bool,
    book: Option<StagedBook>,
    /// When the file was read; the review window counts from here.
    ready_at: Option<SystemTime>,
}

/// What survives a restart: everything but the received byte count, which
/// is the staged file's length.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UploadRecord {
    user_id: String,
    library_id: String,
    file_name: String,
    extension: String,
    size: u64,
    #[serde(deserialize_with = "recorded_book")]
    book: Option<StagedBook>,
    ready_at: Option<DateTime<Utc>>,
}

/// A recorded book, with its match keys worked out again: records written
/// before books had them still restore.
fn recorded_book<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<StagedBook>, D::Error> {
    let Some(mut book) = Option::<serde_json::Value>::deserialize(deserializer)? else {
        return Ok(None);
    };
    if let Some(fields) = book.as_object_mut() {
        fields
            .entry("matchKeys")
            .or_insert_with(|| serde_json::json!({}));
    }
    serde_json::from_value::<StagedBook>(book)
        .map(|book| Some(book.with_match_keys()))
        .map_err(serde::de::Error::custom)
}

#[derive(Serialize, utoipa::ToSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct UploadList {
    max_file_bytes: u64,
    chunk_bytes: u64,
    /// How long a finished upload waits to be added or skipped.
    review_seconds: u64,
    uploads: Vec<StagedUpload>,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct CreateUpload {
    /// The file's name, which decides its format by extension.
    file_name: String,
    /// The file's total size in bytes.
    size: u64,
}

#[derive(Serialize, utoipa::ToSchema)]
#[serde(rename_all = "camelCase")]
pub(super) struct StagedUpload {
    id: String,
    file_name: String,
    size: u64,
    received_bytes: u64,
    /// Present once every byte has arrived and the file has been read.
    book: Option<StagedBook>,
    /// Books the library may already hold, strongest match first. Best
    /// effort: empty when there are none or the library was too busy to say.
    matches: Vec<BookMatch>,
    /// When the server discards the upload: a fixed review deadline once the
    /// file has been read, otherwise an hour after its last chunk.
    expires_at: DateTime<Utc>,
}

fn failure(code: LibraryErrorCode, message: impl Into<String>) -> ApiFailure {
    LibraryError::new(code, message).into()
}

fn not_found() -> ApiFailure {
    failure(LibraryErrorCode::NotFound, "Upload not found")
}

impl Staging {
    /// Opens the staging directory and restores the uploads recorded there by
    /// an earlier run. Anything without a usable record is removed.
    pub fn open(directory: PathBuf, config: UploadConfig) -> Result<Arc<Self>, String> {
        Self::open_with_clock(directory, config, Box::new(SystemTime::now))
    }

    fn open_with_clock(
        directory: PathBuf,
        config: UploadConfig,
        now: Box<dyn Fn() -> SystemTime + Send + Sync>,
    ) -> Result<Arc<Self>, String> {
        let describe =
            |error: std::io::Error| format!("could not prepare {}: {error}", directory.display());
        create_private_dir(&directory).map_err(describe)?;
        let mut records = Vec::new();
        for entry in std::fs::read_dir(&directory).map_err(describe)? {
            let path = entry.map_err(describe)?.path();
            if path.is_dir() {
                std::fs::remove_dir_all(&path).map_err(describe)?;
                continue;
            }
            if path
                .extension()
                .is_some_and(|extension| extension == "partial")
            {
                std::fs::remove_file(&path).map_err(describe)?;
                continue;
            }
            let id = path
                .file_name()
                .and_then(|name| name.to_str())
                .and_then(|name| name.strip_suffix(".json"))
                .filter(|id| is_upload_id(id));
            if let Some(id) = id {
                match std::fs::read(&path)
                    .ok()
                    .and_then(|bytes| serde_json::from_slice::<UploadRecord>(&bytes).ok())
                {
                    Some(record) => records.push((id.to_string(), record)),
                    None => std::fs::remove_file(&path).map_err(describe)?,
                }
            }
        }
        let staging = Self {
            released: tokio::sync::Notify::new(),
            directory,
            config,
            uploads: Mutex::default(),
            now,
        };
        let restored: HashMap<String, Upload> = records
            .into_iter()
            .filter_map(|(id, record)| {
                let upload = staging.restore(&id, record)?;
                Some((id, upload))
            })
            .collect();
        *staging
            .uploads
            .lock()
            .map_err(|_| "staging lock poisoned")? = restored;
        staging.sweep();
        Ok(Arc::new(staging))
    }

    /// Rebuilds an upload from its record and file, or `None` when it can't
    /// continue: its file is missing or inconsistent, or its time is up.
    fn restore(&self, id: &str, record: UploadRecord) -> Option<Upload> {
        let format = MimeType::from_file_extension(&record.extension)?;
        let path = self.book_path(id, &record.extension);
        let mut received = std::fs::metadata(&path).ok()?.len();
        if received > record.size || (record.book.is_some() && received != record.size) {
            return None;
        }
        if record.book.is_none() {
            // A crash can leave a whole file that was never read; it would
            // need re-reading that nothing triggers, so it starts over.
            if received == record.size {
                received = 0;
            }
            let needed = (book_file::CONTENT_CHECK_BYTES as u64).min(record.size);
            if received < needed {
                received = 0;
            } else {
                let mut head = vec![0; needed as usize];
                let mut file = std::fs::File::open(&path).ok()?;
                std::io::Read::read_exact(&mut file, &mut head).ok()?;
                if !book_file::content_matches(format, &head) {
                    return None;
                }
            }
            std::fs::OpenOptions::new()
                .write(true)
                .open(&path)
                .and_then(|file| file.set_len(received))
                .ok()?;
        }
        let upload = Upload {
            user_id: record.user_id,
            library_id: record.library_id,
            file_name: record.file_name,
            extension: record.extension,
            format,
            size: record.size,
            received,
            last_active: (self.now)(),
            busy: false,
            book: record.book,
            ready_at: record.ready_at.map(SystemTime::from),
        };
        let expired = (self.now)() >= upload.expires_at(&self.config);
        (!expired).then_some(upload)
    }

    /// Writes the upload's record beside its file so it survives a restart.
    fn persist(&self, id: &str, upload: &Upload) {
        let record = UploadRecord {
            user_id: upload.user_id.clone(),
            library_id: upload.library_id.clone(),
            file_name: upload.file_name.clone(),
            extension: upload.extension.clone(),
            size: upload.size,
            book: upload.book.clone(),
            ready_at: upload.ready_at.map(DateTime::<Utc>::from),
        };
        let Ok(bytes) = serde_json::to_vec(&record) else {
            return;
        };
        let temporary = self.directory.join(format!("{id}.json.partial"));
        if write_private(&temporary, &bytes).is_ok() {
            let _ = std::fs::rename(&temporary, self.record_path(id));
        }
    }

    /// Sweeps expired uploads every minute until the staging area is dropped.
    pub(crate) fn spawn_sweeper(self: &Arc<Self>) {
        let staging = Arc::downgrade(self);
        tokio::spawn(async move {
            let mut interval = tokio::time::interval(SWEEP_INTERVAL);
            interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
            loop {
                interval.tick().await;
                let Some(staging) = Weak::upgrade(&staging) else {
                    break;
                };
                let _ = tokio::task::spawn_blocking(move || staging.sweep()).await;
            }
        });
    }

    /// Removes uploads past their expiry, and any file that belongs to no
    /// upload (one whose removal failed earlier).
    fn sweep(&self) {
        let now = (self.now)();
        let live: Vec<String> = {
            let Ok(mut uploads) = self.uploads.lock() else {
                return;
            };
            uploads.retain(|_, upload| upload.busy || now < upload.expires_at(&self.config));
            uploads.keys().cloned().collect()
        };
        let Ok(entries) = std::fs::read_dir(&self.directory) else {
            return;
        };
        for path in entries.flatten().map(|entry| entry.path()) {
            let id = path
                .file_name()
                .and_then(|name| name.to_str())
                .and_then(|name| name.split('.').next());
            if !id.is_some_and(|id| live.iter().any(|live| live == id)) {
                let _ = std::fs::remove_file(&path);
            }
        }
    }

    fn book_path(&self, id: &str, extension: &str) -> PathBuf {
        self.directory.join(format!("{id}.{extension}"))
    }

    fn cover_path(&self, id: &str) -> PathBuf {
        self.directory.join(format!("{id}.cover.jpg"))
    }

    /// A PDF's rendered first page at full size, kept to add with the book.
    fn rendered_cover_path(&self, id: &str) -> PathBuf {
        self.directory.join(format!("{id}.page.jpg"))
    }

    fn record_path(&self, id: &str) -> PathBuf {
        self.directory.join(format!("{id}.json"))
    }

    fn remove_files(&self, id: &str, extension: &str) {
        let _ = std::fs::remove_file(self.record_path(id));
        let _ = std::fs::remove_file(self.book_path(id, extension));
        let _ = std::fs::remove_file(self.cover_path(id));
        let _ = std::fs::remove_file(self.rendered_cover_path(id));
    }

    /// Runs `update` on an upload the user owns, marking it active. Activity
    /// keeps an unfinished upload alive; a finished one keeps its deadline.
    fn with_upload<T>(
        &self,
        id: &str,
        user: &Owner,
        update: impl FnOnce(&mut Upload) -> Result<T, ApiFailure>,
    ) -> Result<T, ApiFailure> {
        let mut uploads = self
            .uploads
            .lock()
            .map_err(|_| LibraryError::unavailable())?;
        let upload = uploads
            .get_mut(id)
            .filter(|upload| user.owns(upload))
            .ok_or_else(not_found)?;
        upload.last_active = (self.now)();
        update(upload)
    }
}

#[cfg(unix)]
fn create_private_dir(directory: &FsPath) -> std::io::Result<()> {
    use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
    std::fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(directory)?;
    std::fs::set_permissions(directory, std::fs::Permissions::from_mode(0o700))
}

#[cfg(not(unix))]
fn create_private_dir(directory: &FsPath) -> std::io::Result<()> {
    std::fs::create_dir_all(directory)
}

fn write_private(path: &FsPath, bytes: &[u8]) -> std::io::Result<()> {
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    std::io::Write::write_all(&mut options.open(path)?, bytes)
}

struct Owner {
    user_id: String,
    library_id: String,
}

impl Owner {
    fn new(state: &ApiState, user: &SignedIn) -> Self {
        Self {
            user_id: user.0.id.clone(),
            library_id: state.access.served.library_id().unwrap_or_default(),
        }
    }

    fn owns(&self, upload: &Upload) -> bool {
        upload.user_id == self.user_id && upload.library_id == self.library_id
    }
}

impl Upload {
    fn expires_at(&self, config: &UploadConfig) -> SystemTime {
        match self.ready_at {
            Some(ready_at) => ready_at + config.review_window(),
            None => self.last_active + IDLE_EXPIRY,
        }
    }

    fn view(&self, id: &str, config: &UploadConfig) -> StagedUpload {
        StagedUpload {
            id: id.to_string(),
            file_name: self.file_name.clone(),
            size: self.size,
            received_bytes: self.received,
            book: self.book.clone(),
            matches: Vec::new(),
            expires_at: self.expires_at(config).into(),
        }
    }
}

/// Upload IDs are server-generated simple UUIDs.
fn is_upload_id(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|byte| byte.is_ascii_hexdigit())
}

/// The name a browser gave the file, reduced to its final component.
fn file_name(raw: &str) -> Result<(String, String, MimeType), ApiFailure> {
    let name = raw.rsplit(['/', '\\']).next().unwrap_or_default().trim();
    if name.is_empty() || name.chars().count() > MAX_FILE_NAME_CHARS || name.contains('\0') {
        return Err(LibraryError::invalid("Invalid file name").into());
    }
    let (extension, format) = book_format(name)?;
    Ok((name.to_string(), extension, format))
}

#[utoipa::path(get, path = "/api/v0/uploads", operation_id = "listUploads",
    responses((status = 200, body = UploadList), (status = 401, body = LibraryError)),
    security(("session" = [])))]
pub(super) async fn list(
    State(state): State<ApiState>,
    Extension(user): Extension<SignedIn>,
) -> Result<Json<UploadList>, ApiFailure> {
    let staging = &state.uploads;
    let owner = Owner::new(&state, &user);
    let mut uploads: Vec<StagedUpload> = staging
        .uploads
        .lock()
        .map_err(|_| LibraryError::unavailable())?
        .iter()
        .filter(|(_, upload)| owner.owns(upload))
        .map(|(id, upload)| upload.view(id, &staging.config))
        .collect();
    list_matches(&state, &mut uploads).await;
    Ok(Json(UploadList {
        max_file_bytes: staging.config.max_file_bytes,
        chunk_bytes: staging.config.chunk_bytes,
        review_seconds: staging.config.review_window().as_secs(),
        uploads,
    }))
}

#[utoipa::path(post, path = "/api/v0/uploads", operation_id = "createUpload",
    request_body = CreateUpload,
    responses((status = 201, body = StagedUpload), (status = 400, body = LibraryError),
        (status = 401, body = LibraryError), (status = 403, body = LibraryError), (status = 413, body = LibraryError),
        (status = 507, body = LibraryError)),
    security(("session" = [])))]
pub(super) async fn create(
    State(state): State<ApiState>,
    Extension(user): Extension<SignedIn>,
    Extension(permission): Extension<LibraryPermission>,
    input: Result<Json<CreateUpload>, JsonRejection>,
) -> Result<(StatusCode, Json<StagedUpload>), ApiFailure> {
    let Json(input) = input.map_err(|_| LibraryError::invalid("Invalid upload JSON"))?;
    ensure_can_edit(&state, permission)?;
    let (file_name, extension, format) = file_name(&input.file_name)?;
    let staging = &state.uploads;
    if input.size == 0 {
        return Err(LibraryError::invalid("The file is empty").into());
    }
    if input.size > staging.config.max_file_bytes {
        return Err(failure(
            LibraryErrorCode::TooLarge,
            format!(
                "Files can be at most {} MiB",
                staging.config.max_file_bytes / MIB
            ),
        ));
    }
    let owner = Owner::new(&state, &user);
    let mut uploads = staging
        .uploads
        .lock()
        .map_err(|_| LibraryError::unavailable())?;
    if uploads.values().filter(|upload| owner.owns(upload)).count()
        >= staging.config.max_uploads_per_user
    {
        return Err(failure(
            LibraryErrorCode::StorageFull,
            "Finish or cancel an upload before starting another",
        ));
    }
    // Reserve the declared size so concurrent uploads can't overrun the budget.
    let reserved: u64 = uploads.values().map(|upload| upload.size).sum();
    if reserved + input.size > staging.config.max_staged_bytes {
        return Err(failure(
            LibraryErrorCode::StorageFull,
            "The server has no room for this upload right now",
        ));
    }
    let id = uuid::Uuid::new_v4().simple().to_string();
    let upload = Upload {
        user_id: owner.user_id,
        library_id: owner.library_id,
        file_name,
        extension,
        format,
        size: input.size,
        received: 0,
        last_active: (staging.now)(),
        busy: false,
        book: None,
        ready_at: None,
    };
    let view = upload.view(&id, &staging.config);
    staging.persist(&id, &upload);
    uploads.insert(id, upload);
    Ok((StatusCode::CREATED, Json(view)))
}

#[utoipa::path(get, path = "/api/v0/uploads/{upload_id}", operation_id = "getUpload",
    params(("upload_id" = String, Path, description = "Upload ID")),
    responses((status = 200, body = StagedUpload), (status = 401, body = LibraryError),
        (status = 404, body = LibraryError)),
    security(("session" = [])))]
pub(super) async fn get(
    State(state): State<ApiState>,
    Extension(user): Extension<SignedIn>,
    Path(id): Path<String>,
) -> Result<Json<StagedUpload>, ApiFailure> {
    let owner = Owner::new(&state, &user);
    let staging = &state.uploads;
    let mut view =
        staging.with_upload(&id, &owner, |upload| Ok(upload.view(&id, &staging.config)))?;
    list_matches(&state, std::slice::from_mut(&mut view)).await;
    Ok(Json(view))
}

#[utoipa::path(delete, path = "/api/v0/uploads/{upload_id}", operation_id = "cancelUpload",
    params(("upload_id" = String, Path, description = "Upload ID")),
    responses((status = 204, description = "Upload cancelled"), (status = 401, body = LibraryError),
        (status = 404, body = LibraryError), (status = 409, body = LibraryError)),
    security(("session" = [])))]
pub(super) async fn cancel(
    State(state): State<ApiState>,
    Extension(user): Extension<SignedIn>,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiFailure> {
    let owner = Owner::new(&state, &user);
    let staging = &state.uploads;
    let extension = {
        let mut uploads = staging
            .uploads
            .lock()
            .map_err(|_| LibraryError::unavailable())?;
        let upload = uploads
            .get(&id)
            .filter(|upload| owner.owns(upload))
            .ok_or_else(not_found)?;
        if upload.busy {
            return Err(failure(
                LibraryErrorCode::Conflict,
                "A chunk is still being received",
            ));
        }
        let extension = upload.extension.clone();
        uploads.remove(&id);
        extension
    };
    staging.remove_files(&id, &extension);
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(get, path = "/api/v0/uploads/{upload_id}/cover", operation_id = "getUploadCover",
    params(("upload_id" = String, Path, description = "Upload ID")),
    responses((status = 200, content_type = "image/jpeg", body = Vec<u8>),
        (status = 401, body = LibraryError), (status = 404, body = LibraryError)),
    security(("session" = [])))]
pub(super) async fn cover(
    State(state): State<ApiState>,
    Extension(user): Extension<SignedIn>,
    Path(id): Path<String>,
) -> Result<Response, ApiFailure> {
    let owner = Owner::new(&state, &user);
    let has_cover = state.uploads.with_upload(&id, &owner, |upload| {
        Ok(upload
            .book
            .as_ref()
            .is_some_and(|book| book.cover_url.is_some()))
    })?;
    if !has_cover {
        return Err(not_found());
    }
    let bytes = tokio::fs::read(state.uploads.cover_path(&id))
        .await
        .map_err(|_| not_found())?;
    Ok((
        [
            (header::CONTENT_TYPE, "image/jpeg"),
            (header::CACHE_CONTROL, "private, no-store"),
        ],
        bytes,
    )
        .into_response())
}

/// Releases uploads claimed for adding to the library, unless they were
/// added.
struct Committing {
    staging: Arc<Staging>,
    ids: Vec<String>,
}

impl Drop for Committing {
    fn drop(&mut self) {
        if let Ok(mut uploads) = self.staging.uploads.lock() {
            for id in &self.ids {
                if let Some(upload) = uploads.get_mut(id) {
                    upload.busy = false;
                    upload.last_active = (self.staging.now)();
                }
            }
        }
        self.staging.released.notify_waiters();
    }
}

impl Staging {
    /// Claims finished uploads the user owns for adding, all or none,
    /// returning each one's file and extension in order.
    fn claim(
        self: &Arc<Self>,
        ids: &[String],
        owner: &Owner,
    ) -> Result<(Committing, Vec<(PathBuf, String)>), ApiFailure> {
        let mut uploads = self
            .uploads
            .lock()
            .map_err(|_| LibraryError::unavailable())?;
        let mut files = Vec::with_capacity(ids.len());
        for id in ids {
            let upload = uploads
                .get(id)
                .filter(|upload| owner.owns(upload))
                .ok_or_else(not_found)?;
            if upload.busy {
                return Err(failure(LibraryErrorCode::Conflict, "The upload is busy"));
            }
            if upload.book.is_none() {
                return Err(failure(
                    LibraryErrorCode::Conflict,
                    "The upload hasn't finished",
                ));
            }
            files.push((
                self.book_path(id, &upload.extension),
                upload.extension.clone(),
            ));
        }
        let now = (self.now)();
        for id in ids {
            if let Some(upload) = uploads.get_mut(id) {
                upload.busy = true;
                upload.last_active = now;
            }
        }
        let claim = Committing {
            staging: self.clone(),
            ids: ids.to_vec(),
        };
        Ok((claim, files))
    }
}

#[utoipa::path(post, path = "/api/v0/uploads/{upload_id}/commit", operation_id = "commitUpload",
    params(("upload_id" = String, Path, description = "Upload ID")),
    request_body = CommitUpload,
    description = "Add a finished upload, and the uploads named in `also`, to the library: as one new book with the reviewed metadata, or (with `addTo` an existing book) as further formats of that book, replacing any it has. All are added or none. A possible duplicate is never refused.",
    responses((status = 201, body = citadel_core::LibraryBook), (status = 400, body = LibraryError),
        (status = 401, body = LibraryError), (status = 403, body = LibraryError),
        (status = 404, body = LibraryError), (status = 409, body = LibraryError)),
    security(("session" = [])))]
pub(super) async fn commit(
    State(state): State<ApiState>,
    Extension(user): Extension<SignedIn>,
    Extension(permission): Extension<LibraryPermission>,
    Path(id): Path<String>,
    input: Result<Json<CommitUpload>, JsonRejection>,
) -> Result<(StatusCode, Json<citadel_core::LibraryBook>), ApiFailure> {
    let Json(input) = input.map_err(|_| LibraryError::invalid("Invalid book JSON"))?;
    if input.add_to == AddTo::NewBook && input.title.trim().is_empty() {
        return Err(LibraryError::invalid("A book needs a title").into());
    }
    ensure_can_edit(&state, permission)?;
    let mut ids = vec![id];
    for also in &input.also {
        if !ids.contains(also) {
            ids.push(also.clone());
        }
    }
    let staging = state.uploads.clone();
    let owner = Owner::new(&state, &user);
    let (claim, files) = staging.claim(&ids, &owner)?;

    let actor = user.0.actor();
    let paths = files.iter().map(|(path, _)| path.clone()).collect();
    // A PDF's cover is drawn from its first page when it's staged; it's the
    // lead file's, for a new book.
    let cover = tokio::fs::read(staging.rendered_cover_path(&ids[0]))
        .await
        .ok();
    let book = super::write(state.clone(), permission, move |service| {
        service.add_staged(&actor, input, paths, cover)
    })
    .await?;

    // The library holds its own copies now.
    drop(claim);
    for (id, (_, extension)) in ids.iter().zip(&files) {
        discard(&staging, id, extension);
    }
    Ok((StatusCode::CREATED, Json(book)))
}

/// Ends a chunk transfer. If the chunk didn't complete (an error, or the
/// client went away and the handler was dropped), the file is cut back to
/// where the chunk began so the client can resend it.
struct Receiving {
    staging: Arc<Staging>,
    id: String,
    path: PathBuf,
    offset: u64,
    received: Option<u64>,
}

impl Drop for Receiving {
    fn drop(&mut self) {
        if self.received.is_none() {
            if let Ok(file) = std::fs::OpenOptions::new().write(true).open(&self.path) {
                let _ = file.set_len(self.offset);
            }
        }
        if let Ok(mut uploads) = self.staging.uploads.lock() {
            if let Some(upload) = uploads.get_mut(&self.id) {
                upload.busy = false;
                upload.last_active = (self.staging.now)();
                if let Some(received) = self.received {
                    upload.received = received;
                }
            }
        }
        self.staging.released.notify_waiters();
    }
}

#[utoipa::path(patch, path = "/api/v0/uploads/{upload_id}/content", operation_id = "sendUploadChunk",
    params(("upload_id" = String, Path, description = "Upload ID"),
        ("Upload-Offset" = u64, Header, description = "Byte offset of this chunk; must equal receivedBytes")),
    request_body(content = Vec<u8>, content_type = "application/octet-stream",
        description = "The next bytes of the file, at most chunkBytes"),
    responses((status = 200, body = StagedUpload), (status = 400, body = LibraryError),
        (status = 401, body = LibraryError), (status = 404, body = LibraryError),
        (status = 409, body = LibraryError), (status = 413, body = LibraryError),
        (status = 422, body = LibraryError,
            description = "The finished file is one Citadel refuses to read, such as an EPUB past its parsing limits; the upload is discarded")),
    security(("session" = [])))]
pub(super) async fn receive(
    State(state): State<ApiState>,
    Extension(user): Extension<SignedIn>,
    Path(id): Path<String>,
    headers: HeaderMap,
    body: Body,
) -> Result<Json<StagedUpload>, ApiFailure> {
    match tokio::spawn(receive_chunk(state, user, id, headers, body)).await {
        Ok(outcome) => outcome,
        Err(error) if error.is_panic() => std::panic::resume_unwind(error.into_panic()),
        Err(_) => Err(LibraryError::unavailable().into()),
    }
}

/// A client that resends after its connection dropped can arrive before the
/// server has noticed and rolled the dropped chunk back. Waits for that chunk
/// (or a commit) to finish rather than refuse, then claims the upload.
async fn claim_chunk_when_free(
    staging: &Staging,
    id: &str,
    owner: &Owner,
    offset: u64,
) -> Result<(u64, MimeType, String, String), ApiFailure> {
    let waiting_until = tokio::time::Instant::now() + IDLE_TIMEOUT;
    loop {
        let released = staging.released.notified();
        tokio::pin!(released);
        released.as_mut().enable();
        let claimed = staging.with_upload(id, owner, |upload| {
            if upload.busy {
                return Ok(None);
            }
            claim_chunk(upload, offset).map(Some)
        })?;
        if let Some(claimed) = claimed {
            return Ok(claimed);
        }
        if tokio::time::timeout_at(waiting_until, released)
            .await
            .is_err()
        {
            return Err(failure(
                LibraryErrorCode::Conflict,
                "A chunk is already being received",
            ));
        }
    }
}

/// Marks the upload busy for a chunk starting at `offset`, if it can take one.
fn claim_chunk(
    upload: &mut Upload,
    offset: u64,
) -> Result<(u64, MimeType, String, String), ApiFailure> {
    if upload.received == upload.size {
        return Err(failure(
            LibraryErrorCode::Conflict,
            "The upload is already complete",
        ));
    }
    if offset != upload.received {
        return Err(failure(
            LibraryErrorCode::Conflict,
            format!("The next chunk starts at byte {}", upload.received),
        ));
    }
    upload.busy = true;
    Ok((
        upload.size,
        upload.format,
        upload.extension.clone(),
        upload.file_name.clone(),
    ))
}

/// Runs as its own task so a cancelled request can't stop it between a
/// queued write and the rollback in `Receiving`.
async fn receive_chunk(
    state: ApiState,
    user: SignedIn,
    id: String,
    headers: HeaderMap,
    body: Body,
) -> Result<Json<StagedUpload>, ApiFailure> {
    let offset = headers
        .get(UPLOAD_OFFSET)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<u64>().ok())
        .ok_or_else(|| LibraryError::invalid("Upload-Offset must be a byte offset"))?;
    let staging = state.uploads.clone();
    let owner = Owner::new(&state, &user);
    let (size, format, extension, file_name) =
        claim_chunk_when_free(&staging, &id, &owner, offset).await?;
    let path = staging.book_path(&id, &extension);
    let mut transfer = Receiving {
        staging: staging.clone(),
        id: id.clone(),
        path: path.clone(),
        offset,
        received: None,
    };

    let limit = staging.config.chunk_bytes.min(size - offset);
    let too_large = || {
        failure(
            LibraryErrorCode::TooLarge,
            format!("Chunks can be at most {limit} bytes here"),
        )
    };
    let declared = headers
        .get(header::CONTENT_LENGTH)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<u64>().ok());
    if declared.is_some_and(|length| length > limit) {
        return Err(too_large());
    }

    let mut file = open_staged_file(&path, offset).await?;
    let mut head = Vec::new();
    let mut written = 0u64;
    let mut stream = body.into_data_stream();
    let receiving = async {
        loop {
            let chunk = match tokio::time::timeout(IDLE_TIMEOUT, stream.next()).await {
                Ok(Some(Ok(chunk))) => chunk,
                Ok(None) => break,
                Ok(Some(Err(_))) => {
                    return Err(LibraryError::invalid("The chunk was interrupted").into())
                }
                Err(_) => {
                    return Err(failure(
                        LibraryErrorCode::Unavailable,
                        "The chunk stopped arriving",
                    ))
                }
            };
            written += chunk.len() as u64;
            if written > limit {
                return Err(too_large());
            }
            if offset == 0 && head.len() < book_file::CONTENT_CHECK_BYTES {
                let wanted = book_file::CONTENT_CHECK_BYTES - head.len();
                head.extend_from_slice(&chunk[..chunk.len().min(wanted)]);
            }
            file.write_all(&chunk)
                .await
                .map_err(|_| LibraryError::unavailable())?;
        }
        Ok::<(), ApiFailure>(())
    }
    .await;
    let flushed = file.flush().await;
    drop(file);
    receiving?;
    flushed.map_err(|_| LibraryError::unavailable())?;

    if offset == 0 {
        let needed = (book_file::CONTENT_CHECK_BYTES as u64).min(size) as usize;
        if head.len() < needed {
            return Err(LibraryError::invalid(format!(
                "The first chunk must hold at least {needed} bytes"
            ))
            .into());
        }
        if !book_file::content_matches(format, &head) {
            drop(transfer);
            discard(&staging, &id, &extension);
            return Err(LibraryError::invalid(format!(
                "This isn't a valid {} file",
                extension.to_ascii_uppercase()
            ))
            .into());
        }
    }

    let received = offset + written;
    if received == size {
        let book = match read_book(&state, &staging, &id, &path, file_name, extension.clone()).await
        {
            Ok(book) => book,
            Err(ApiFailure(error)) if error.code == LibraryErrorCode::Unprocessable => {
                // A refused file can't be added, so nothing of it is kept.
                drop(transfer);
                discard(&staging, &id, &extension);
                return Err(error.into());
            }
            Err(failure) => return Err(failure),
        };
        staging.with_upload(&id, &owner, |upload| {
            upload.book = Some(book);
            upload.ready_at = Some((staging.now)());
            upload.received = received;
            staging.persist(&id, upload);
            Ok(())
        })?;
    }
    transfer.received = Some(received);
    drop(transfer);
    let mut view =
        staging.with_upload(&id, &owner, |upload| Ok(upload.view(&id, &staging.config)))?;
    list_matches(&state, std::slice::from_mut(&mut view)).await;
    Ok(Json(view))
}

/// Best effort: lists the books the library may already hold for each view
/// with a book, with one library read for all, waiting at most `FLAG_WAIT`.
/// A busy, slow or unavailable library leaves the lists empty.
async fn list_matches(state: &ApiState, views: &mut [StagedUpload]) {
    let candidates: Vec<_> = views
        .iter()
        .filter_map(|view| view.book.as_ref().map(StagedBook::candidate))
        .collect();
    if candidates.is_empty() {
        return;
    }
    let found = tokio::time::timeout(
        FLAG_WAIT,
        super::run_read(state.clone(), move |service| {
            service.find_matches(&candidates)
        }),
    )
    .await;
    let Ok(Ok(found)) = found else { return };
    let with_book = views.iter_mut().filter(|view| view.book.is_some());
    for (view, matches) in with_book.zip(found) {
        view.matches = matches;
    }
}

async fn open_staged_file(path: &FsPath, offset: u64) -> Result<tokio::fs::File, ApiFailure> {
    let mut options = tokio::fs::OpenOptions::new();
    options.write(true).create(true);
    #[cfg(unix)]
    options.mode(0o600);
    let mut file = options
        .open(path)
        .await
        .map_err(|_| LibraryError::unavailable())?;
    file.set_len(offset)
        .await
        .map_err(|_| LibraryError::unavailable())?;
    file.seek(std::io::SeekFrom::Start(offset))
        .await
        .map_err(|_| LibraryError::unavailable())?;
    Ok(file)
}

fn discard(staging: &Staging, id: &str, extension: &str) {
    if let Ok(mut uploads) = staging.uploads.lock() {
        uploads.remove(id);
    }
    staging.remove_files(id, extension);
}

/// Reads the complete file's metadata and writes a cover preview beside it.
async fn read_book(
    state: &ApiState,
    staging: &Arc<Staging>,
    id: &str,
    path: &FsPath,
    file_name: String,
    extension: String,
) -> Result<StagedBook, ApiFailure> {
    let permit = state
        .work
        .clone()
        .acquire_owned()
        .await
        .map_err(|_| LibraryError::unavailable())?;
    let path = path.to_path_buf();
    let cover_path = staging.cover_path(id);
    let rendered_cover_path = staging.rendered_cover_path(id);
    let cover_url = format!("/api/v0/uploads/{id}/cover");
    tokio::task::spawn_blocking(move || {
        let _permit = permit;
        let mut read = read_book_file(&path, &file_name, extension, pdf_cover::pdftoppm)?;
        if read.rendered_cover {
            if let Some(cover) = &read.cover {
                let _ = std::fs::write(&rendered_cover_path, cover);
            }
        }
        let has_cover = read
            .cover
            .take()
            .and_then(|cover| resized_jpeg(ImageReader::new(Cursor::new(cover)), 600, 600))
            .is_some_and(|(preview, _, _)| std::fs::write(&cover_path, preview).is_ok());
        read.book.cover_url = has_cover.then_some(cover_url);
        Ok::<_, LibraryError>(read.book)
    })
    .await
    .map_err(|_| LibraryError::unavailable())?
    .map_err(Into::into)
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicU64, Ordering};

    use super::*;

    const HOUR: u64 = 60 * 60;

    fn upload(last_active: SystemTime, busy: bool) -> Upload {
        Upload {
            user_id: "user".into(),
            library_id: "library".into(),
            file_name: "book.txt".into(),
            extension: "txt".into(),
            format: MimeType::TXT,
            size: 4,
            received: 0,
            last_active,
            busy,
            book: None,
            ready_at: None,
        }
    }

    #[test]
    fn records_written_before_match_keys_still_restore() {
        let record: UploadRecord = serde_json::from_value(serde_json::json!({
            "userId": "user", "libraryId": "library", "fileName": "nana.epub",
            "extension": "epub", "size": 4, "readyAt": null,
            "book": {"format": "epub", "title": "Nana", "authorNames": ["Zola, Émile"],
                "identifier": "0-306-40615-2", "publisher": null, "language": null,
                "tags": [], "publicationDate": null, "coverUrl": null}
        }))
        .unwrap();
        let keys = record.book.unwrap().match_keys;
        assert_eq!(keys.isbn.as_deref(), Some("9780306406157"));
        assert_eq!(keys.title_authors.as_deref(), Some("nana|zola émile"));
    }

    fn busy_upload() -> (tempfile::TempDir, Arc<Staging>, Owner) {
        let directory = tempfile::tempdir().unwrap();
        let (staging, _) = staging_at(directory.path(), SystemTime::now());
        staging
            .uploads
            .lock()
            .unwrap()
            .insert("id".into(), upload(SystemTime::now(), true));
        let owner = Owner {
            user_id: "user".into(),
            library_id: "library".into(),
        };
        (directory, staging, owner)
    }

    #[tokio::test(start_paused = true)]
    async fn a_chunk_waits_for_the_one_before_it_to_finish() {
        let (_directory, staging, owner) = busy_upload();
        let claiming = tokio::spawn({
            let staging = staging.clone();
            async move {
                claim_chunk_when_free(&staging, "id", &owner, 0)
                    .await
                    .map(|_| ())
            }
        });
        // The clock is paused: it moves only once every task is waiting.
        tokio::time::sleep(IDLE_TIMEOUT / 2).await;
        assert!(
            !claiming.is_finished(),
            "not refused while the other chunk runs"
        );

        staging.uploads.lock().unwrap().get_mut("id").unwrap().busy = false;
        staging.released.notify_waiters();
        assert!(claiming.await.unwrap().is_ok());
        assert!(staging.uploads.lock().unwrap()["id"].busy, "claimed it");
    }

    #[tokio::test(start_paused = true)]
    async fn a_chunk_stuck_behind_another_is_refused_after_the_idle_timeout() {
        let (_directory, staging, owner) = busy_upload();
        let refused = claim_chunk_when_free(&staging, "id", &owner, 0).await;
        assert!(refused.is_err());
    }

    fn book() -> StagedBook {
        StagedBook {
            format: "txt".into(),
            title: "Book".into(),
            author_names: vec!["Author".into()],
            identifier: None,
            publisher: None,
            language: None,
            tags: Vec::new(),
            publication_date: None,
            cover_url: None,
            match_keys: Default::default(),
        }
    }

    /// A staging area whose clock reads `start` plus the returned counter's
    /// seconds.
    fn staging_at(directory: &FsPath, start: SystemTime) -> (Arc<Staging>, Arc<AtomicU64>) {
        let elapsed = Arc::new(AtomicU64::new(0));
        let clock = elapsed.clone();
        let staging = Staging::open_with_clock(
            directory.join("uploads"),
            UploadConfig::default(),
            Box::new(move || start + Duration::from_secs(clock.load(Ordering::SeqCst))),
        )
        .unwrap();
        (staging, elapsed)
    }

    fn id(n: u8) -> String {
        format!("{n:032x}")
    }

    #[test]
    fn sweeping_removes_idle_uploads_and_stray_files() {
        let directory = tempfile::tempdir().unwrap();
        let start = SystemTime::now();
        let (staging, elapsed) = staging_at(directory.path(), start);
        {
            let mut uploads = staging.uploads.lock().unwrap();
            uploads.insert("idle".into(), upload(start, false));
            uploads.insert("busy".into(), upload(start, true));
        }
        for name in ["idle.txt", "idle.cover.jpg", "busy.txt", "stray.txt"] {
            std::fs::write(staging.directory.join(name), b"data").unwrap();
        }

        elapsed.store(IDLE_EXPIRY.as_secs() - 1, Ordering::SeqCst);
        staging.sweep();
        assert!(staging.directory.join("idle.txt").exists());
        assert!(!staging.directory.join("stray.txt").exists());

        elapsed.store(IDLE_EXPIRY.as_secs(), Ordering::SeqCst);
        staging.sweep();
        let mut left: Vec<_> = std::fs::read_dir(&staging.directory)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        left.sort();
        assert_eq!(left, ["busy.txt"]);
        assert!(staging.uploads.lock().unwrap().contains_key("busy"));
        assert!(!staging.uploads.lock().unwrap().contains_key("idle"));
    }

    #[test]
    fn finished_uploads_keep_a_fixed_review_deadline_despite_activity() {
        let directory = tempfile::tempdir().unwrap();
        let start = SystemTime::now();
        let (staging, elapsed) = staging_at(directory.path(), start);
        let mut ready = upload(start, false);
        ready.book = Some(book());
        ready.ready_at = Some(start);
        let config = UploadConfig::default();
        assert_eq!(
            ready.expires_at(&config),
            start + Duration::from_secs(24 * HOUR)
        );
        staging
            .uploads
            .lock()
            .unwrap()
            .insert("ready".into(), ready);
        let owner = Owner {
            user_id: "user".into(),
            library_id: "library".into(),
        };

        elapsed.store(24 * HOUR - 1, Ordering::SeqCst);
        staging
            .with_upload("ready", &owner, |_| Ok(()))
            .ok()
            .unwrap();
        staging.sweep();
        assert!(staging.uploads.lock().unwrap().contains_key("ready"));

        elapsed.store(24 * HOUR, Ordering::SeqCst);
        staging.sweep();
        assert!(!staging.uploads.lock().unwrap().contains_key("ready"));
    }

    #[test]
    fn recorded_uploads_survive_reopening_the_staging_area() {
        let directory = tempfile::tempdir().unwrap();
        let start = SystemTime::now();
        let (staging, _) = staging_at(directory.path(), start);
        let text = "Plain text, long enough for the content check. ".repeat(40);
        let text = text.as_bytes();

        let mut ready = upload(start, false);
        ready.size = text.len() as u64;
        ready.received = ready.size;
        ready.book = Some(book());
        ready.ready_at = Some(start);
        let mut partial = upload(start, false);
        partial.size = 100_000;
        partial.received = text.len() as u64;
        let mut expired = upload(start, false);
        expired.size = text.len() as u64;
        expired.received = expired.size;
        expired.book = Some(book());
        expired.ready_at = Some(start - Duration::from_secs(25 * HOUR));
        let missing = upload(start, false);
        for (id, upload) in [(id(1), &ready), (id(2), &partial), (id(3), &expired)] {
            std::fs::write(staging.book_path(&id, "txt"), text).unwrap();
            staging.persist(&id, upload);
        }
        staging.persist(&id(4), &missing);
        std::fs::write(
            staging.directory.join(format!("{}.json", id(5))),
            b"not json",
        )
        .unwrap();
        drop(staging);

        let (reopened, _) = staging_at(directory.path(), start + Duration::from_secs(HOUR));
        let uploads = reopened.uploads.lock().unwrap();
        let mut ids: Vec<_> = uploads.keys().cloned().collect();
        ids.sort();
        assert_eq!(ids, [id(1), id(2)]);
        let restored = &uploads[&id(1)];
        assert_eq!(restored.received, restored.size);
        assert_eq!(restored.book.as_ref().unwrap().title, "Book");
        assert_eq!(restored.ready_at, Some(start));
        assert_eq!(uploads[&id(2)].received, text.len() as u64);
        assert!(!uploads[&id(2)].busy);
        drop(uploads);
        let mut left: Vec<_> = std::fs::read_dir(&reopened.directory)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        left.sort();
        let mut expected = vec![
            format!("{}.json", id(1)),
            format!("{}.txt", id(1)),
            format!("{}.json", id(2)),
            format!("{}.txt", id(2)),
        ];
        expected.sort();
        assert_eq!(left, expected);
    }

    #[test]
    fn restored_partial_uploads_too_short_to_check_start_over() {
        let directory = tempfile::tempdir().unwrap();
        let start = SystemTime::now();
        let (staging, _) = staging_at(directory.path(), start);
        let mut partial = upload(start, false);
        partial.size = 100_000;
        std::fs::write(staging.book_path(&id(1), "txt"), b"ab").unwrap();
        staging.persist(&id(1), &partial);
        drop(staging);

        let (reopened, _) = staging_at(directory.path(), start);
        assert_eq!(reopened.uploads.lock().unwrap()[&id(1)].received, 0);
        assert_eq!(
            std::fs::metadata(reopened.book_path(&id(1), "txt"))
                .unwrap()
                .len(),
            0
        );
    }

    #[test]
    fn file_names_keep_only_their_final_component() {
        let (name, extension, format) = file_name("../../etc/Notes.TXT").ok().unwrap();
        assert_eq!(
            (name.as_str(), extension.as_str(), format),
            ("Notes.TXT", "txt", MimeType::TXT)
        );
        assert!(file_name("folder/").is_err());
        assert!(file_name("book").is_err());
        assert!(file_name(&format!("{}.epub", "a".repeat(300))).is_err());
    }

    #[test]
    fn config_limits_are_validated() {
        assert!(UploadConfig::default().validate().is_ok());
        for config in [
            UploadConfig {
                chunk_bytes: 1024,
                ..Default::default()
            },
            UploadConfig {
                max_file_bytes: 0,
                ..Default::default()
            },
            UploadConfig {
                max_staged_bytes: MIB,
                ..Default::default()
            },
            UploadConfig {
                max_uploads_per_user: 0,
                ..Default::default()
            },
            UploadConfig {
                review_hours: 0,
                ..Default::default()
            },
        ] {
            assert!(config.validate().is_err(), "{config:?}");
        }
    }
}
