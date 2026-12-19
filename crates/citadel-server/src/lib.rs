pub mod access;
pub mod admin;
pub mod api;
pub mod environment;
pub mod release;
pub mod served;
pub mod shell;
pub mod updates;

use std::{
    ffi::OsString,
    ops::{Deref, DerefMut},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Condvar, Mutex, MutexGuard, RwLock,
    },
    time::Duration,
};

use chrono::NaiveDateTime;
use citadel_core::{
    contracts::LibraryBookQuery,
    error::LibraryError,
    filter_values::FilterValueCache,
    library::{BookPageCache, LibraryService},
    password::generate_setup_code,
    store::{CitadelStore, DeviceKeyVerifier, StoreVersion},
    HttpUrlBuilder,
};
use citadel_opds::{
    CatalogBookQuery, CatalogFacet, CatalogSource, OpdsBindTarget, OpdsLifecycleState, OpdsService,
    OpdsServiceStatus, OpdsStartConfig,
};
use libcalibre::{BookId, BookPage, CalibreError, Library, ResolvedBookAsset};
use serde::Deserialize;

use served::ServedLibrary;

const ACCOUNTS_DATABASE: &str = "citadel.db";
const UPLOADS_DIRECTORY: &str = "uploads";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ServerConfig {
    /// Removed setting, kept only to explain the migration.
    library_path: Option<PathBuf>,
    /// The file these settings came from; `None` when they came from the
    /// environment.
    #[serde(skip)]
    pub config_file: Option<PathBuf>,
    pub state_directory: Option<PathBuf>,
    /// Folders where libraries are mounted, each a library itself or holding
    /// one per subfolder; setup offers what it finds there.
    #[serde(default)]
    pub library_roots: Vec<PathBuf>,
    pub sharing: SharingConfig,
    pub api: api::ApiConfig,
    #[serde(default)]
    pub updates: updates::UpdateConfig,
}

/// OPDS listener settings. Reader sign-in is always required: each Citadel
/// user signs in to OPDS with their username and a device key.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SharingConfig {
    pub port: u32,
    pub target: OpdsBindTarget,
    /// Removed setting, kept only to explain the migration.
    authentication_enabled: Option<bool>,
}

impl SharingConfig {
    fn start_config(&self) -> OpdsStartConfig {
        OpdsStartConfig {
            target: self.target.clone(),
            port: self.port,
            authentication_enabled: true,
        }
    }
}

/// Where the server's settings come from.
#[derive(Debug, Eq, PartialEq)]
pub enum ConfigSource {
    /// `--config <path>`.
    File(PathBuf),
    /// `CITADEL_CONFIG` names a file, or else `CITADEL_*` variables and
    /// defaults (see [`environment`]).
    Environment,
}

/// What the process was asked to do.
#[derive(Debug, Eq, PartialEq)]
pub enum Invocation {
    /// `--version`: print what this build is and exit.
    Version,
    Serve(ConfigSource),
    /// `health`: ask the running server whether it is up, for container
    /// health checks.
    Health(ConfigSource),
    /// Administer `citadel.db`.
    Admin(ConfigSource, Vec<String>),
}

/// The library the server serves, or nothing yet. It starts empty in a fresh
/// installation and is filled once the administrator chooses a library; the
/// OPDS and API routes share it.
pub struct CalibreCatalogSource {
    opened: RwLock<Option<Arc<Opened>>>,
    read_only: AtomicBool,
    log: Arc<dyn shell::ServerLog>,
    library_change_listener: Mutex<Option<Arc<dyn Fn() + Send + Sync>>>,
}

const READ_POOL_SIZE: usize = 8;
const READ_BUSY_TIMEOUT_MS: i32 = 5000;

struct Opened {
    path: PathBuf,
    /// The single writer connection, serialized behind this lock.
    writer: Mutex<Library>,
    /// Small pool of read-only connections for concurrent reads.
    reads: ReadPool,
    /// The Filter menu's in-memory index and its warm snapshot.
    filter_values: Arc<FilterValueCache>,
    /// Warm All Books page 0 results.
    pages: Arc<BookPageCache>,
}

impl Opened {
    fn new(library: Library, path: PathBuf) -> Self {
        Self {
            reads: ReadPool::new(path.clone(), READ_POOL_SIZE),
            path,
            writer: Mutex::new(library),
            filter_values: Arc::new(FilterValueCache::new()),
            pages: Arc::new(BookPageCache::new()),
        }
    }

    fn writer_lock(&self) -> MutexGuard<'_, Library> {
        self.writer
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }
}

struct ReadPool {
    path: PathBuf,
    max: usize,
    state: Mutex<ReadPoolState>,
    available: Condvar,
}

struct ReadPoolState {
    idle: Vec<Library>,
    opened: usize,
}

impl ReadPool {
    fn new(path: PathBuf, max: usize) -> Self {
        Self {
            path,
            max,
            state: Mutex::new(ReadPoolState {
                idle: Vec::new(),
                opened: 0,
            }),
            available: Condvar::new(),
        }
    }

    fn checkout(&self) -> Result<PooledRead<'_>, CalibreError> {
        let mut state = self
            .state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        loop {
            if let Some(library) = state.idle.pop() {
                return Ok(PooledRead {
                    pool: self,
                    library: Some(library),
                });
            }
            if state.opened < self.max {
                state.opened += 1;
                drop(state);
                match Library::open_read_only_with_busy_timeout(&self.path, READ_BUSY_TIMEOUT_MS) {
                    Ok(library) => {
                        return Ok(PooledRead {
                            pool: self,
                            library: Some(library),
                        })
                    }
                    Err(error) => {
                        let mut state = self
                            .state
                            .lock()
                            .unwrap_or_else(std::sync::PoisonError::into_inner);
                        state.opened = state.opened.saturating_sub(1);
                        self.available.notify_one();
                        return Err(error);
                    }
                }
            }
            state = self
                .available
                .wait(state)
                .unwrap_or_else(std::sync::PoisonError::into_inner);
        }
    }

    fn release(&self, library: Library) {
        let mut state = self
            .state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        state.idle.push(library);
        self.available.notify_one();
    }
}

struct PooledRead<'a> {
    pool: &'a ReadPool,
    library: Option<Library>,
}

impl Deref for PooledRead<'_> {
    type Target = Library;

    fn deref(&self) -> &Self::Target {
        self.library.as_ref().expect("checked out library")
    }
}

impl DerefMut for PooledRead<'_> {
    fn deref_mut(&mut self) -> &mut Self::Target {
        self.library.as_mut().expect("checked out library")
    }
}

impl Drop for PooledRead<'_> {
    fn drop(&mut self) {
        if let Some(library) = self.library.take() {
            self.pool.release(library);
        }
    }
}

impl Default for CalibreCatalogSource {
    fn default() -> Self {
        Self::empty()
    }
}

impl CalibreCatalogSource {
    /// No library yet.
    pub fn empty() -> Self {
        Self::logging_to(Arc::new(shell::StdLog))
    }

