use std::{
    collections::BTreeMap,
    env,
    io::Read,
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};

use citadel_core::contracts::sources::{FeedKind, IdentifierKind, ReadingStatus};
use citadel_core::http::{HttpClient, HttpFuture, HttpRequest, HttpResponse};
use citadel_core::sources::matcher::{load_library_identifiers, LibraryIndex};
use citadel_host::ReqwestHttp;
use citadel_metadata::{ClientOptions, FeedFetchOptions, MetadataClient};

#[derive(Clone)]
struct TimedHttp {
    inner: Arc<dyn HttpClient>,
    request_time: Arc<Mutex<Duration>>,
    requests: Arc<AtomicUsize>,
}

impl TimedHttp {
    fn new(inner: Arc<dyn HttpClient>) -> Self {
        Self {
            inner,
            request_time: Arc::new(Mutex::new(Duration::ZERO)),
            requests: Arc::new(AtomicUsize::new(0)),
        }
    }

    fn snapshot(&self) -> (usize, Duration) {
        (
            self.requests.load(Ordering::SeqCst),
            *self
                .request_time
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner()),
        )
    }
}

impl HttpClient for TimedHttp {
    fn send(&self, request: HttpRequest) -> HttpFuture<'static, HttpResponse> {
        let inner = self.inner.clone();
        let request_time = self.request_time.clone();
        let requests = self.requests.clone();
        Box::pin(async move {
            requests.fetch_add(1, Ordering::SeqCst);
            let start = Instant::now();
            let result = inner.send(request).await;
            *request_time
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner()) += start.elapsed();
            result
        })
    }
}

struct Options {
    metadata_path: PathBuf,
    all_editions: bool,
    page_size: usize,
}

fn parse_args() -> Result<Options, String> {
    let mut metadata_path = None;
    let mut all_editions = env::var("HARDCOVER_ALL_EDITIONS")
        .map(|value| matches!(value.trim(), "1" | "true" | "yes"))
        .unwrap_or(false);
    let mut page_size = env::var("HARDCOVER_PAGE_SIZE")
        .ok()
        .and_then(|value| value.trim().parse().ok())
        .unwrap_or(FeedFetchOptions::default().page_size);
    let mut args = env::args_os().skip(1);
    while let Some(arg) = args.next() {
        let arg = arg.to_string_lossy();
        match arg.as_ref() {
            "--all-editions" => all_editions = true,
            "--page-size" => {
                let value = args
                    .next()
                    .ok_or_else(|| "--page-size needs a value".to_string())?;
                page_size = value
                    .to_string_lossy()
                    .parse()
                    .map_err(|_| "--page-size must be a positive integer".to_string())?;
            }
            _ if arg.starts_with('-') => return Err(format!("unknown option {arg}")),
            _ => metadata_path = Some(PathBuf::from(arg.as_ref())),
        }
    }
    Ok(Options {
        metadata_path: metadata_path
            .ok_or_else(|| "usage: hardcover_feeds [--all-editions] [--page-size N] <metadata.db-or-library-dir>".to_string())?,
        all_editions,
        page_size,
    })
}

fn copy_metadata_read_only(metadata_path: &Path) -> Result<(tempfile::TempDir, PathBuf), String> {
    let source_db = if metadata_path.is_dir() {
        metadata_path.join("metadata.db")
    } else {
        metadata_path.to_path_buf()
    };
    let temp = tempfile::tempdir().map_err(|error| format!("create temp dir failed: {error}"))?;
    let copy_path = temp.path().join("metadata.db");
    std::fs::copy(&source_db, &copy_path).map_err(|error| {
        format!(
            "copy {} to a temporary directory failed: {error}",
            source_db.display()
        )
    })?;
    let mut permissions = std::fs::metadata(&copy_path)
        .map_err(|error| format!("stat metadata copy failed: {error}"))?
        .permissions();
    permissions.set_mode(0o444);
    std::fs::set_permissions(&copy_path, permissions)
        .map_err(|error| format!("chmod metadata copy failed: {error}"))?;
    let mut header = [0u8; 20];
    std::fs::File::open(&copy_path)
        .and_then(|mut file| file.read_exact(&mut header))
        .map_err(|error| format!("read metadata header failed: {error}"))?;
    if header[18] == 2 || header[19] == 2 {
        for suffix in ["-wal", "-shm"] {
            let sidecar = temp.path().join(format!("metadata.db{suffix}"));
            std::fs::File::create(&sidecar)
                .map_err(|error| format!("create empty WAL sidecar failed: {error}"))?;
            let mut permissions = std::fs::metadata(&sidecar)
                .map_err(|error| format!("stat WAL sidecar failed: {error}"))?
                .permissions();
            permissions.set_mode(0o444);
            std::fs::set_permissions(&sidecar, permissions)
                .map_err(|error| format!("chmod WAL sidecar failed: {error}"))?;
        }
    }
    Ok((temp, copy_path))
}

fn kind_label(kind: IdentifierKind) -> &'static str {
    match kind {
        IdentifierKind::HardcoverId => "hardcoverId",
        IdentifierKind::HardcoverSlug => "hardcoverSlug",
        IdentifierKind::HardcoverEditionId => "hardcoverEditionId",
        IdentifierKind::Isbn => "isbn",
        IdentifierKind::Asin => "asin",
        IdentifierKind::Goodreads => "goodreads",
        IdentifierKind::OpenLibrary => "openlibrary",
    }
}

fn feed_kind_label(kind: FeedKind) -> String {
    match kind {
        FeedKind::ReadingStatus(status) => format!("status:{}", reading_status_slug(status)),
        FeedKind::List => "list".to_string(),
    }
}

