//! Book-metadata providers. Hardcover (GraphQL), Library of Congress, the
//! Deutsche Nationalbibliothek and K10plus (SRU/MARCXML), and Open Library
//! (JSON-REST) all return the unified [`BookMetadata`] from a single search
//! call. The desktop and the server share one [`MetadataClient`] each; see
//! `docs/adr/0010-metadata-lookup-on-the-server.md`.
use std::{
    collections::HashMap,
    hash::{BuildHasher, RandomState},
    sync::{Arc, Mutex},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use citadel_core::contracts::sources::{Feed, FeedEntry, FeedRef};
use citadel_core::sources::{
    SourceFeedClient, SourceFetchError, SourceFetchErrorKind, SourceFuture,
};

mod covers;
mod error;
mod guard;
mod http;
pub mod model;
mod providers;

pub use covers::{CoverOptions, CoverPolicy, HostRule};
pub use error::{MetadataError, MetadataErrorKind};
pub use model::{BookMetadata, GenreCandidate, MetadataProvider, ProviderStatus};
pub use providers::hardcover::{
    FeedFetchOptions, CAPABILITIES as HARDCOVER_CAPABILITIES, SOURCE_ID as HARDCOVER_SOURCE_ID,
};

use providers::{hardcover, openlibrary, source, sru};

const HARDCOVER_FEED_INTERVAL: Duration = Duration::from_millis(1100);
const HARDCOVER_FEED_MAX_WAIT: Duration = Duration::from_secs(60);
/// How long a listing of someone's feeds answers `recent_feeds`.
const HARDCOVER_FEED_LIST_TTL: Duration = Duration::from_secs(10 * 60);
const HARDCOVER_FEED_RETRIES: u32 = 2;

#[derive(Default)]
struct HardcoverFeedState {
    account_id: Option<i32>,
    next_slot: Option<tokio::time::Instant>,
    blocked_until: Option<tokio::time::Instant>,
}

/// A clean ISBN miss is remembered this long, so re-importing a book no
/// source knows doesn't ask every source again.
const MISS_TTL: Duration = Duration::from_secs(10 * 60);
const MAX_MISSES: usize = 2048;

/// How the client identifies itself to providers.
#[derive(Clone, Debug, Default)]
pub struct ClientOptions {
    /// The host application's version, sent as `Citadel/<version>`.
    pub version: String,
    /// An operator contact (URL or email) appended to the User-Agent, as
    /// Open Library asks of heavy clients.
    pub contact: Option<String>,
    pub covers: CoverOptions,
}

/// Where each provider lives. Only tests point these anywhere else.
#[derive(Clone, Debug)]
pub struct Endpoints {
    pub openlibrary: String,
    pub hardcover: String,
    pub loc: String,
    pub dnb: String,
    pub k10plus: String,
    /// Which hosts each provider's cover images may come from.
    pub covers: CoverPolicy,
}

impl Default for Endpoints {
    fn default() -> Self {
        let sru = |provider| {
            source::endpoint(provider)
                .expect("SRU providers have endpoints")
                .base_url
                .to_string()
        };
        Self {
            openlibrary: openlibrary::BASE_URL.into(),
            hardcover: hardcover::API_URL.into(),
            loc: sru(MetadataProvider::Loc),
            dnb: sru(MetadataProvider::Dnb),
            k10plus: sru(MetadataProvider::K10plus),
            covers: CoverPolicy::default(),
        }
    }
}

impl Endpoints {
    fn sru(&self, provider: MetadataProvider) -> &str {
        match provider {
            MetadataProvider::Loc => &self.loc,
            MetadataProvider::Dnb => &self.dnb,
            _ => &self.k10plus,
        }
    }
}

pub fn user_agent(options: &ClientOptions) -> String {
    let contact = options
        .contact
        .as_deref()
        .map(|contact| contact.trim())
        .filter(|contact| !contact.is_empty())
        .map(|contact| format!("; {contact}"))
        .unwrap_or_default();
    format!("Citadel/{} (+metadata-lookup{contact})", options.version)
}

/// Looks books up for every user of one Citadel process. Cheap to share
/// behind an `Arc`; credentials are passed per call and never retained.
pub struct MetadataClient {
    http: http::Http,
    covers: covers::Covers,
    guards: guard::Guards,
    endpoints: Endpoints,
    misses: Mutex<HashMap<(MetadataProvider, String), Instant>>,
    hardcover_feeds: Mutex<HashMap<u64, HardcoverFeedState>>,
    hardcover_feed_lists: Mutex<HashMap<u64, (Instant, Vec<Feed>)>>,
    hardcover_feed_hasher: RandomState,
}

impl MetadataClient {
    /// `http` makes the requests, such as `citadel_host::ReqwestHttp`.
    pub fn new(
        options: ClientOptions,
        http: std::sync::Arc<dyn citadel_core::http::HttpClient>,
    ) -> Result<Self, MetadataError> {
        Self::with_endpoints(options, Endpoints::default(), http)
    }

    pub fn with_endpoints(
        options: ClientOptions,
        endpoints: Endpoints,
        http: std::sync::Arc<dyn citadel_core::http::HttpClient>,
    ) -> Result<Self, MetadataError> {
        let user_agent = user_agent(&options);
        Ok(Self {
            http: http::Http::new(http.clone(), &user_agent),
            covers: covers::Covers::new(
                http,
                &user_agent,
                endpoints.covers.clone(),
                options.covers,
            ),
            guards: guard::Guards::new(),
            endpoints,
            misses: Mutex::default(),
            hardcover_feeds: Mutex::default(),
            hardcover_feed_lists: Mutex::default(),
            hardcover_feed_hasher: RandomState::new(),
        })
    }

    /// Providers skipped for a while after failing repeatedly, with how long
    /// they stay skipped.
    pub fn skipped_providers(&self) -> Vec<(MetadataProvider, std::time::Duration)> {
        self.guards.skipped(std::time::Instant::now())
    }

    /// Free-text search a provider. A clean "no results" is `Ok(vec![])`.
    pub async fn search(
        &self,
        provider: MetadataProvider,
        query: &str,
        credential: Option<&str>,
    ) -> Result<Vec<BookMetadata>, MetadataError> {
        let query = query.trim();
        if query.is_empty() {
            return Ok(Vec::new());
        }
        let credential = require_credential(provider, credential)?;
        let mut books = self
            .guards
            .run(provider, credential, || async {
                match provider {
                    MetadataProvider::Hardcover => {
                        hardcover::search(
                            &self.http,
                            &self.endpoints.hardcover,
                            credential.unwrap_or_default(),
                            query,
                        )
                        .await
                    }
                    MetadataProvider::Loc | MetadataProvider::Dnb | MetadataProvider::K10plus => {
                        sru::search(
                            &self.http,
                            self.endpoints.sru(provider),
                            sru_endpoint(provider),
                            query,
                            None,
                        )
                        .await
                    }
                    MetadataProvider::OpenLibrary => {
                        openlibrary::search(&self.http, &self.endpoints.openlibrary, query).await
                    }
                }
            })
            .await?;
        self.covers.register(&mut books);
        Ok(books)
    }

    /// Look a provider up by ISBN. A clean "no match" is `Ok(vec![])`.
    pub async fn by_isbn(
        &self,
        provider: MetadataProvider,
        isbn: &str,
        credential: Option<&str>,
    ) -> Result<Vec<BookMetadata>, MetadataError> {
        let isbn = isbn.trim();
        if isbn.is_empty() {
            return Err(MetadataError::invalid("ISBN is empty"));
        }
        let credential = require_credential(provider, credential)?;
        let miss_key = (
            provider,
            model::canonical_isbn13(isbn).unwrap_or_else(|| isbn.to_string()),
        );
        if self.recently_missed(&miss_key, Instant::now()) {
            return Ok(Vec::new());
        }
        let mut books = self
            .guards
            .run(provider, credential, || async {
                match provider {
                    MetadataProvider::Hardcover => {
                        hardcover::search_by_isbn(
                            &self.http,
                            &self.endpoints.hardcover,
                            credential.unwrap_or_default(),
                            isbn,
                        )
                        .await
                    }
                    MetadataProvider::Loc | MetadataProvider::Dnb | MetadataProvider::K10plus => {
                        sru::search(
                            &self.http,
                            self.endpoints.sru(provider),
                            sru_endpoint(provider),
                            "",
                            Some(isbn),
                        )
                        .await
                    }
                    MetadataProvider::OpenLibrary => {
                        openlibrary::search_by_isbn(&self.http, &self.endpoints.openlibrary, isbn)
                            .await
                    }
                }
            })
            .await?;
        if books.is_empty() {
            self.note_miss(miss_key, Instant::now());
        }
        self.covers.register(&mut books);
        Ok(books)
    }

    /// Check that a provider is reachable and the credential, if it needs
    /// one, is accepted. Returns the provider account's name when it has one.
    pub async fn test(
        &self,
        provider: MetadataProvider,
        credential: Option<&str>,
    ) -> Result<Option<String>, MetadataError> {
        let credential = require_credential(provider, credential)?;
        self.guards
            .run(provider, credential, || async {
                match provider {
                    MetadataProvider::Hardcover => {
                        hardcover::test(
                            &self.http,
                            &self.endpoints.hardcover,
                            credential.unwrap_or_default(),
                        )
                        .await
                    }
                    MetadataProvider::Loc | MetadataProvider::Dnb | MetadataProvider::K10plus => {
                        sru::search(
                            &self.http,
                            self.endpoints.sru(provider),
                            sru_endpoint(provider),
                            "test",
                            None,
                        )
                        .await
                        .map(|_| None)
                    }
                    MetadataProvider::OpenLibrary => {
                        openlibrary::test(&self.http, &self.endpoints.openlibrary)
                            .await
                            .map(|_| None)
                    }
                }
            })
            .await
    }

    /// Every reading status and owned list on the Hardcover account, with
    /// paging over lists and source web URLs when the account has a username.
    pub async fn hardcover_list_feeds(
        &self,
        credential: Option<&str>,
    ) -> Result<Vec<Feed>, MetadataError> {
        let credential = require_credential(MetadataProvider::Hardcover, credential)?
            .ok_or_else(|| MetadataError::invalid("API key is empty"))?;
        let data = self
            .hardcover_query(credential, &hardcover::account_and_statuses_body())
            .await?;
        let (account, mut feeds) = hardcover::parse_account_and_statuses(&data)?;
        self.cache_hardcover_account(credential, account.id);
        let mut offset = 0i32;
        loop {
            let body = hardcover::lists_body(account.id, hardcover::LISTS_PAGE_SIZE as i32, offset);
            let data = self.hardcover_query(credential, &body).await?;
            let page = hardcover::parse_lists(&data, account.username.as_deref())?;
            let received = page.len();
            feeds.extend(page);
            if received < hardcover::LISTS_PAGE_SIZE {
                break;
            }
            offset += hardcover::LISTS_PAGE_SIZE as i32;
        }
        Ok(feeds)
    }

    /// Paged entries for one Hardcover feed, in stable source order. With
    /// `options.all_editions`, ISBNs and ASINs from every edition of each book
    /// are included as well as the selected edition's.
    pub async fn hardcover_feed_entries(
        &self,
        credential: Option<&str>,
        feed: &FeedRef,
        options: FeedFetchOptions,
    ) -> Result<Vec<FeedEntry>, MetadataError> {
        let credential = require_credential(MetadataProvider::Hardcover, credential)?
            .ok_or_else(|| MetadataError::invalid("API key is empty"))?;
        let page_size = options.effective_page_size();
        let limit = i32::try_from(page_size).unwrap_or(hardcover::MAX_FEED_PAGE_SIZE as i32);
        let mut entries = Vec::new();
        let mut offset = 0i32;
        match hardcover::feed_target(feed)? {
            hardcover::FeedTarget::Status(status_id) => {
                let user_id = self.hardcover_account_id(credential).await?;
                loop {
                    let body = hardcover::status_entries_body(
                        user_id,
                        status_id,
                        limit,
                        offset,
                        options.all_editions,
                    );
                    let data = self.hardcover_query(credential, &body).await?;
                    let page = hardcover::parse_status_entries(&data, options.all_editions)?;
                    let received = page.len();
                    entries.extend(page);
                    if received < page_size {
                        break;
                    }
                    offset += limit;
                }
            }
            hardcover::FeedTarget::List(list_id) => loop {
                let body =
                    hardcover::list_entries_body(list_id, limit, offset, options.all_editions);
                let data = self.hardcover_query(credential, &body).await?;
                let page = hardcover::parse_list_entries(&data, options.all_editions)?;
                let received = page.len();
                entries.extend(page);
                if received < page_size {
                    break;
                }
                offset += limit;
            },
        }
        Ok(entries)
    }

    async fn hardcover_account_id(&self, credential: &str) -> Result<i32, MetadataError> {
        if let Some(account_id) = self.cached_hardcover_account(credential) {
            return Ok(account_id);
        }
        let data = self
            .hardcover_query(credential, &hardcover::me_body())
            .await?;
        let account = hardcover::parse_account(&data)?;
        self.cache_hardcover_account(credential, account.id);
        Ok(account.id)
    }

    fn cached_hardcover_account(&self, credential: &str) -> Option<i32> {
        let key = self.hardcover_feed_hasher.hash_one(credential);
        self.hardcover_feeds
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .get(&key)
            .and_then(|state| state.account_id)
    }

    fn cache_hardcover_account(&self, credential: &str, account_id: i32) {
        let key = self.hardcover_feed_hasher.hash_one(credential);
        self.hardcover_feeds
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .entry(key)
            .or_default()
            .account_id = Some(account_id);
    }

    async fn hardcover_query(
        &self,
        credential: &str,
        body: &serde_json::Value,
    ) -> Result<serde_json::Value, MetadataError> {
        let mut attempts = 0u32;
        loop {
            let wait = self.reserve_hardcover_slot(credential)?;
            if !wait.is_zero() {
                tokio::time::sleep(wait).await;
            }
            let result = self
                .guards
                .run(MetadataProvider::Hardcover, Some(credential), || async {
                    hardcover::execute_query(
                        &self.http,
                        &self.endpoints.hardcover,
                        credential,
                        body,
                    )
                    .await
                })
                .await;
            match result {
                Ok((data, limits)) => {
                    let now_unix = SystemTime::now()
                        .duration_since(UNIX_EPOCH)
                        .map(|duration| duration.as_secs() as i64)
                        .unwrap_or(0);
                    if let Some(wait) = limits.suggested_wait(now_unix) {
                        self.block_hardcover(credential, wait);
                    }
                    return Ok(data);
                }
                Err(error) => {
                    if let MetadataErrorKind::RateLimited { retry_after } = error.kind {
                        self.block_hardcover(credential, retry_after);
                        if attempts < HARDCOVER_FEED_RETRIES
                            && retry_after <= HARDCOVER_FEED_MAX_WAIT
                        {
                            attempts += 1;
                            tokio::time::sleep(retry_after).await;
                            continue;
                        }
                    }
                    return Err(error);
                }
            }
        }
    }

    fn reserve_hardcover_slot(&self, credential: &str) -> Result<Duration, MetadataError> {
        let key = self.hardcover_feed_hasher.hash_one(credential);
        let now = tokio::time::Instant::now();
        let mut states = self
            .hardcover_feeds
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let state = states.entry(key).or_default();
        let earliest = now
            .max(state.blocked_until.unwrap_or(now))
            .max(state.next_slot.unwrap_or(now));
        let wait = earliest.saturating_duration_since(now);
        if wait > HARDCOVER_FEED_MAX_WAIT {
            return Err(MetadataError::rate_limited(wait));
        }
        state.next_slot = Some(earliest + HARDCOVER_FEED_INTERVAL);
        Ok(wait)
    }

    fn block_hardcover(&self, credential: &str, wait: Duration) {
        let key = self.hardcover_feed_hasher.hash_one(credential);
        let until = tokio::time::Instant::now() + wait;
        let mut states = self
            .hardcover_feeds
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let state = states.entry(key).or_default();
        state.blocked_until = Some(
            state
                .blocked_until
                .map_or(until, |current| current.max(until)),
        );
    }

    /// Refresh the cover IDs of results a host is serving from its own
    /// cache, so they stay resolvable while shown.
    pub fn register_covers(&self, books: &mut [BookMetadata]) {
        self.covers.register(books);
    }

    /// A small JPEG of a result's cover, for showing beside the result.
    pub async fn cover_preview(&self, cover_id: &str) -> Result<Arc<Vec<u8>>, MetadataError> {
        self.covers.preview(cover_id).await
    }

    /// Start fetching a chosen cover at full size so applying it is quick.
    pub async fn prefetch_cover(&self, cover_id: &str) -> Result<(), MetadataError> {
        self.covers.prefetch(cover_id).await
    }

    /// The full-size cover as a re-encoded JPEG, ready to store on a book.
    pub async fn cover_image(&self, cover_id: &str) -> Result<Arc<Vec<u8>>, MetadataError> {
        self.covers.full(cover_id).await
    }

    fn recently_missed(&self, key: &(MetadataProvider, String), now: Instant) -> bool {
        self.misses
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .get(key)
            .is_some_and(|missed_at| now.saturating_duration_since(*missed_at) < MISS_TTL)
    }

    fn note_miss(&self, key: (MetadataProvider, String), now: Instant) {
        let mut misses = self
            .misses
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if misses.len() >= MAX_MISSES {
            misses.retain(|_, missed_at| now.saturating_duration_since(*missed_at) < MISS_TTL);
            if misses.len() >= MAX_MISSES {
                misses.clear();
            }
        }
        misses.insert(key, now);
    }
}

impl SourceFeedClient for MetadataClient {
    fn list_feeds<'a>(
        &'a self,
        source: &'a str,
        credential: &'a str,
    ) -> SourceFuture<'a, Vec<Feed>> {
        Box::pin(async move {
            if source != HARDCOVER_SOURCE_ID {
                return Err(SourceFetchError::new(
                    SourceFetchErrorKind::InvalidArgument,
                    format!("Unknown source '{source}'."),
                ));
            }
            let feeds = self
                .hardcover_list_feeds(Some(credential))
                .await
                .map_err(source_fetch_error)?;
            let key = self.hardcover_feed_hasher.hash_one(credential);
            self.hardcover_feed_lists
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner())
                .insert(key, (Instant::now(), feeds.clone()));
            Ok(feeds)
        })
    }

    fn recent_feeds<'a>(
        &'a self,
        source: &'a str,
        credential: &'a str,
    ) -> SourceFuture<'a, Vec<Feed>> {
        let key = self.hardcover_feed_hasher.hash_one(credential);
        let recent = self
            .hardcover_feed_lists
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .get(&key)
            .filter(|(listed_at, _)| listed_at.elapsed() < HARDCOVER_FEED_LIST_TTL)
            .map(|(_, feeds)| feeds.clone());
        match recent {
            Some(feeds) if source == HARDCOVER_SOURCE_ID => Box::pin(async move { Ok(feeds) }),
            _ => self.list_feeds(source, credential),
        }
    }

    fn fetch_entries<'a>(
        &'a self,
        source: &'a str,
        credential: &'a str,
        feed: &'a FeedRef,
    ) -> SourceFuture<'a, Vec<FeedEntry>> {
        Box::pin(async move {
            if source != HARDCOVER_SOURCE_ID {
                return Err(SourceFetchError::new(
                    SourceFetchErrorKind::InvalidArgument,
                    format!("Unknown source '{source}'."),
                ));
            }
            self.hardcover_feed_entries(Some(credential), feed, FeedFetchOptions::default())
                .await
                .map_err(source_fetch_error)
        })
    }
}