    /// No library yet; why one is opened read-only goes to `log`.
    pub fn logging_to(log: Arc<dyn shell::ServerLog>) -> Self {
        Self {
            opened: RwLock::new(None),
            read_only: AtomicBool::new(false),
            log,
            library_change_listener: Mutex::new(None),
        }
    }

    pub fn set_library_change_listener(&self, listener: Arc<dyn Fn() + Send + Sync>) {
        *self
            .library_change_listener
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(listener);
    }

    fn notify_library_changed(&self) {
        let listener = self
            .library_change_listener
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone();
        if let Some(listener) = listener {
            listener();
        }
    }

    /// Opens the library for queries only; it is never changed.
    pub fn open(library_path: &Path) -> Result<Self, String> {
        let source = Self::empty();
        source.replace(
            open_library(library_path, |path| Library::open_read_only(path))?,
            true,
        );
        Ok(source)
    }

    /// Opens the library for writing. Only one program should write to a
    /// library at a time; nothing enforces that.
    pub fn open_writable(library_path: &Path) -> Result<Self, String> {
        let source = Self::empty();
        source.replace(
            open_library(library_path, |path| Library::open(path))?,
            false,
        );
        Ok(source)
    }

    /// Opens the library for writing, or read-only (logging why) when it
    /// can't be written, for example a read-only file or folder.
    pub fn open_preferring_writes(library_path: &Path) -> Result<Self, String> {
        let source = Self::empty();
        source.replace_from_path(library_path)?;
        Ok(source)
    }

    /// Serves the library at `library_path` from now on, preferring writes.
    pub fn replace_from_path(&self, library_path: &Path) -> Result<(), String> {
        if !libcalibre::is_library(library_path) {
            return Err(format!("not a Calibre library: {}", library_path.display()));
        }
        // SQLite opens a write-protected database read-only without saying
        // so, which would leave writes to fail later. Ask first.
        if let Some(fix) = access::explain_library(library_path) {
            self.log
                .warn(format!("citadel_server library=read-only reason=\"{fix}\""));
            self.replace(
                open_library(library_path, |path| Library::open_read_only(path))?,
                true,
            );
            return Ok(());
        }
        match open_library(library_path, |path| Library::open(path)) {
            Ok(opened) => {
                self.replace(opened, false);
                Ok(())
            }
            Err(error) => {
                match access::explain_library(library_path) {
                    Some(fix) => self
                        .log
                        .warn(format!("citadel_server library=read-only reason=\"{fix}\"")),
                    None => self
                        .log
                        .warn(format!("citadel_server library=read-only reason={error}")),
                }
                self.replace(
                    open_library(library_path, |path| Library::open_read_only(path))?,
                    true,
                );
                Ok(())
            }
        }
    }

    /// Serves the library at `library_path` from now on, never changing it.
    pub fn replace_read_only_from_path(&self, library_path: &Path) -> Result<(), String> {
        self.replace(
            open_library(library_path, |path| Library::open_read_only(path))?,
            true,
        );
        Ok(())
    }

    fn replace(&self, opened: Opened, read_only: bool) {
        let opened = Arc::new(opened);
        *self
            .opened
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(Arc::clone(&opened));
        self.read_only.store(read_only, Ordering::SeqCst);
        self.spawn_warmup(opened);
    }

    fn spawn_warmup(&self, opened: Arc<Opened>) {
        let log = self.log.clone();
        let spawned = std::thread::Builder::new()
            .name("citadel-filter-warm".into())
            .spawn(move || {
                let Ok(mut library) = opened.reads.checkout() else {
                    return;
                };
                if opened.filter_values.index(&mut library).is_err() {
                    return;
                }
                let urls = HttpUrlBuilder::new("");
                let mut service = LibraryService::new(&mut library, &urls);
                let query = LibraryBookQuery {
                    limit: Some(150),
                    ..Default::default()
                };
                let _ = service.query_books_cached(&opened.pages, query);
            });
        if let Err(error) = spawned {
            log.warn(format!(
                "citadel_server warning=\"could not start filter warm-up: {error}\""
            ));
        }
    }

    pub fn close(&self) {
        *self
            .opened
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) = None;
    }

    fn opened(&self) -> Option<Arc<Opened>> {
        self.opened
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }

    pub fn is_open(&self) -> bool {
        self.opened().is_some()
    }

    pub fn path(&self) -> Option<PathBuf> {
        self.opened().map(|opened| opened.path.clone())
    }

    pub fn read_only(&self) -> bool {
        self.read_only.load(Ordering::SeqCst)
    }

    /// The Filter menu's index of the currently open library.
    pub fn filter_values(&self) -> Option<Arc<FilterValueCache>> {
        self.opened()
            .map(|opened| Arc::clone(&opened.filter_values))
    }

    /// The warm All Books page-0 cache of the currently open library.
    pub fn book_pages(&self) -> Option<Arc<BookPageCache>> {
        self.opened().map(|opened| Arc::clone(&opened.pages))
    }

    /// Runs `operation` on the open library's serialized writer handle, or
    /// fails with [`CalibreError::LibraryNotInitialized`] when there is none.
    pub fn with<T>(
        &self,
        operation: impl FnOnce(&mut Library) -> Result<T, CalibreError>,
    ) -> Result<T, CalibreError> {
        let opened = self.opened().ok_or(CalibreError::LibraryNotInitialized)?;
        let (result, changed) = {
            let mut writer = opened.writer_lock();
            let before = writer.change_token().ok();
            let result = operation(&mut writer);
            let after = writer.change_token().ok();
            let changed = before != after;
            if changed {
                opened.pages.clear();
                opened.filter_values.clear();
            }
            (result, changed)
        };
        if changed {
            self.notify_library_changed();
        }
        result
    }

    /// Runs a read-only `operation` on a pooled read-only connection.
    pub fn with_read<T>(
        &self,
        operation: impl FnOnce(&mut Library) -> Result<T, CalibreError>,
    ) -> Result<T, CalibreError> {
        let opened = self.opened().ok_or(CalibreError::LibraryNotInitialized)?;
        let mut library = opened.reads.checkout()?;
        operation(&mut library)
    }

    /// The API's view of [`CalibreCatalogSource::with`] (writes): no
    /// library is a 503 that says so.
    pub fn with_library<T>(
        &self,
        operation: impl FnOnce(&mut Library) -> Result<T, LibraryError>,
    ) -> Result<T, LibraryError> {
        let opened = self.opened().ok_or_else(served::no_library_yet)?;
        let (result, changed) = {
            let mut writer = opened.writer_lock();
            let before = writer.change_token().ok();
            let result = operation(&mut writer);
            let after = writer.change_token().ok();
            let changed = before != after;
            if changed {
                opened.pages.clear();
                opened.filter_values.clear();
            }
            (result, changed)
        };
        if changed {
            self.notify_library_changed();
        }
        result
    }

    /// The API's read-only view: runs on a pooled read-only connection.
    pub fn with_read_library<T>(
        &self,
        operation: impl FnOnce(&mut Library) -> Result<T, LibraryError>,
    ) -> Result<T, LibraryError> {
        let opened = self.opened().ok_or_else(served::no_library_yet)?;
        let mut library = opened.reads.checkout().map_err(LibraryError::from)?;
        operation(&mut library)
    }

    /// The API's read-only view with the open library's filter index and
    /// warmed page cache, all from the same snapshot of the open library.
    pub fn with_read_resources<T>(
        &self,
        operation: impl FnOnce(
            &mut Library,
            &FilterValueCache,
            &BookPageCache,
        ) -> Result<T, LibraryError>,
    ) -> Result<T, LibraryError> {
        let opened = self.opened().ok_or_else(served::no_library_yet)?;
        let mut library = opened.reads.checkout().map_err(LibraryError::from)?;
        operation(&mut library, &opened.filter_values, &opened.pages)
    }
}