fn reading_status_slug(status: ReadingStatus) -> &'static str {
    match status {
        ReadingStatus::WantToRead => "want-to-read",
        ReadingStatus::CurrentlyReading => "currently-reading",
        ReadingStatus::Read => "read",
        ReadingStatus::Paused => "paused",
        ReadingStatus::DidNotFinish => "did-not-finish",
        ReadingStatus::Ignored => "ignored",
    }
}

struct FeedSummary {
    entries: usize,
    matched: usize,
    multi_book: usize,
    identifiers: usize,
}

async fn run() -> Result<(), String> {
    let token = env::var("HARDCOVER_TOKEN")
        .map(|value| value.trim().to_string())
        .map_err(|_| "HARDCOVER_TOKEN is not set".to_string())?;
    if token.is_empty() {
        return Err("HARDCOVER_TOKEN is empty".into());
    }
    let options = parse_args()?;
    let (temp, _copy_path) = copy_metadata_read_only(&options.metadata_path)?;
    let library = load_library_identifiers(temp.path())
        .map_err(|error| format!("load metadata copy failed: {error}"))?;
    let books_without_identifiers = library
        .iter()
        .filter(|(_, identifiers)| identifiers.is_empty())
        .count();
    let identifier_rows: usize = library
        .iter()
        .map(|(_, identifiers)| identifiers.len())
        .sum();
    let mut identifier_types: BTreeMap<String, usize> = BTreeMap::new();
    for (_, identifiers) in &library {
        for (label, _) in identifiers {
            *identifier_types
                .entry(label.to_ascii_lowercase())
                .or_default() += 1;
        }
    }
    println!(
        "LIBRARY books={} books_without_identifiers={} identifier_rows={} identifier_types={:?}",
        library.len(),
        books_without_identifiers,
        identifier_rows,
        identifier_types
    );
    let index = LibraryIndex::new(&library);

    let timed = TimedHttp::new(Arc::new(ReqwestHttp::new()));
    let (_, setup_api) = timed.snapshot();
    let client = MetadataClient::new(
        ClientOptions {
            version: env!("CARGO_PKG_VERSION").into(),
            ..ClientOptions::default()
        },
        Arc::new(timed.clone()),
    )
    .map_err(|error| error.message)?;
    let feeds = client
        .hardcover_list_feeds(Some(&token))
        .await
        .map_err(|error| error.message)?;
    let (setup_requests, setup_time) = timed.snapshot();
    println!(
        "FEEDS count={} setup_requests={} setup_api_ms={:.1} setup_api_total_ms={:.1}",
        feeds.len(),
        setup_requests,
        (setup_time - setup_api).as_secs_f64() * 1000.0,
        setup_time.as_secs_f64() * 1000.0
    );

    let fetch_options = FeedFetchOptions {
        all_editions: options.all_editions,
        page_size: options.page_size,
    };
    let run_start = Instant::now();
    let mut totals = FeedSummary {
        entries: 0,
        matched: 0,
        multi_book: 0,
        identifiers: 0,
    };
    for feed in &feeds {
        let (requests_before, api_before) = timed.snapshot();
        let wall_start = Instant::now();
        let entries = client
            .hardcover_feed_entries(Some(&token), &feed.as_ref(), fetch_options)
            .await
            .map_err(|error| error.message)?;
        let wall = wall_start.elapsed();
        let (requests_after, api_after) = timed.snapshot();
        let matches = index.match_entries(&entries);
        let matched = matches.iter().filter(|entry| !entry.is_empty()).count();
        let multi_book = matches.iter().filter(|entry| entry.books.len() > 1).count();
        let identifiers: usize = entries.iter().map(|entry| entry.identifiers.len()).sum();
        let mut by_kind: BTreeMap<&'static str, usize> = BTreeMap::new();
        for entry_match in &matches {
            for kind in entry_match.matched_kinds() {
                *by_kind.entry(kind_label(kind)).or_default() += 1;
            }
        }
        let ids_per_entry = if entries.is_empty() {
            0.0
        } else {
            identifiers as f64 / entries.len() as f64
        };
        println!(
            "FEED id={} name={:?} kind={} entries={} matched={} unmatched={} multi_book={} identifiers={} ids_per_entry={:.2} requests={} api_ms={:.1} wall_ms={:.1} matched_by_kind={:?}",
            feed.id,
            feed.name,
            feed_kind_label(feed.kind),
            entries.len(),
            matched,
            entries.len() - matched,
            multi_book,
            identifiers,
            ids_per_entry,
            requests_after - requests_before,
            (api_after - api_before).as_secs_f64() * 1000.0,
            wall.as_secs_f64() * 1000.0,
            by_kind
        );
        totals.entries += entries.len();
        totals.matched += matched;
        totals.multi_book += multi_book;
        totals.identifiers += identifiers;
    }
    let total_api_ms = timed.snapshot().1.as_secs_f64() * 1000.0;
    let total_ids_per_entry = if totals.entries == 0 {
        0.0
    } else {
        totals.identifiers as f64 / totals.entries as f64
    };
    println!(
        "SUMMARY all_editions={} page_size={} feeds={} entries={} matched={} unmatched={} multi_book={} identifiers={} ids_per_entry={:.2} total_requests={} total_api_ms={:.1} total_wall_ms={:.1}",
        fetch_options.all_editions,
        fetch_options.effective_page_size(),
        feeds.len(),
        totals.entries,
        totals.matched,
        totals.entries - totals.matched,
        totals.multi_book,
        totals.identifiers,
        total_ids_per_entry,
        timed.requests.load(Ordering::SeqCst),
        total_api_ms,
        run_start.elapsed().as_secs_f64() * 1000.0
    );
    Ok(())
}

#[tokio::main]
async fn main() {
    if let Err(error) = run().await {
        eprintln!("hardcover_feeds failed: {error}");
        std::process::exit(1);
    }
}