fn source_fetch_error(error: MetadataError) -> SourceFetchError {
    let kind = match error.kind {
        MetadataErrorKind::InvalidArgument => SourceFetchErrorKind::InvalidArgument,
        MetadataErrorKind::Unauthorized => SourceFetchErrorKind::Unauthorized,
        MetadataErrorKind::RateLimited { retry_after } => SourceFetchErrorKind::RateLimited {
            retry_after_secs: retry_after.as_secs().max(1),
        },
        MetadataErrorKind::Unavailable { .. }
        | MetadataErrorKind::Upstream
        | MetadataErrorKind::Gone
        | MetadataErrorKind::TooLarge => SourceFetchErrorKind::Unavailable,
    };
    SourceFetchError::new(kind, error.message)
}

/// Check an uploaded cover image and re-encode it as a JPEG, refusing
/// anything over `max_bytes`, unreadable, or too large to decode safely.
pub async fn reencode_cover(bytes: Vec<u8>, max_bytes: u64) -> Result<Vec<u8>, MetadataError> {
    if bytes.len() as u64 > max_bytes {
        return Err(MetadataError::new(
            MetadataErrorKind::TooLarge,
            format!(
                "Cover images are limited to {} MiB.",
                max_bytes / (1024 * 1024)
            ),
        ));
    }
    covers::reencode(bytes, None).await
}