fn open_library(
    library_path: &Path,
    open: impl FnOnce(&Path) -> Result<Library, CalibreError>,
) -> Result<Opened, String> {
    let library = open(library_path).map_err(|error| match error {
        CalibreError::NotALibrary(_) => {
            format!("not a Calibre library: {}", library_path.display())
        }
        error => format!("could not open {}: {error}", library_path.display()),
    })?;
    Ok(Opened::new(library, library_path.to_path_buf()))
}

impl CatalogSource for CalibreCatalogSource {
    fn active_library_id(&self) -> Result<String, CalibreError> {
        self.with_read(|library| library.library_uuid())
    }

    fn book_page(
        &self,
        query: CatalogBookQuery,
    ) -> Result<(String, Option<NaiveDateTime>, BookPage), CalibreError> {
        self.with_read(|library| {
            let library_id = library.library_uuid()?;
            let updated_at = library.catalog_updated_at()?;
            let page = library.query_acquirable_books_with(query.into_calibre())?;
            Ok((library_id, updated_at, page))
        })
    }

    fn authors(&self) -> Result<Vec<CatalogFacet>, CalibreError> {
        self.facets(libcalibre::CatalogFacetKind::Authors)
    }

    fn series(&self) -> Result<Vec<CatalogFacet>, CalibreError> {
        self.facets(libcalibre::CatalogFacetKind::Series)
    }

    fn tags(&self) -> Result<Vec<CatalogFacet>, CalibreError> {
        self.facets(libcalibre::CatalogFacetKind::Tags)
    }

    fn genres(&self) -> Result<Vec<CatalogFacet>, CalibreError> {
        self.facets(citadel_core::genres::facet())
    }

    fn book_file(&self, book_id: BookId, format: &str) -> Result<ResolvedBookAsset, CalibreError> {
        self.with_read(|library| library.resolve_book_file(book_id, format))
    }

    fn book_cover(&self, book_id: BookId) -> Result<ResolvedBookAsset, CalibreError> {
        self.with_read(|library| library.resolve_book_cover(book_id))
    }
}

impl CalibreCatalogSource {
    fn facets(
        &self,
        kind: libcalibre::CatalogFacetKind,
    ) -> Result<Vec<CatalogFacet>, CalibreError> {
        self.with_read(|library| {
            library.catalog_facets(kind).map(|items| {
                items
                    .into_iter()
                    .map(|item| CatalogFacet {
                        id: item.id,
                        title: item.name,
                        book_count: Some(item.book_count),
                    })
                    .collect()
            })
        })
    }
}

pub fn invocation_from_args<I, S>(args: I) -> Result<Invocation, String>
where
    I: IntoIterator<Item = S>,
    S: Into<OsString>,
{
    let mut args = args.into_iter().map(Into::into);
    let program = args
        .next()
        .unwrap_or_else(|| OsString::from("citadel-server"));
    let usage = || {
        format!(
            "usage: {program} [--config <path>] [command]\n       {program} --version\n\n\
             Without --config, settings come from the file named by {config} or else from\n\
             {settings} (all optional).\n\n{}",
            admin::USAGE,
            program = program.to_string_lossy(),
            config = environment::CONFIG_FILE,
            settings = environment::SETTINGS.join(", "),
        )
    };
    let mut args = args.peekable();
    if args
        .peek()
        .is_some_and(|arg| arg == "--version" || arg == "-V")
    {
        args.next();
        return match args.next() {
            None => Ok(Invocation::Version),
            Some(_) => Err(usage()),
        };
    }
    let source = if args.peek().is_some_and(|arg| arg == "--config") {
        args.next();
        ConfigSource::File(PathBuf::from(args.next().ok_or_else(usage)?))
    } else {
        ConfigSource::Environment
    };
    let rest = args
        .map(|arg| arg.into_string().map_err(|_| usage()))
        .collect::<Result<Vec<_>, _>>()?;
    if rest.first().is_some_and(|arg| arg.starts_with('-')) {
        return Err(usage());
    }
    Ok(match rest.as_slice() {
        [] => Invocation::Serve(source),
        [command] if command == "health" => Invocation::Health(source),
        _ => Invocation::Admin(source, rest),
    })
}

/// The settings `source` names. Also says which file they came from, if any.
pub fn load(source: &ConfigSource) -> Result<ServerConfig, String> {
    match source {
        ConfigSource::File(path) => load_config(path),
        ConfigSource::Environment => match std::env::var_os(environment::CONFIG_FILE) {
            Some(path) if !path.is_empty() => {
                let ignored: Vec<&str> = environment::SETTINGS
                    .iter()
                    .copied()
                    .filter(|name| std::env::var_os(name).is_some())
                    .collect();
                if !ignored.is_empty() {
                    eprintln!(
                        "citadel_server warning=\"{} ignored: the config file {} is used instead\"",
                        ignored.join(", "),
                        Path::new(&path).display()
                    );
                }
                load_config(Path::new(&path))
            }
            _ => {
                let unrecognized =
                    environment::unrecognized(std::env::vars().map(|(name, _)| name));
                if !unrecognized.is_empty() {
                    eprintln!(
                        "citadel_server warning=\"{} configure nothing; settings are {}\"",
                        unrecognized.join(", "),
                        environment::SETTINGS.join(", ")
                    );
                }
                environment::config_from(|name| std::env::var(name).ok())
            }
        },
    }
}

/// Asks the server listening where `config` says whether it can serve, and
/// prints the checks that aren't fine.
pub async fn health(config: &ServerConfig) -> Result<(), String> {
    health_with(config, &citadel_host::ReqwestHttp::new())
        .await
        .map(|summary| println!("{summary}"))
}