fn sru_endpoint(provider: MetadataProvider) -> &'static source::SruEndpoint {
    source::endpoint(provider).expect("SRU providers have endpoints")
}

/// Keyed providers need a non-empty credential; keyless ones ignore any.
fn require_credential(
    provider: MetadataProvider,
    credential: Option<&str>,
) -> Result<Option<&str>, MetadataError> {
    if !provider.requires_key() {
        return Ok(None);
    }
    match credential.map(str::trim).filter(|key| !key.is_empty()) {
        Some(key) => Ok(Some(key)),
        None => Err(MetadataError::invalid("API key is empty")),
    }
}

#[cfg(test)]
mod tests {
    use std::sync::{
        atomic::{AtomicUsize, Ordering},
        Arc,
    };

    use axum::{
        extract::State,
        http::{HeaderMap, StatusCode},
        response::IntoResponse,
        routing::{get, post},
        Json, Router,
    };
    use citadel_core::contracts::sources::{FeedKind, Identifier, IdentifierKind, ReadingStatus};

    use super::*;

    /// Where the stand-in provider lives, and a client that reaches it.
    /// Requests are answered by `router` in-process; nothing listens.
    fn serve(router: Router) -> (String, Arc<dyn citadel_core::http::HttpClient>) {
        (
            "http://127.0.0.1".to_string(),
            Arc::new(citadel_host::RouterHttp::new(router)),
        )
    }

    /// A provider nobody can reach.
    fn unreachable() -> (String, Arc<dyn citadel_core::http::HttpClient>) {
        struct Refused;
        impl citadel_core::http::HttpClient for Refused {
            fn send(
                &self,
                _: citadel_core::http::HttpRequest,
            ) -> citadel_core::http::HttpFuture<'static, citadel_core::http::HttpResponse>
            {
                Box::pin(async {
                    Err(citadel_core::http::HttpError::new(
                        citadel_core::http::HttpErrorKind::Connection,
                        "connection refused",
                    ))
                })
            }
        }
        ("http://127.0.0.1".to_string(), Arc::new(Refused))
    }

    fn client(
        (openlibrary, http): (String, Arc<dyn citadel_core::http::HttpClient>),
    ) -> MetadataClient {
        MetadataClient::with_endpoints(
            ClientOptions {
                version: "test".into(),
                ..ClientOptions::default()
            },
            Endpoints {
                openlibrary,
                ..Endpoints::default()
            },
            http,
        )
        .unwrap()
    }

    #[test]
    fn user_agent_names_the_operator_contact() {
        let mut options = ClientOptions {
            version: "1.2.3".into(),
            ..ClientOptions::default()
        };
        assert_eq!(user_agent(&options), "Citadel/1.2.3 (+metadata-lookup)");
        options.contact = Some(" admin@example.com ".into());
        assert_eq!(
            user_agent(&options),
            "Citadel/1.2.3 (+metadata-lookup; admin@example.com)"
        );
    }

    #[tokio::test]
    async fn keyed_providers_refuse_an_empty_credential_before_any_request() {
        let client = client(unreachable());
        for credential in [None, Some(""), Some("  ")] {
            let error = client
                .search(MetadataProvider::Hardcover, "dune", credential)
                .await
                .unwrap_err();
            assert_eq!(error.kind, MetadataErrorKind::InvalidArgument);
        }
    }