/// [`health`] through `http`; returns the line to print when it is healthy.
pub async fn health_with(
    config: &ServerConfig,
    http: &dyn citadel_core::http::HttpClient,
) -> Result<String, String> {
    let mut address = config.api.listen;
    if address.ip().is_unspecified() {
        address.set_ip(match address {
            std::net::SocketAddr::V4(_) => std::net::Ipv4Addr::LOCALHOST.into(),
            std::net::SocketAddr::V6(_) => std::net::Ipv6Addr::LOCALHOST.into(),
        });
    }
    let url = format!("http://{address}/api/health");
    let response = http
        .send(
            citadel_core::http::HttpRequest::get(&url)
                .timeout(Duration::from_secs(5))
                .follow_redirects(10),
        )
        .await
        .map_err(|error| format!("no answer from {url}: {error}"))?;
    let status = axum::http::StatusCode::from_u16(response.status)
        .map_or_else(|_| response.status.to_string(), |status| status.to_string());
    let healthy = response.is_success();
    let body: serde_json::Value = response
        .bytes()
        .await
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default();
    let unwell: Vec<String> = body["checks"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|check| check["status"] != "ok")
        .map(|check| {
            format!(
                "{}={}",
                check["name"].as_str().unwrap_or("?"),
                check["status"].as_str().unwrap_or("?")
            )
        })
        .collect();
    let summary = format!(
        "health={} {}",
        body["status"].as_str().unwrap_or("unknown"),
        unwell.join(" ")
    );
    if healthy {
        Ok(format!("citadel_server {}", summary.trim_end()))
    } else {
        Err(format!("{url} answered {status}: {}", summary.trim_end()))
    }
}

pub fn load_config(path: &Path) -> Result<ServerConfig, String> {
    let bytes = std::fs::read(path)
        .map_err(|error| format!("could not read config {}: {error}", path.display()))?;
    let text = std::str::from_utf8(&bytes)
        .map_err(|_| format!("config {} is not valid UTF-8", path.display()))?;
    let mut config: ServerConfig = toml::from_str(text).map_err(|error| {
        let message = error.to_string();
        if message.contains("missing field `api`") {
            format!(
                "could not parse config {}: the [api] table is required; it is where \
                 browsers reach Citadel and where the library is set up",
                path.display()
            )
        } else {
            format!("could not parse config {}: {message}", path.display())
        }
    })?;
    validate_config(&config)?;
    config.config_file = Some(path.to_path_buf());
    Ok(config)
}

pub(crate) fn validate_config(config: &ServerConfig) -> Result<(), String> {
    if config.library_path.is_some() {
        return Err(
            "libraryPath has been removed: Citadel keeps the library it serves in citadel.db. \
             Delete the line, then set the library up in the browser as the administrator, or \
             run `citadel-server --config <path> libraries add <absolute path>`."
                .into(),
        );
    }
    if config.api.public_url.is_some() {
        return Err(
            "api.publicUrl has been replaced by publicUrls, a list: \
             publicUrls = [\"https://books.example.com\"]. Without it, Citadel answers at any address."
                .into(),
        );
    }
    if config
        .state_directory
        .as_ref()
        .is_some_and(|path| !path.is_absolute())
    {
        return Err("stateDirectory must be absolute".to_string());
    }
    if let Some(root) = config.library_roots.iter().find(|root| !root.is_absolute()) {
        return Err(format!(
            "libraryRoots must be absolute paths (got {})",
            root.display()
        ));
    }
    if config.sharing.authentication_enabled.is_some() {
        return Err(
            "sharing.authenticationEnabled has been removed: Citadel server always \
             requires sign-in. Delete the line; readers use a Citadel device key \
             (`citadel-server --config <path> users keys <name> add <device>`)."
                .into(),
        );
    }
    if config.sharing.port == 0 || config.sharing.port > u32::from(u16::MAX) {
        return Err("sharing.port must be between 1 and 65535".to_string());
    }
    if let OpdsBindTarget::Addresses { addresses } = &config.sharing.target {
        citadel_opds::network::validate_explicit_addresses(addresses, true)?;
    }

    let api = &config.api;
    if api.listen.port() == 0 {
        return Err("api.listen must use a nonzero port".into());
    }
    // Unlike OPDS (ADR 0002), the API may listen on every interface: it
    // always requires sign-in, and in a container the published ports, not
    // the listener, decide what is reachable.
    if !api.listen.ip().is_unspecified() {
        citadel_opds::network::validate_explicit_addresses(&[api.listen.ip().to_string()], true)?;
    }
    api.public_addresses()?;
    api.proxies()?;
    api.forwarded_header()?;
    api.uploads.validate()?;
    api.metadata.validate()?;
    if let Some(directory) = &api.web_directory {
        api::web::validate(directory)?;
    }
    Ok(())
}

/// The configured state directory (or the platform default), created if needed.
pub(crate) fn state_directory(config: &ServerConfig) -> Result<PathBuf, String> {
    let state_directory = config
        .state_directory
        .clone()
        .map(Ok)
        .unwrap_or_else(default_state_directory)?;
    std::fs::create_dir_all(&state_directory).map_err(|error| {
        with_fix(
            format!(
                "could not create stateDirectory {}: {error}",
                state_directory.display()
            ),
            nearest_existing(&state_directory),
        )
    })?;
    Ok(state_directory)
}

/// `message`, then how to let the server write `path`, when that is the
/// problem.
fn with_fix(message: String, path: &Path) -> String {
    match access::explain(path, true) {
        Some(fix) => format!("{message}. {fix}"),
        None => message,
    }
}

/// `path`, or the closest folder above it that exists.
fn nearest_existing(path: &Path) -> &Path {
    path.ancestors()
        .find(|ancestor| ancestor.exists())
        .unwrap_or(path)
}

/// The accounts database in the state directory.
pub(crate) fn open_accounts(config: &ServerConfig) -> Result<(PathBuf, CitadelStore), String> {
    let state_directory = state_directory(config)?;
    let accounts = CitadelStore::open(&state_directory.join(ACCOUNTS_DATABASE))
        .map_err(|error| with_fix(error.to_string(), &state_directory))?;
    Ok((state_directory, accounts))
}

/// The vault sealing users' provider keys. Keys sealed with a lost or
/// replaced vault key are kept but unreadable; their owners re-enter them.
fn open_secrets(
    state_directory: &Path,
    accounts: &CitadelStore,
    log: &dyn shell::ServerLog,
) -> Result<Arc<citadel_core::vault::Vault>, String> {
    let vault = citadel_core::vault::Vault::open_or_create(&citadel_core::vault::directory(
        state_directory,
    ))?;
    match accounts.unreadable_provider_credentials(&vault) {
        Ok(0) => {}
        Ok(count) => log.warn(format!(
            "citadel_server warning=\"{count} saved provider key(s) were sealed with a different \
             vault key and must be entered again by their users\""
        )),
        Err(error) => log.warn(format!(
            "citadel_server warning=\"could not check provider keys: {error}\""
        )),
    }
    Ok(Arc::new(vault))
}

/// The OPDS readers' device keys: those of users granted the served library.
/// Empty until a library is chosen and someone is granted it.
fn opds_users(
    accounts: &CitadelStore,
    library_id: Option<&str>,
) -> Result<Vec<DeviceKeyVerifier>, String> {
    let Some(library_id) = library_id else {
        return Ok(Vec::new());
    };
    accounts
        .library_device_key_verifiers(library_id)
        .map_err(|error| error.to_string())
}

/// Serves until the process is signalled to stop.
pub async fn run(config: ServerConfig) -> Result<(), String> {
    run_in(config, shell::Shell::system()).await
}

/// Serves until `shell.shutdown` completes, reaching the outside world only
/// through `shell`.
pub async fn run_in(config: ServerConfig, shell: shell::Shell) -> Result<(), String> {
    let shell::Shell {
        opds_host,
        http,
        api: api_listener,
        log,
        shutdown,
    } = shell;
    validate_config(&config)?;
    log.info(format!(
        "citadel_server version={} commit={}",
        release::VERSION,
        release::COMMIT
    ));
    let (state_directory, accounts) = match open_accounts(&config) {
        Ok(opened) => opened,
        Err(reason) => {
            return serve_unavailable(&config, reason, api_listener.as_ref(), &*log, shutdown).await
        }
    };
    let accounts = Arc::new(accounts);
    let source = Arc::new(CalibreCatalogSource::logging_to(log.clone()));
    let served = Arc::new(
        ServedLibrary::new(accounts.clone(), source.clone(), state_directory.clone())
            .with_library_roots(config.library_roots.clone())
            .logging_to(log.clone()),
    );
    let clients = config.api.client_resolver()?;
    let addresses = api::addresses::Addresses::new(
        config.api.public_addresses()?,
        clients.clone(),
        api::PublicUrl::parse(&format!("http://localhost:{}", config.api.listen.port())).ok(),
        config
            .config_file
            .as_ref()
            .map(|path| path.display().to_string()),
    );
    let open_at = browser_address(&config, &addresses);
    match served.open_registered()? {
        Some(info) if info.available => log.info(format!(
            "citadel_server library={} path={}",
            info.name, info.path
        )),
        Some(info) => log.warn(format!(
            "citadel_server warning=\"library {} at {} is unavailable: {}\"",
            info.name,
            info.path,
            info.problem.unwrap_or_default()
        )),
        None => log.info(format!(
            "citadel_server library=none message=\"No library yet; an administrator sets one up at {open_at}\""
        )),
    }
    let setup_code = if accounts
        .administrator_exists()
        .map_err(|error| error.to_string())?
    {
        None
    } else {
        let code = generate_setup_code();
        log.info(setup_code_announcement(&code, &open_at));
        Some(code)
    };

    let (readers, users) = OpdsReaders::open(
        accounts.clone(),
        {
            let served = served.clone();
            move || served.library_id()
        },
        log.clone(),
    )?;
    let readers = Arc::new(readers);
    let service = OpdsService::with_ephemeral_credentials(source.clone(), users, opds_host);
    // OPDS believes the same proxies.
    service.use_client_addresses(clients.clone());
    let mut status_changes = service.subscribe();
    service.refresh_credentials_with({
        let readers = readers.clone();
        move |update| readers.refresh(|users| update.replace(users))
    });
    let touched = accounts.clone();
    let warn = log.clone();
    service.on_device_key_used(move |key_id| {
        if let Err(error) = touched.touch_device_key(key_id) {
            warn.warn(format!(
                "citadel_server warning=\"could not record device key use: {error}\""
            ));
        }
    });
    let mut opds_started = false;
    ensure_opds_started(
        &service,
        &config,
        source.is_open(),
        &mut opds_started,
        &*log,
    )
    .await?;
    if let Some(status) = status_changes.take_change() {
        log_status(&*log, &status);
    }

    let secrets = match open_secrets(&state_directory, &accounts, &*log) {
        Ok(secrets) => secrets,
        Err(error) => {
            service.stop().await;
            return Err(error);
        }
    };
    let access = api::ApiAccess {
        accounts: accounts.clone(),
        served: served.clone(),
        addresses: addresses.clone(),
        secrets: secrets.clone(),
        setup_code,
        updates: updates::Updates::new(
            release::VERSION,
            updates::UpdateChecks::for_build(
                &config.updates,
                release::VERSION,
                !cfg!(debug_assertions),
            ),
        ),
        verifier: citadel_opds::verifier::VerifierPool::start(),
    };
    access.updates.spawn(http.clone(), log.clone());
    let staging = match api::Staging::open(
        state_directory.join(UPLOADS_DIRECTORY),
        config.api.uploads.clone(),
    ) {
        Ok(staging) => staging,
        Err(error) => {
            service.stop().await;
            return Err(error);
        }
    };
    let metadata = match api::Metadata::new(config.api.metadata.clone(), http) {
        Ok(metadata) => Arc::new(metadata),
        Err(error) => {
            service.stop().await;
            return Err(error);
        }
    };
    let source_client = metadata.client();
    {
        let accounts = accounts.clone();
        let vault = secrets.clone();
        let client = source_client.clone();
        let warn = log.clone();
        let listener: Arc<dyn Fn() + Send + Sync> = Arc::new(move || {
            let service = citadel_core::sources::SourceService::new(&accounts, &vault, &*client);
            if let Err(error) = service.rematch_changed_libraries(citadel_core::sources::unix_now())
            {
                warn.warn(format!(
                    "citadel_server warning=\"source rematch failed: {error}\""
                ));
            }
        });
        source.set_library_change_listener(listener);
    }
    let _sources_scheduler = spawn_source_scheduler(
        accounts.clone(),
        secrets.clone(),
        source_client,
        log.clone(),
    );
    let router = api::router(
        source.clone(),
        &service,
        access,
        config.api.web_directory.as_deref(),
        staging,
        metadata,
    );
    let mut api = match api_listener.start(config.api.listen, router, clients).await {
        Ok(api) => {
            let known: Vec<String> = addresses
                .all()
                .into_iter()
                .map(|address| address.origin().to_string())
                .collect();
            log.info(format!(
                "citadel_server api=http://{} public_urls={}",
                config.api.listen,
                if known.is_empty() {
                    "any".to_string()
                } else {
                    known.join(",")
                }
            ));
            api
        }
        Err(error) => {
            service.stop().await;
            return Err(error);
        }
    };

    // OPDS reads its keys from citadel.db before every sign-in, so the
    // server only has to start it once web setup opens a library.
    let mut shutdown = shutdown;
    loop {
        tokio::select! {
            result = &mut shutdown => {
                result?;
                break;
            }
            error = api.wait() => {
                service.stop().await;
                return Err(error);
            }
            Some(status) = status_changes.next() => log_status(&*log, &status),
            () = served.changed() => {
                if let Err(error) = ensure_opds_started(&service, &config, source.is_open(), &mut opds_started, &*log).await {
                    api.stop().await;
                    service.stop().await;
                    return Err(error);
                }
            }
        }
    }

    api.stop().await;
    let stopped = service.stop().await;
    log_status(&*log, &stopped);
    Ok(())
}

struct AbortOnDrop(tokio::task::JoinHandle<()>);

impl Drop for AbortOnDrop {
    fn drop(&mut self) {
        self.0.abort();
    }
}