    #[tokio::test]
    async fn isbn_misses_are_remembered_across_isbn_forms() {
        let hits = Arc::new(AtomicUsize::new(0));
        let provider = serve(
            Router::new()
                .route(
                    "/api/books",
                    get(|State(hits): State<Arc<AtomicUsize>>| async move {
                        hits.fetch_add(1, Ordering::SeqCst);
                        axum::Json(serde_json::json!({}))
                    }),
                )
                .with_state(hits.clone()),
        );
        let client = client(provider);
        for isbn in ["9780553103540", "0553103547", "978-0-553-10354-0"] {
            assert!(client
                .by_isbn(MetadataProvider::OpenLibrary, isbn, None)
                .await
                .unwrap()
                .is_empty());
        }
        assert_eq!(hits.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn upstream_429_is_reported_and_honoured() {
        let hits = Arc::new(AtomicUsize::new(0));
        let provider = serve(
            Router::new()
                .route(
                    "/search.json",
                    get(|State(hits): State<Arc<AtomicUsize>>| async move {
                        hits.fetch_add(1, Ordering::SeqCst);
                        (
                            axum::http::StatusCode::TOO_MANY_REQUESTS,
                            [("retry-after", "120")],
                            "slow down",
                        )
                    }),
                )
                .with_state(hits.clone()),
        );
        let client = client(provider);
        for _ in 0..2 {
            let error = client
                .search(MetadataProvider::OpenLibrary, "dune", None)
                .await
                .unwrap_err();
            assert!(matches!(
                error.kind,
                MetadataErrorKind::RateLimited { retry_after } if retry_after > Duration::from_secs(100)
            ));
        }
        assert_eq!(hits.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn search_errors_never_echo_the_query_url() {
        let client = client(unreachable());
        let error = client
            .search(MetadataProvider::OpenLibrary, "secret title", None)
            .await
            .unwrap_err();
        assert_eq!(error.kind, MetadataErrorKind::Upstream);
        assert!(!error.message.contains("secret"), "{}", error.message);
    }

    fn jpeg(width: u32, height: u32) -> Vec<u8> {
        let image = image::RgbImage::from_pixel(width, height, image::Rgb([20, 90, 160]));
        let mut bytes = Vec::new();
        image::codecs::jpeg::JpegEncoder::new(&mut bytes)
            .encode_image(&image)
            .unwrap();
        bytes
    }

    /// A Hardcover stand-in whose results point at images on the same
    /// loopback server, one per refusal case.
    async fn cover_server() -> (
        (String, Arc<dyn citadel_core::http::HttpClient>),
        Arc<AtomicUsize>,
    ) {
        use axum::{http::header, response::IntoResponse, routing::post};
        let image_hits = Arc::new(AtomicUsize::new(0));
        let base = Arc::new(Mutex::new(String::new()));
        let router = Router::new()
            .route(
                "/graphql",
                post({
                    let base = base.clone();
                    move || {
                        let base = base.lock().unwrap().clone();
                        async move {
                            let hits: Vec<_> = ["ok", "big", "html", "slow", "offsite", "hop"]
                                .iter()
                                .enumerate()
                                .map(|(id, name)| serde_json::json!({"document": {
                                    "id": id, "title": name, "image": {"url": format!("{base}/img/{name}")}
                                }}))
                                .collect();
                            axum::Json(serde_json::json!({"data": {"search": {"ids": [], "results": {"hits": hits}}}}))
                        }
                    }
                }),
            )
            .route(
                "/img/{name}",
                get({
                    let base = base.clone();
                    move |axum::extract::Path(name): axum::extract::Path<String>,
                          State(hits): State<Arc<AtomicUsize>>| {
                        let base = base.lock().unwrap().clone();
                        async move {
                            hits.fetch_add(1, Ordering::SeqCst);
                            match name.as_str() {
                                "ok" | "final" => {
                                    ([(header::CONTENT_TYPE, "image/jpeg")], jpeg(900, 1350)).into_response()
                                }
                                "big" => ([(header::CONTENT_TYPE, "image/jpeg")], vec![0u8; 4096]).into_response(),
                                "html" => ([(header::CONTENT_TYPE, "text/html")], "<html>").into_response(),
                                "slow" => std::future::pending().await,
                                "offsite" => (
                                    axum::http::StatusCode::FOUND,
                                    [(header::LOCATION, base.replace("127.0.0.1", "localhost") + "/img/ok")],
                                )
                                    .into_response(),
                                _ => (axum::http::StatusCode::FOUND, [(header::LOCATION, "/img/final")])
                                    .into_response(),
                            }
                        }
                    }
                }),
            )
            .with_state(image_hits.clone());
        let provider = serve(router);
        *base.lock().unwrap() = provider.0.clone();
        (provider, image_hits)
    }

    fn cover_client(
        (base, http): &(String, Arc<dyn citadel_core::http::HttpClient>),
        policy: CoverPolicy,
    ) -> MetadataClient {
        MetadataClient::with_endpoints(
            ClientOptions {
                version: "test".into(),
                contact: None,
                covers: CoverOptions {
                    max_image_bytes: 1024 * 1024,
                    fetch_timeout: Duration::from_millis(500),
                    ..CoverOptions::default()
                },
            },
            Endpoints {
                hardcover: format!("{base}/graphql"),
                covers: policy,
                ..Endpoints::default()
            },
            http.clone(),
        )
        .unwrap()
    }

    fn loopback_policy() -> CoverPolicy {
        CoverPolicy {
            hosts: vec![(
                MetadataProvider::Hardcover,
                HostRule::Exact("127.0.0.1".into()),
            )],
            https_only: false,
        }
    }

    // On a paused clock the slow cover's timeout is decided by the order of
    // events, not by how fast this machine fetches the others.
    #[tokio::test(start_paused = true)]
    async fn covers_are_fetched_only_through_their_ids_and_within_limits() {
        let (provider, image_hits) = cover_server().await;
        let client = cover_client(&provider, loopback_policy());
        let books = client
            .search(MetadataProvider::Hardcover, "dune", Some("key"))
            .await
            .unwrap();
        let id = |title: &str| {
            books
                .iter()
                .find(|book| book.title == title)
                .and_then(|book| book.cover_id.clone())
                .unwrap()
        };
        let json = serde_json::to_string(&books).unwrap();
        assert!(
            !json.contains("127.0.0.1"),
            "URLs never reach clients: {json}"
        );

        let preview = client.cover_preview(&id("ok")).await.unwrap();
        let decoded = image::load_from_memory(&preview).unwrap();
        assert_eq!((decoded.width(), decoded.height()), (400, 600));
        client.cover_preview(&id("ok")).await.unwrap();
        assert_eq!(image_hits.load(Ordering::SeqCst), 1, "preview cached");

        client.prefetch_cover(&id("ok")).await.unwrap();
        let full = client.cover_image(&id("ok")).await.unwrap();
        let decoded = image::load_from_memory(&full).unwrap();
        assert_eq!((decoded.width(), decoded.height()), (900, 1350));
        assert_eq!(
            image_hits.load(Ordering::SeqCst),
            2,
            "apply uses the prefetch"
        );

        let hop = client.cover_image(&id("hop")).await.unwrap();
        assert!(
            image::load_from_memory(&hop).is_ok(),
            "same-host redirects are followed"
        );

        for (title, kind) in [
            ("big", MetadataErrorKind::InvalidArgument),
            ("html", MetadataErrorKind::Upstream),
            ("slow", MetadataErrorKind::Upstream),
            ("offsite", MetadataErrorKind::Upstream),
        ] {
            let error = client.cover_image(&id(title)).await.unwrap_err();
            assert_eq!(error.kind, kind, "{title}: {}", error.message);
        }
        assert_eq!(
            client
                .cover_image("0123456789abcdef0123456789abcdef")
                .await
                .unwrap_err()
                .kind,
            MetadataErrorKind::Gone
        );
    }

    #[tokio::test]
    async fn oversized_covers_are_refused_while_downloading() {
        let ((base, http), _) = cover_server().await;
        let client = MetadataClient::with_endpoints(
            ClientOptions {
                version: "test".into(),
                contact: None,
                covers: CoverOptions {
                    max_image_bytes: 1024,
                    ..CoverOptions::default()
                },
            },
            Endpoints {
                hardcover: format!("{base}/graphql"),
                covers: loopback_policy(),
                ..Endpoints::default()
            },
            http,
        )
        .unwrap();
        let books = client
            .search(MetadataProvider::Hardcover, "dune", Some("key"))
            .await
            .unwrap();
        let big = books.iter().find(|book| book.title == "big").unwrap();
        let error = client
            .cover_image(big.cover_id.as_deref().unwrap())
            .await
            .unwrap_err();
        assert_eq!(error.kind, MetadataErrorKind::TooLarge);
    }

    #[tokio::test]
    async fn production_policy_never_registers_plain_http_or_unknown_hosts() {
        let (provider, _) = cover_server().await;
        let client = cover_client(&provider, CoverPolicy::default());
        let books = client
            .search(MetadataProvider::Hardcover, "dune", Some("key"))
            .await
            .unwrap();
        assert!(books.iter().all(|book| book.cover_id.is_none()));
    }

    #[tokio::test]
    async fn uploaded_covers_are_size_checked_and_reencoded() {
        let jpeg = reencode_cover(jpeg(10, 10), 1024 * 1024).await.unwrap();
        assert!(image::load_from_memory(&jpeg).is_ok());
        assert_eq!(
            reencode_cover(vec![0; 2048], 1024).await.unwrap_err().kind,
            MetadataErrorKind::TooLarge
        );
        assert_eq!(
            reencode_cover(b"GIF89a nope".to_vec(), 1024)
                .await
                .unwrap_err()
                .kind,
            MetadataErrorKind::InvalidArgument
        );
    }

    #[derive(Clone)]
    struct FeedRequest {
        query: String,
        variables: serde_json::Value,
        authorization: Option<String>,
    }

    fn hardcover_fixture(json: &str) -> serde_json::Value {
        serde_json::from_str(json).unwrap()
    }

    fn hardcover_test_client(http: Arc<dyn citadel_core::http::HttpClient>) -> MetadataClient {
        MetadataClient::with_endpoints(
            ClientOptions {
                version: "test".into(),
                ..ClientOptions::default()
            },
            Endpoints {
                hardcover: "http://127.0.0.1/graphql".into(),
                ..Endpoints::default()
            },
            http,
        )
        .unwrap()
    }

    fn record_feed_request(
        requests: &Arc<Mutex<Vec<FeedRequest>>>,
        headers: &HeaderMap,
        body: &serde_json::Value,
    ) {
        requests.lock().unwrap().push(FeedRequest {
            query: body
                .get("query")
                .and_then(|query| query.as_str())
                .unwrap_or_default()
                .to_string(),
            variables: body
                .get("variables")
                .cloned()
                .unwrap_or(serde_json::Value::Null),
            authorization: headers
                .get("authorization")
                .and_then(|value| value.to_str().ok())
                .map(String::from),
        });
    }

    #[tokio::test(start_paused = true)]
    async fn hardcover_feeds_lists_statuses_and_lists_with_source_urls() {
        let account = hardcover_fixture(include_str!("../fixtures/hardcover_feeds_account.json"));
        let lists = hardcover_fixture(include_str!("../fixtures/hardcover_feeds_lists.json"));
        let requests = Arc::new(Mutex::new(Vec::new()));
        let router = Router::new().route(
            "/graphql",
            post({
                let requests = requests.clone();
                move |headers: HeaderMap, Json(body): Json<serde_json::Value>| {
                    let requests = requests.clone();
                    let account = account.clone();
                    let lists = lists.clone();
                    async move {
                        record_feed_request(&requests, &headers, &body);
                        let query = body["query"].as_str().unwrap_or_default();
                        if query.contains("HardcoverAccountAndStatuses") {
                            Json(account)
                        } else if query.contains("HardcoverLists") {
                            Json(lists)
                        } else {
                            panic!("unexpected query: {query}");
                        }
                    }
                }
            }),
        );
        let (_, http) = serve(router);
        let client = hardcover_test_client(http);
        let feeds = client
            .hardcover_list_feeds(Some("feed-token"))
            .await
            .unwrap();
        assert_eq!(feeds.len(), 8);
        let want = &feeds[0];
        assert_eq!(want.id, "status:1");
        assert_eq!(want.name, "Want to read");
        assert_eq!(
            want.kind,
            FeedKind::ReadingStatus(ReadingStatus::WantToRead)
        );
        assert_eq!(want.entry_count, None);
        assert_eq!(
            want.web_url.as_deref(),
            Some("https://hardcover.app/@reader/books/want-to-read")
        );
        let owned = feeds.iter().find(|feed| feed.id == "list:77").unwrap();
        assert_eq!(owned.kind, FeedKind::List);
        assert_eq!(owned.entry_count, Some(2));
        assert_eq!(owned.updated_at.as_deref(), Some("2026-02-03T04:05:06Z"));
        assert_eq!(
            owned.web_url.as_deref(),
            Some("https://hardcover.app/@reader/lists/owned")
        );
        let private = feeds.iter().find(|feed| feed.id == "list:78").unwrap();
        assert_eq!(private.web_url, None);
        assert_eq!(private.updated_at, None);
        let recorded = requests.lock().unwrap();
        assert_eq!(recorded.len(), 2);
        assert!(recorded
            .iter()
            .all(|request| request.authorization.as_deref() == Some("Bearer feed-token")));
        assert!(recorded[0].query.contains("me { id username }"));
        assert!(recorded[0].query.contains("user_book_statuses"));
        assert_eq!(recorded[1].variables["userId"], 42);
        assert_eq!(recorded[1].variables["limit"], 100);
        assert_eq!(recorded[1].variables["offset"], 0);
    }

    #[tokio::test(start_paused = true)]
    async fn hardcover_feed_entries_pages_and_dedupes_identifiers() {
        let entries = hardcover_fixture(include_str!(
            "../fixtures/hardcover_feeds_status_entries.json"
        ));
        let requests = Arc::new(Mutex::new(Vec::new()));
        let router = Router::new().route(
            "/graphql",
            post({
                let requests = requests.clone();
                move |headers: HeaderMap, Json(body): Json<serde_json::Value>| {
                    let requests = requests.clone();
                    let entries = entries.clone();
                    async move {
                        record_feed_request(&requests, &headers, &body);
                        let query = body["query"].as_str().unwrap_or_default();
                        if query.contains("HardcoverMe") {
                            Json(serde_json::json!({"data": {"me": [{"id": 42}]}}))
                        } else if query.contains("HardcoverStatusEntries") {
                            let offset = body["variables"]["offset"].as_i64().unwrap_or_default();
                            if offset == 0 {
                                Json(entries)
                            } else {
                                Json(serde_json::json!({"data": {"user_books": []}}))
                            }
                        } else {
                            panic!("unexpected query: {query}");
                        }
                    }
                }
            }),
        );
        let (_, http) = serve(router);
        let client = hardcover_test_client(http);
        let feed = FeedRef {
            id: "status:1".into(),
            kind: FeedKind::ReadingStatus(ReadingStatus::WantToRead),
        };
        let got = client
            .hardcover_feed_entries(
                Some("feed-token"),
                &feed,
                FeedFetchOptions {
                    all_editions: false,
                    page_size: 2,
                },
            )
            .await
            .unwrap();
        assert_eq!(got.len(), 2);
        assert_eq!(got[0].id, "101");
        assert_eq!(got[0].title, "Dune");
        assert_eq!(got[0].authors, ["Frank Herbert"]);
        assert_eq!(got[0].added_at.as_deref(), Some("2026-01-02"));
        assert_eq!(got[0].position, None);
        assert_eq!(
            got[0].web_url.as_deref(),
            Some("https://hardcover.app/books/dune")
        );
        assert_eq!(
            got[0].identifiers,
            vec![
                Identifier {
                    kind: IdentifierKind::HardcoverId,
                    value: "900".into()
                },
                Identifier {
                    kind: IdentifierKind::HardcoverSlug,
                    value: "dune".into()
                },
                Identifier {
                    kind: IdentifierKind::HardcoverEditionId,
                    value: "501".into()
                },
                Identifier {
                    kind: IdentifierKind::Isbn,
                    value: "0441172717".into()
                },
                Identifier {
                    kind: IdentifierKind::Isbn,
                    value: "9780441172719".into()
                },
                Identifier {
                    kind: IdentifierKind::Asin,
                    value: "B00TESTAS1".into()
                },
                Identifier {
                    kind: IdentifierKind::Goodreads,
                    value: "111".into()
                },
                Identifier {
                    kind: IdentifierKind::OpenLibrary,
                    value: "/books/OL1M".into()
                },
            ]
        );
        assert_eq!(got[1].id, "102");
        assert_eq!(got[1].title, "Second Book");
        assert!(got[1].authors.is_empty());
        assert_eq!(got[1].web_url, None);
        assert_eq!(got[1].added_at.as_deref(), Some("2026-01-05T08:09:10Z"));
        assert_eq!(
            got[1].identifiers,
            vec![
                Identifier {
                    kind: IdentifierKind::HardcoverId,
                    value: "901".into()
                },
                Identifier {
                    kind: IdentifierKind::Goodreads,
                    value: "222".into()
                },
            ]
        );
        {
            let recorded = requests.lock().unwrap();
            assert_eq!(recorded.len(), 3);
            assert!(recorded[0].query.contains("HardcoverMe"));
            let pages: Vec<_> = recorded
                .iter()
                .filter(|request| request.query.contains("HardcoverStatusEntries"))
                .collect();
            assert_eq!(pages.len(), 2);
            assert_eq!(pages[0].variables["offset"], 0);
            assert_eq!(pages[1].variables["offset"], 2);
            assert_eq!(pages[0].variables["limit"], 2);
            assert_eq!(pages[0].variables["userId"], 42);
            assert_eq!(pages[0].variables["statusId"], 1);
            assert!(!pages[0].query.contains("editions {"));
            assert!(pages[0].query.contains("order_by: [{id: asc}]"));
        }

        let got = client
            .hardcover_feed_entries(
                Some("feed-token"),
                &feed,
                FeedFetchOptions {
                    all_editions: true,
                    page_size: 100,
                },
            )
            .await
            .unwrap();
        let recorded = requests.lock().unwrap();
        assert_eq!(
            recorded.len(),
            4,
            "account id is cached for the second feed fetch"
        );
        assert!(recorded[3]
            .query
            .contains("editions { id isbn_10 isbn_13 asin }"));
        let identifiers = &got[0].identifiers;
        assert_eq!(identifiers.len(), 11);
        assert!(identifiers.contains(&Identifier {
            kind: IdentifierKind::Isbn,
            value: "0316556343".into()
        }));
        assert!(identifiers.contains(&Identifier {
            kind: IdentifierKind::Isbn,
            value: "9780316556347".into()
        }));
        assert!(identifiers.contains(&Identifier {
            kind: IdentifierKind::Asin,
            value: "B00TESTAS2".into()
        }));
        assert_eq!(
            identifiers
                .iter()
                .filter(|identifier| identifier.kind == IdentifierKind::Isbn
                    && identifier.value == "9780316556347")
                .count(),
            1
        );
    }

    #[tokio::test(start_paused = true)]
    async fn hardcover_list_feed_entries_reads_positions_and_all_editions() {
        let entries = hardcover_fixture(include_str!(
            "../fixtures/hardcover_feeds_list_entries.json"
        ));
        let requests = Arc::new(Mutex::new(Vec::new()));
        let router = Router::new().route(
            "/graphql",
            post({
                let requests = requests.clone();
                move |headers: HeaderMap, Json(body): Json<serde_json::Value>| {
                    let requests = requests.clone();
                    let entries = entries.clone();
                    async move {
                        record_feed_request(&requests, &headers, &body);
                        Json(entries)
                    }
                }
            }),
        );
        let (_, http) = serve(router);
        let client = hardcover_test_client(http);
        let feed = FeedRef {
            id: "list:77".into(),
            kind: FeedKind::List,
        };
        let got = client
            .hardcover_feed_entries(
                Some("feed-token"),
                &feed,
                FeedFetchOptions {
                    all_editions: false,
                    page_size: 1000,
                },
            )
            .await
            .unwrap();
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].id, "201");
        assert_eq!(got[0].position, Some(3));
        assert_eq!(got[0].added_at.as_deref(), Some("2026-02-04T05:06:07Z"));
        assert!(!got[0].identifiers.iter().any(|identifier| {
            identifier.value == "0596520689" || identifier.value == "9780596520687"
        }));
        let got = client
            .hardcover_feed_entries(
                Some("feed-token"),
                &feed,
                FeedFetchOptions {
                    all_editions: true,
                    page_size: 100,
                },
            )
            .await
            .unwrap();
        assert!(got[0].identifiers.iter().any(|identifier| {
            identifier.kind == IdentifierKind::Isbn && identifier.value == "0596520689"
        }));
        assert!(got[0].identifiers.iter().any(|identifier| {
            identifier.kind == IdentifierKind::Asin && identifier.value == "B00TESTAS3"
        }));
        let default = client
            .hardcover_feed_entries(Some("feed-token"), &feed, FeedFetchOptions::default())
            .await
            .unwrap();
        assert!(default[0].identifiers.iter().any(|identifier| {
            identifier.kind == IdentifierKind::Isbn && identifier.value == "0596520689"
        }));
        let recorded = requests.lock().unwrap();
        assert_eq!(recorded.len(), 3);
        assert_eq!(recorded[0].variables["listId"], 77);
        assert!(recorded[0]
            .query
            .contains("order_by: [{position: asc}, {id: asc}]"));
        assert!(!recorded[0].query.contains("HardcoverMe"));
    }

    #[tokio::test(start_paused = true)]
    async fn hardcover_feed_401_and_graphql_jwt_errors_are_unauthorized() {
        for body in [
            serde_json::json!({
                "error": "invalid_token",
                "error_description": "Token is not associated with a user"
            }),
            serde_json::json!({
                "errors": [{
                    "message": "Could not verify JWT",
                    "extensions": {"code": "invalid-jwt"}
                }]
            }),
        ] {
            let status = if body.get("error").is_some() {
                StatusCode::UNAUTHORIZED
            } else {
                StatusCode::OK
            };
            let router = Router::new().route(
                "/graphql",
                post(move || {
                    let body = body.clone();
                    async move { (status, Json(body)).into_response() }
                }),
            );
            let (_, http) = serve(router);
            let client = hardcover_test_client(http);
            let error = client
                .hardcover_list_feeds(Some("bad-feed-token"))
                .await
                .unwrap_err();
            assert_eq!(error.kind, MetadataErrorKind::Unauthorized);
            assert!(error.message.contains("Hardcover rejected the API key"));
            assert!(!error.message.contains("bad-feed-token"));
        }
    }

    #[tokio::test(start_paused = true)]
    async fn hardcover_feed_429_retries_and_paces_by_rate_limit_headers() {
        let account = hardcover_fixture(include_str!("../fixtures/hardcover_feeds_account.json"));
        let lists = hardcover_fixture(include_str!("../fixtures/hardcover_feeds_lists.json"));
        let attempts = Arc::new(Mutex::new(0usize));
        let router = Router::new().route(
            "/graphql",
            post({
                let attempts = attempts.clone();
                move |headers: HeaderMap, Json(body): Json<serde_json::Value>| {
                    let attempts = attempts.clone();
                    let account = account.clone();
                    let lists = lists.clone();
                    async move {
                        let query = body["query"].as_str().unwrap_or_default();
                        let mut count = attempts.lock().unwrap();
                        *count += 1;
                        let attempt = *count;
                        drop(count);
                        if attempt == 1 {
                            return (
                                StatusCode::TOO_MANY_REQUESTS,
                                [("retry-after", "0")],
                                Json(serde_json::json!({"error": "rate limit"})),
                            )
                                .into_response();
                        }
                        if query.contains("HardcoverAccountAndStatuses") {
                            let mut response = Json(account).into_response();
                            if headers.get("authorization").is_some() && attempt == 2 {
                                response.headers_mut().insert(
                                    "ratelimit",
                                    "\"Free\";r=0;t=5, \"daily\";r=100;t=0".parse().unwrap(),
                                );
                            }
                            response
                        } else {
                            Json(lists).into_response()
                        }
                    }
                }
            }),
        );
        let (_, http) = serve(router);
        let client = hardcover_test_client(http);
        let start = tokio::time::Instant::now();
        let feeds = client
            .hardcover_list_feeds(Some("feed-token"))
            .await
            .unwrap();
        assert_eq!(feeds.len(), 8);
        assert_eq!(
            *attempts.lock().unwrap(),
            3,
            "429 retried once before success"
        );
        assert!(
            start.elapsed() >= Duration::from_secs(5),
            "the ratelimit header's reset delay was honoured: {:?}",
            start.elapsed()
        );
    }
}