fn spawn_source_scheduler(
    accounts: Arc<CitadelStore>,
    vault: Arc<citadel_core::vault::Vault>,
    client: Arc<citadel_metadata::MetadataClient>,
    log: Arc<dyn shell::ServerLog>,
) -> AbortOnDrop {
    let task = tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(
            citadel_core::sources::SCHEDULER_TICK_SECONDS,
        ));
        interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            interval.tick().await;
            let now = citadel_core::sources::unix_now();
            let service = citadel_core::sources::SourceService::new(&accounts, &vault, &*client);
            if let Err(error) = service.rematch_changed_libraries(now) {
                log.warn(format!(
                    "citadel_server warning=\"source rematch failed: {error}\""
                ));
            }
            match service.refresh_due(now).await {
                Ok(summary) if summary.attempted > 0 => log.info(format!(
                    "citadel_server sources_refreshed attempted={} succeeded={} failed={}",
                    summary.attempted, summary.succeeded, summary.failed
                )),
                Err(error) => log.warn(format!(
                    "citadel_server warning=\"source refresh failed: {error}\""
                )),
                Ok(_) => {}
            }
        }
    });
    AbortOnDrop(task)
}

/// `citadel.db` can't be opened. Rather than exit (and, under a restart
/// policy, loop), keep answering until stopped: health fails with the
/// reason and the browser shows it. Exits with the reason once stopped.
async fn serve_unavailable(
    config: &ServerConfig,
    reason: String,
    api_listener: &dyn shell::ApiListener,
    log: &dyn shell::ServerLog,
    shutdown: shell::ShellFuture<Result<(), String>>,
) -> Result<(), String> {
    log.warn(format!(
        "citadel_server error=\"{reason}\" message=\"Citadel can't open its database. It \
         keeps answering so health checks and the browser show this; fix it and restart.\""
    ));
    let router = api::unavailable_router(reason.clone(), config.api.web_directory.as_deref());
    let mut api = api_listener
        .start(config.api.listen, router, config.api.client_resolver()?)
        .await?;
    log.info(format!(
        "citadel_server api=http://{} health=failing",
        config.api.listen
    ));
    tokio::select! {
        result = shutdown => result?,
        error = api.wait() => return Err(error),
    }
    api.stop().await;
    Err(reason)
}

/// Where to tell people to open Citadel: the first known address, else the
/// listener. A listener on every interface (a container) is reached at
/// localhost here, or at this machine's own address from elsewhere, which
/// the second part says.
struct OpenAt {
    url: String,
    elsewhere: Option<String>,
}

impl std::fmt::Display for OpenAt {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match &self.elsewhere {
            Some(elsewhere) => write!(f, "{} (or {elsewhere})", self.url),
            None => write!(f, "{}", self.url),
        }
    }
}

fn browser_address(config: &ServerConfig, addresses: &api::addresses::Addresses) -> OpenAt {
    if let Some(address) = addresses.all().into_iter().next() {
        return OpenAt {
            url: address.origin().to_string(),
            elsewhere: None,
        };
    }
    let listen = config.api.listen;
    if listen.ip().is_unspecified() {
        OpenAt {
            url: format!("http://localhost:{}", listen.port()),
            elsewhere: Some(format!("this server's address, port {}", listen.port())),
        }
    } else {
        OpenAt {
            url: format!("http://{listen}"),
            elsewhere: None,
        }
    }
}

/// The setup code for people reading the log: a box that stands out among
/// the other lines, then one JSON line for anything that parses the log.
fn setup_code_announcement(code: &str, open_at: &OpenAt) -> String {
    let rule = "=".repeat(64);
    let open = match &open_at.elsewhere {
        Some(elsewhere) => format!(
            "  Open {}\n  (or {elsewhere}) and enter this setup code:",
            open_at.url
        ),
        None => format!("  Open {} and enter this setup code:", open_at.url),
    };
    let json = serde_json::json!({
        "citadel_server": "setup_code",
        "setup_code": code,
        "url": open_at.url,
    });
    format!(
        "\n{rule}\n  Set up Citadel\n\n{open}\n\n      {code}\n\n  \
         It creates the administrator account. Until then, a new\n  \
         code is printed each time the server starts.\n{rule}\n\n{json}"
    )
}

/// Starts OPDS once there is a library to serve. It needs no reader yet: it
/// refuses every request until a device key exists. A start that fails is fatal, as a port the operator chose being taken was
/// before. Status changes are logged as the service publishes them.
async fn ensure_opds_started(
    service: &OpdsService,
    config: &ServerConfig,
    ready: bool,
    started: &mut bool,
    log: &dyn shell::ServerLog,
) -> Result<(), String> {
    if *started || !ready {
        return Ok(());
    }
    let status = service
        .start(config.sharing.start_config())
        .await
        .map_err(|error| error.message)?;
    if is_fatal_startup(&status) {
        log_status(log, &status);
        return Err(status
            .error
            .map(|error| error.message)
            .unwrap_or_else(|| "OPDS failed to start".to_string()));
    }
    *started = true;
    Ok(())
}

/// The admin CLI and the setup routes change `citadel.db`: added, removed
/// and re-granted users, and new, rotated and revoked device keys. OPDS asks
/// before every sign-in, so a change applies to the next request.
struct OpdsReaders {
    accounts: Arc<CitadelStore>,
    log: Arc<dyn shell::ServerLog>,
    library_id: Box<dyn Fn() -> Option<String> + Send + Sync>,
    seen: Mutex<Seen>,
}

struct Seen {
    at: (StoreVersion, Option<String>),
    /// The last refresh failure, so it is reported once rather than on every
    /// request.
    failure: Option<String>,
}

impl OpdsReaders {
    /// With the served library's reader keys as they are now.
    fn open(
        accounts: Arc<CitadelStore>,
        library_id: impl Fn() -> Option<String> + Send + Sync + 'static,
        log: Arc<dyn shell::ServerLog>,
    ) -> Result<(Self, Vec<DeviceKeyVerifier>), String> {
        let version = accounts.version().map_err(|error| error.to_string())?;
        let library = library_id();
        let users = opds_users(&accounts, library.as_deref())?;
        let readers = Self {
            accounts,
            log,
            library_id: Box::new(library_id),
            seen: Mutex::new(Seen {
                at: (version, library),
                failure: None,
            }),
        };
        Ok((readers, users))
    }

    /// Hands the served library's reader keys to `install` if `citadel.db` or
    /// the served library changed since the last refresh. Installs while
    /// holding the lock, so requests refreshing at once install in order and
    /// a change, once noticed, is always installed.
    fn refresh(&self, install: impl FnOnce(Vec<DeviceKeyVerifier>)) {
        let mut seen = self
            .seen
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        // Read before loading: a write that lands in between is picked up next time.
        let loaded = self
            .accounts
            .version()
            .map_err(|error| error.to_string())
            .map(|version| (version, (self.library_id)()))
            .and_then(|now| {
                if now == seen.at {
                    return Ok(None);
                }
                let users = opds_users(&self.accounts, now.1.as_deref())?;
                Ok(Some((now, users)))
            });
        match loaded {
            Ok(None) => {}
            Ok(Some((now, users))) => {
                install(users);
                seen.at = now;
                seen.failure = None;
            }
            Err(error) => {
                if seen.failure.as_ref() != Some(&error) {
                    self.log.warn(format!(
                        "citadel_server warning=\"could not refresh OPDS users: {error}\""
                    ));
                    seen.failure = Some(error);
                }
            }
        }
    }
}

fn is_fatal_startup(status: &OpdsServiceStatus) -> bool {
    matches!(
        status.state,
        OpdsLifecycleState::Error | OpdsLifecycleState::Stopped
    )
}

fn log_status(log: &dyn shell::ServerLog, status: &OpdsServiceStatus) {
    let urls = if status.urls.is_empty() {
        "-".to_string()
    } else {
        status.urls.join(",")
    };
    let error_code = status
        .error
        .as_ref()
        .map(|error| format!("{:?}", error.code))
        .unwrap_or_else(|| "-".to_string());
    let message = status
        .error
        .as_ref()
        .map(|error| format!("{:?}", error.message))
        .unwrap_or_else(|| "-".to_string());
    log.info(format!(
        "citadel_server state={:?} port={} urls={} error={} message={}",
        status.state,
        status
            .config
            .as_ref()
            .map(|config| config.port.to_string())
            .unwrap_or_else(|| "-".to_string()),
        urls,
        error_code,
        message
    ));
}

#[cfg(unix)]
pub(crate) async fn shutdown_signal() -> Result<(), String> {
    use tokio::signal::unix::{signal, SignalKind};

    let mut interrupt = signal(SignalKind::interrupt())
        .map_err(|error| format!("could not install SIGINT handler: {error}"))?;
    let mut terminate = signal(SignalKind::terminate())
        .map_err(|error| format!("could not install SIGTERM handler: {error}"))?;
    tokio::select! {
        _ = interrupt.recv() => Ok(()),
        _ = terminate.recv() => Ok(()),
    }
}

#[cfg(not(unix))]
pub(crate) async fn shutdown_signal() -> Result<(), String> {
    tokio::signal::ctrl_c()
        .await
        .map_err(|error| format!("could not install Ctrl-C handler: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    mod opds_readers {
        use citadel_core::store::LibraryPermission;

        use super::*;

        fn installed(readers: &OpdsReaders) -> Option<Vec<String>> {
            let mut installed = None;
            readers.refresh(|users| {
                installed = Some(users.into_iter().map(|user| user.username).collect());
            });
            installed
        }

        #[test]
        fn installs_only_what_changed_since_the_last_refresh() {
            let directory = tempfile::tempdir().unwrap();
            let path = directory.path().join("citadel.db");
            let accounts = Arc::new(CitadelStore::open(&path).unwrap());
            std::fs::create_dir(directory.path().join("books")).unwrap();
            accounts
                .register_library("library", &directory.path().join("books"), None)
                .unwrap();
            let served = Arc::new(Mutex::new(Some("library".to_string())));
            let (readers, users) = OpdsReaders::open(
                accounts.clone(),
                {
                    let served = served.clone();
                    move || served.lock().unwrap().clone()
                },
                Arc::new(shell::StdLog),
            )
            .unwrap();
            assert!(users.is_empty());
            assert_eq!(installed(&readers), None, "nothing changed");

            // The admin CLI is another process with its own connection.
            let cli = CitadelStore::open(&path).unwrap();
            cli.create_user("reader", "password").unwrap();
            cli.grant("reader", "library", LibraryPermission::View)
                .unwrap();
            cli.create_device_key("reader", "Kobo").unwrap();
            assert_eq!(installed(&readers), Some(vec!["reader".to_string()]));
            assert_eq!(installed(&readers), None);

            // A library that can't be loaded installs nothing and is retried
            // until it can.
            *served.lock().unwrap() = Some("unregistered".to_string());
            assert_eq!(installed(&readers), None);
            *served.lock().unwrap() = None;
            assert_eq!(installed(&readers), Some(Vec::new()));
        }
    }

    #[test]
    fn the_setup_code_stands_out_and_has_a_line_to_parse() {
        let open_at = OpenAt {
            url: "http://localhost:8081".into(),
            elsewhere: Some("this server's address, port 8081".into()),
        };
        let announcement = setup_code_announcement("K7QD-M2XV-H9RW", &open_at);
        assert!(
            announcement.contains("\n      K7QD-M2XV-H9RW\n"),
            "{announcement}"
        );
        assert!(announcement.contains("(or this server's address, port 8081)"));
        let last: serde_json::Value =
            serde_json::from_str(announcement.lines().last().unwrap()).unwrap();
        assert_eq!(
            last,
            serde_json::json!({
                "citadel_server": "setup_code",
                "setup_code": "K7QD-M2XV-H9RW",
                "url": "http://localhost:8081",
            })
        );
        let lines: Vec<&str> = announcement.lines().collect();
        let banner = &lines[..lines.len() - 1];
        let width = banner.iter().map(|line| line.len()).max().unwrap();
        assert!(width <= 72, "the box fits a narrow terminal: {width}");
    }

    #[test]
    fn arguments_take_a_config_file_or_fall_back_to_the_environment() {
        let file = || ConfigSource::File(PathBuf::from("/tmp/s.toml"));
        assert_eq!(
            invocation_from_args(["citadel-server", "--config", "/tmp/s.toml"]).unwrap(),
            Invocation::Serve(file())
        );
        assert_eq!(
            invocation_from_args(["citadel-server", "--config", "/tmp/s.toml", "users", "list"])
                .unwrap(),
            Invocation::Admin(file(), vec!["users".into(), "list".into()])
        );
        assert_eq!(
            invocation_from_args(["citadel-server"]).unwrap(),
            Invocation::Serve(ConfigSource::Environment)
        );
        assert_eq!(
            invocation_from_args(["citadel-server", "users", "list"]).unwrap(),
            Invocation::Admin(
                ConfigSource::Environment,
                vec!["users".into(), "list".into()]
            )
        );
        assert_eq!(
            invocation_from_args(["citadel-server", "health"]).unwrap(),
            Invocation::Health(ConfigSource::Environment)
        );
        assert_eq!(
            invocation_from_args(["citadel-server", "--config", "/tmp/s.toml", "health"]).unwrap(),
            Invocation::Health(file())
        );
        assert_eq!(
            invocation_from_args(["citadel-server", "--version"]).unwrap(),
            Invocation::Version
        );
        assert!(invocation_from_args(["citadel-server", "--version", "extra"]).is_err());
        assert!(invocation_from_args(["citadel-server", "--config"]).is_err());
        assert!(invocation_from_args(["citadel-server", "--help"]).is_err());
    }

    const API: &str =
        "[api]\nlisten = \"127.0.0.1:8081\"\npublicUrls = [\"https://books.example.com\"]\n";
    const SHARING: &str = "[sharing]\nport = 8080\ntarget = \"localNetworks\"\n";

    #[test]
    fn api_is_required_and_needs_valid_addresses_and_a_listener() {
        let error = load_config_text(SHARING).unwrap_err();
        assert!(error.contains("[api] table is required"), "{error}");
        // No public URLs: Citadel answers at any address.
        let without_addresses = toml::from_str::<ServerConfig>(&format!(
            "{SHARING}[api]\nlisten = \"127.0.0.1:8081\"\n"
        ))
        .unwrap();
        assert!(validate_config(&without_addresses).is_ok());
        let listed = toml::from_str::<ServerConfig>(&format!(
            "{SHARING}[api]\nlisten = \"127.0.0.1:8081\"\npublicUrls = [\"https://books.example.com\", \"http://nas.local:8081\"]\ntrustedProxies = [\"172.18.0.0/16\"]\n"
        ))
        .unwrap();
        assert!(validate_config(&listed).is_ok());
        assert_eq!(listed.api.public_addresses().unwrap().len(), 2);
        let renamed = toml::from_str::<ServerConfig>(&format!(
            "{SHARING}[api]\nlisten = \"127.0.0.1:8081\"\npublicUrl = \"https://books.example.com\"\n"
        ))
        .unwrap();
        let error = validate_config(&renamed).unwrap_err();
        assert!(error.contains("replaced by publicUrls"), "{error}");
        for invalid in [
            "publicUrls = [\"nas.local\"]",
            "trustedProxies = [\"proxy\"]",
        ] {
            let config = toml::from_str::<ServerConfig>(&format!(
                "{SHARING}[api]\nlisten = \"127.0.0.1:8081\"\n{invalid}\n"
            ))
            .unwrap();
            assert!(validate_config(&config).is_err(), "{invalid}");
        }
        let with_api = format!("{SHARING}{API}");
        assert!(validate_config(&toml::from_str::<ServerConfig>(&with_api).unwrap()).is_ok());
        for everywhere in ["0.0.0.0:8081", "[::]:8081"] {
            let text = with_api.replace("127.0.0.1:8081", everywhere);
            assert!(
                validate_config(&toml::from_str::<ServerConfig>(&text).unwrap()).is_ok(),
                "{everywhere}"
            );
        }
        for invalid in [
            with_api.replace("127.0.0.1:8081", "169.254.10.1:8081"),
            with_api.replace("127.0.0.1:8081", "127.0.0.1:0"),
            with_api.replace("https://books.example.com", "books.example.com"),
        ] {
            assert!(validate_config(&toml::from_str::<ServerConfig>(&invalid).unwrap()).is_err());
        }
        let config = toml::from_str::<ServerConfig>(&format!(
            "{with_api}\n[api.uploads]\nmaxFileBytes = 1048576\nmaxUploadsPerUser = 2\n"
        ))
        .unwrap();
        let uploads = &config.api.uploads;
        assert_eq!(
            (uploads.max_file_bytes, uploads.max_uploads_per_user),
            (1048576, 2)
        );
        assert_eq!(
            uploads.chunk_bytes,
            api::UploadConfig::default().chunk_bytes
        );
        assert!(validate_config(&config).is_ok());
        let error = validate_config(
            &toml::from_str::<ServerConfig>(&format!(
                "{with_api}\n[api.uploads]\nchunkBytes = 10\n"
            ))
            .unwrap(),
        )
        .unwrap_err();
        assert!(error.contains("chunkBytes"), "{error}");
        assert!(toml::from_str::<ServerConfig>(&format!(
            "{with_api}\n[api.uploads]\nmaxSize = 10\n"
        ))
        .is_err());
    }

    fn load_config_text(text: &str) -> Result<ServerConfig, String> {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("server.toml");
        std::fs::write(&path, text).unwrap();
        load_config(&path)
    }

    #[test]
    fn removed_settings_explain_their_replacements() {
        let config: ServerConfig = toml::from_str(&format!(
            "[sharing]\nport = 8080\nauthenticationEnabled = true\ntarget = \"localNetworks\"\n{API}"
        ))
        .unwrap();
        let error = validate_config(&config).unwrap_err();
        assert!(error.contains("always requires sign-in"), "{error}");
        assert!(error.contains("users keys"), "{error}");

        let config: ServerConfig =
            toml::from_str(&format!("libraryPath = \"/srv/books\"\n{SHARING}{API}")).unwrap();
        let error = validate_config(&config).unwrap_err();
        assert!(error.contains("libraryPath has been removed"), "{error}");
        assert!(error.contains("libraries add"), "{error}");
    }

    #[test]
    fn config_rejects_relative_paths_unknown_fields_and_invalid_ports() {
        for text in [
            format!("stateDirectory = \"state\"\n{SHARING}{API}"),
            format!("stateDirectory = \"/tmp/state\"\nunknown = true\n{SHARING}{API}"),
            format!(
                "stateDirectory = \"/tmp/state\"\n[sharing]\nport = 0\ntarget = \"localNetworks\"\n{API}"
            ),
        ] {
            let rejected = match toml::from_str::<ServerConfig>(&text) {
                Ok(config) => validate_config(&config).is_err(),
                Err(_) => true,
            };
            assert!(rejected, "{text}");
        }
    }
}

#[cfg(unix)]
fn xdg_state_directory(xdg: Option<&Path>, home: Option<&Path>) -> Result<PathBuf, String> {
    xdg.filter(|path| path.is_absolute())
        .map(|path| path.join("citadel"))
        .or_else(|| {
            home.filter(|path| path.is_absolute())
                .map(|path| path.join(".local/state/citadel"))
        })
        .ok_or_else(|| "Set an absolute stateDirectory or configure XDG_STATE_HOME/HOME.".into())
}

fn default_state_directory() -> Result<PathBuf, String> {
    #[cfg(unix)]
    {
        xdg_state_directory(
            std::env::var_os("XDG_STATE_HOME").as_deref().map(Path::new),
            dirs::home_dir().as_deref(),
        )
    }
    #[cfg(not(unix))]
    {
        dirs::data_local_dir()
            .map(|path| path.join("citadel"))
            .ok_or_else(|| "Set an absolute stateDirectory.".into())
    }
}

#[cfg(test)]
mod environment_tests {
    use super::*;
    #[cfg(unix)]
    #[test]
    fn xdg_state_defaults_and_relative_xdg_values() {
        assert_eq!(
            xdg_state_directory(Some(Path::new("/state")), Some(Path::new("/home/reader")))
                .unwrap(),
            PathBuf::from("/state/citadel")
        );
        assert_eq!(
            xdg_state_directory(None, Some(Path::new("/home/reader"))).unwrap(),
            PathBuf::from("/home/reader/.local/state/citadel")
        );
        assert_eq!(
            xdg_state_directory(Some(Path::new("relative")), Some(Path::new("/home/reader")))
                .unwrap(),
            PathBuf::from("/home/reader/.local/state/citadel")
        );
        assert!(xdg_state_directory(None, None).is_err());
    }
}
