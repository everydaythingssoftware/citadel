//! Admission: how many requests each listener serves at once, by class, and
//! how many each client may have in flight (ADR 0018). Every listener has its
//! own [`Limits`], so a flood on one never starves another.
//!
//! A slot is only ever held for work: a request's body is read before it
//! takes one (see [`Limits::admit`]), so a client that declares a body and
//! never sends it holds a connection, which the listener bounds, and no slot.
use std::{
    collections::{HashMap, VecDeque},
    future::Future,
    pin::Pin,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex, Weak,
    },
    task::{Context, Poll},
    time::{Duration, Instant},
};

use axum::{
    body::{Body, Bytes, HttpBody},
    extract::{Request, State},
    http::{header, Method, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
    Router,
};
use bytes::BytesMut;
use futures_util::StreamExt;
use http_body::{Frame, SizeHint};
use tokio::sync::{OwnedSemaphorePermit, Semaphore};

use crate::{
    client::{AddressKey, ClientAddress},
    listener::ConnectionControl,
};

const DEADLINE: Duration = Duration::from_secs(30);

/// The largest request body a listener reads unless told otherwise
/// ([`Limits::with_body_limit`]). OPDS requests carry no meaningful body.
pub const DEFAULT_BODY_BYTES: usize = 16 * 1024;
/// How much of its body any request may buffer before admission. Every
/// connection can hold this much, so the listener's connection cap bounds it.
pub const FREE_BODY_BYTES: usize = 16 * 1024;
/// Past [`FREE_BODY_BYTES`], how much all requests still sending their
/// bodies may buffer together on one listener, and how much of that one
/// client may.
pub const BODY_BUDGET_BYTES: usize = 32 * 1024 * 1024;
pub const CLIENT_BODY_BUDGET_BYTES: usize = 2 * 1024 * 1024;
/// How long health reports that admission turned requests away.
pub const PRESSURE_MEMORY: Duration = Duration::from_secs(30);

/// What kind of work a request is, which decides the pool it waits in.
#[derive(Clone, Copy, Debug, Eq, Hash, PartialEq)]
pub enum RequestClass {
    /// The web app's own files and other answers anyone may fetch.
    Public,
    /// JSON and feeds: answered quickly.
    Short,
    /// Long transfers: downloads and uploads.
    Stream,
}

/// Decides a request's class from its method and path.
pub type Classifier = fn(&Method, &str) -> RequestClass;

/// Requests served at once in each class.
#[derive(Clone, Copy, Debug)]
pub struct Capacities {
    pub public: usize,
    pub short: usize,
    pub stream: usize,
}

pub const API_CAPACITIES: Capacities = Capacities {
    public: 32,
    short: 64,
    stream: 32,
};
pub const OPDS_CAPACITIES: Capacities = Capacities {
    public: 0,
    short: 48,
    stream: 24,
};

/// Requests one client may have in flight, multiplied by
/// [`SOFT_MODE_MULTIPLIER`] when it may stand for many people.
pub const CLIENT_PUBLIC_IN_FLIGHT: usize = 8;
pub const CLIENT_SHORT_IN_FLIGHT: usize = 16;
pub const CLIENT_STREAM_IN_FLIGHT: usize = 4;
pub const SOFT_MODE_MULTIPLIER: usize = 8;

/// How long transfers must keep moving.
#[derive(Clone, Copy, Debug)]
pub struct StreamRules {
    /// A response body, or an upload's request body, moving less than
    /// `min_bytes` in any window this long ends.
    pub window: Duration,
    pub min_bytes: u64,
    /// An upload's request body that sends nothing for this long ends.
    pub upload_stall: Duration,
    /// Any other request body is read before admission: it ends if nothing
    /// arrives for `body_stall`, or if it isn't all there by
    /// `body_deadline`.
    pub body_stall: Duration,
    pub body_deadline: Duration,
}

impl Default for StreamRules {
    /// 1 KiB/s averaged over 60 s each way; 30 s without upload progress;
    /// other bodies within 30 s, never pausing for 10 s.
    fn default() -> Self {
        Self {
            window: Duration::from_secs(60),
            min_bytes: 60 * 1024,
            upload_stall: Duration::from_secs(30),
            body_stall: Duration::from_secs(10),
            body_deadline: DEADLINE,
        }
    }
}

#[derive(Clone)]
pub struct Limits {
    inner: Arc<Inner>,
}

struct Inner {
    capacities: Capacities,
    public: Arc<Semaphore>,
    short: Arc<Semaphore>,
    stream: Arc<Semaphore>,
    /// Of the stream slots, those uploads may take, so downloads always
    /// have the rest.
    uploads: Arc<Semaphore>,
    work: Arc<Semaphore>,
    /// Bytes past [`FREE_BODY_BYTES`] of bodies still arriving.
    body_budget: Arc<Semaphore>,
    clients: Mutex<HashMap<AddressKey, InFlight>>,
    classify: Classifier,
    deadline: Duration,
    rules: StreamRules,
    body_bytes: usize,
    pressure: Pressure,
}

/// When each class last turned a request away for want of a slot, so
/// health can say the server is busy. Several listeners may share one.
#[derive(Clone, Default)]
pub struct Pressure(Arc<Mutex<[Option<Instant>; 3]>>);

impl Pressure {
    /// The classes that turned a request away within `within`.
    pub fn refused_within(&self, within: Duration) -> Vec<RequestClass> {
        let refused = self.0.lock().unwrap();
        [
            RequestClass::Public,
            RequestClass::Short,
            RequestClass::Stream,
        ]
        .into_iter()
        .filter(|class| refused[class.index()].is_some_and(|when| when.elapsed() <= within))
        .collect()
    }

    fn note(&self, class: RequestClass) {
        self.0.lock().unwrap()[class.index()] = Some(Instant::now());
    }
}

#[derive(Default)]
struct InFlight {
    public: usize,
    short: usize,
    stream: usize,
    /// Body bytes charged to the budget.
    body: usize,
}

pub(crate) struct WorkUnavailable;
impl IntoResponse for WorkUnavailable {
    fn into_response(self) -> Response {
        busy()
    }
}

/// OPDS: book files stream; feeds and covers are short.
pub fn opds_class(_method: &Method, path: &str) -> RequestClass {
    if path.starts_with("/opds/books/") && path.contains("/files/") {
        RequestClass::Stream
    } else {
        RequestClass::Short
    }
}

impl Limits {
    pub fn new(capacities: Capacities, classify: Classifier) -> Self {
        Self::with_rules(capacities, classify, StreamRules::default())
    }

    /// For tests, which can't wait a minute for a slow transfer to end.
    #[doc(hidden)]
    pub fn with_rules(capacities: Capacities, classify: Classifier, rules: StreamRules) -> Self {
        Self {
            inner: Arc::new(Inner {
                capacities,
                public: Arc::new(Semaphore::new(capacities.public)),
                short: Arc::new(Semaphore::new(capacities.short)),
                stream: Arc::new(Semaphore::new(capacities.stream)),
                uploads: Arc::new(Semaphore::new(upload_slots(capacities.stream))),
                // Every admitted request can hold one blocking job.
                work: Arc::new(Semaphore::new(capacities.short + capacities.stream)),
                body_budget: Arc::new(Semaphore::new(BODY_BUDGET_BYTES)),
                clients: Mutex::default(),
                classify,
                deadline: DEADLINE,
                rules,
                body_bytes: DEFAULT_BODY_BYTES,
                pressure: Pressure::default(),
            }),
        }
    }

    /// Reads request bodies of up to `bytes` (the default is
    /// [`DEFAULT_BODY_BYTES`]); longer ones get 413. Set before the limits
    /// are shared.
    pub fn with_body_limit(self, bytes: usize) -> Self {
        self.change(|inner| inner.body_bytes = bytes)
    }

    /// Records refusals in `pressure`, which other listeners may share. Set
    /// before the limits are shared.
    pub fn with_pressure(self, pressure: Pressure) -> Self {
        self.change(|inner| inner.pressure = pressure)
    }

    fn change(self, change: impl FnOnce(&mut Inner)) -> Self {
        let mut inner = Arc::try_unwrap(self.inner)
            .ok()
            .expect("changed before the limits are shared");
        change(&mut inner);
        Self {
            inner: Arc::new(inner),
        }
    }

    pub fn pressure(&self) -> &Pressure {
        &self.inner.pressure
    }

    /// One OPDS listener's limits, recording refusals in `pressure`.
    pub fn opds_reporting(pressure: Pressure) -> Self {
        Self::opds().with_pressure(pressure)
    }

    /// One OPDS listener's limits.
    pub fn opds() -> Self {
        Self::new(OPDS_CAPACITIES, opds_class)
    }

    /// Admits `router`'s requests through these limits.
    pub fn admit<S: Clone + Send + Sync + 'static>(&self, router: Router<S>) -> Router<S> {
        router.layer(axum::middleware::from_fn_with_state(self.clone(), admit))
    }

    /// Free slots in `class`.
    pub fn available(&self, class: RequestClass) -> usize {
        self.pool(class).available_permits()
    }

    /// Nothing is admitted, counted or buffered: every slot, work permit and
    /// budget byte is back. For tests and the listener fuzz target.
    #[doc(hidden)]
    pub fn settled(&self) -> bool {
        let inner = &self.inner;
        inner.public.available_permits() == inner.capacities.public
            && inner.short.available_permits() == inner.capacities.short
            && inner.stream.available_permits() == inner.capacities.stream
            && inner.uploads.available_permits() == upload_slots(inner.capacities.stream)
            && inner.work.available_permits() == inner.capacities.short + inner.capacities.stream
            && inner.body_budget.available_permits() == BODY_BUDGET_BYTES
            && inner.clients.lock().unwrap().is_empty()
    }

    /// Body bytes past the free allowance being buffered now, for tests.
    #[doc(hidden)]
    pub fn buffered_body_bytes(&self) -> usize {
        BODY_BUDGET_BYTES - self.inner.body_budget.available_permits()
    }

    /// Reads `request`'s body, unless it has none, before it is admitted.
    async fn buffer(&self, request: Request, client: &ClientAddress) -> Result<Request, Response> {
        if request.body().is_end_stream() {
            return Ok(request);
        }
        let limit = self.inner.body_bytes;
        let declared = request
            .headers()
            .get(header::CONTENT_LENGTH)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.parse::<u64>().ok());
        if declared.is_some_and(|length| length > limit as u64) {
            return Err(closing(StatusCode::PAYLOAD_TOO_LARGE.into_response()));
        }
        let (parts, body) = request.into_parts();
        let _waiting = parts
            .extensions
            .get::<ConnectionControl>()
            .map(ConnectionControl::waiting_for_body);
        let multiplier = if client.is_soft() {
            SOFT_MODE_MULTIPLIER
        } else {
            1
        };
        let mut charge = BodyCharge {
            limits: self.inner.clone(),
            key: client.key(),
            client_budget: CLIENT_BODY_BUDGET_BYTES * multiplier,
            bytes: 0,
            permit: None,
        };
        match read_body(body, limit, self.inner.rules, &mut charge).await {
            Ok(bytes) => Ok(Request::from_parts(parts, Body::from(bytes))),
            Err(unread) => Err(closing(match unread {
                Unread::TooLarge => StatusCode::PAYLOAD_TOO_LARGE.into_response(),
                Unread::Slow => StatusCode::REQUEST_TIMEOUT.into_response(),
                Unread::Broken => StatusCode::BAD_REQUEST.into_response(),
                Unread::OverBudget => busy(),
            })),
        }
    }

    fn pool(&self, class: RequestClass) -> &Arc<Semaphore> {
        match class {
            RequestClass::Public => &self.inner.public,
            RequestClass::Short => &self.inner.short,
            RequestClass::Stream => &self.inner.stream,
        }
    }

    pub(crate) fn work_permit(&self) -> Result<OwnedSemaphorePermit, WorkUnavailable> {
        self.inner
            .work
            .clone()
            .try_acquire_owned()
            .map_err(|_| WorkUnavailable)
    }

    fn ticket(
        &self,
        class: RequestClass,
        client: &ClientAddress,
        upload: bool,
    ) -> Result<Ticket, Refusal> {
        let multiplier = if client.is_soft() {
            SOFT_MODE_MULTIPLIER
        } else {
            1
        };
        let key = client.key();
        let counted = match class {
            RequestClass::Public => Some(CLIENT_PUBLIC_IN_FLIGHT * multiplier),
            RequestClass::Short => Some(CLIENT_SHORT_IN_FLIGHT * multiplier),
            RequestClass::Stream => Some(CLIENT_STREAM_IN_FLIGHT * multiplier),
        };
        if let Some(cap) = counted {
            let mut clients = self.inner.clients.lock().unwrap();
            let in_flight = clients.entry(key).or_default();
            let count = in_flight.count(class);
            if *count >= cap {
                return Err(Refusal::ClientCap);
            }
            *count += 1;
        }
        // Dropping the ticket gives the client's count back, permit or not.
        let mut ticket = Ticket {
            limits: self.inner.clone(),
            class,
            key: counted.map(|_| key),
            _permits: Vec::with_capacity(2),
        };
        if upload {
            let permit = self
                .inner
                .uploads
                .clone()
                .try_acquire_owned()
                .map_err(|_| Refusal::Full)?;
            ticket._permits.push(permit);
        }
        let permit = self
            .pool(class)
            .clone()
            .try_acquire_owned()
            .map_err(|_| Refusal::Full)?;
        ticket._permits.push(permit);
        Ok(ticket)
    }
}

impl RequestClass {
    fn index(self) -> usize {
        match self {
            RequestClass::Public => 0,
            RequestClass::Short => 1,
            RequestClass::Stream => 2,
        }
    }
}

impl InFlight {
    fn count(&mut self, class: RequestClass) -> &mut usize {
        match class {
            RequestClass::Public => &mut self.public,
            RequestClass::Short => &mut self.short,
            RequestClass::Stream => &mut self.stream,
        }
    }

    fn is_empty(&self) -> bool {
        self.public == 0 && self.short == 0 && self.stream == 0 && self.body == 0
    }
}

/// Why a body couldn't be read before admission.
enum Unread {
    TooLarge,
    /// Paused for too long, or not all there by the deadline.
    Slow,
    /// The connection failed mid-body.
    Broken,
    /// The listener's or the client's share of the budget is spent.
    OverBudget,
}

/// The body bytes a request has charged to its listener's budget and its
/// client's share of it, given back when the body is read or abandoned.
struct BodyCharge {
    limits: Arc<Inner>,
    key: AddressKey,
    client_budget: usize,
    bytes: usize,
    permit: Option<OwnedSemaphorePermit>,
}

impl BodyCharge {
    /// Raises the charge to `bytes` in all.
    fn cover(&mut self, bytes: usize) -> Result<(), Unread> {
        let Some(more) = bytes.checked_sub(self.bytes).filter(|more| *more > 0) else {
            return Ok(());
        };
        let permits = u32::try_from(more).map_err(|_| Unread::OverBudget)?;
        let mut clients = self.limits.clients.lock().unwrap();
        let in_flight = clients.entry(self.key).or_default();
        if in_flight.body + more > self.client_budget {
            return Err(Unread::OverBudget);
        }
        let extra = self
            .limits
            .body_budget
            .clone()
            .try_acquire_many_owned(permits)
            .map_err(|_| Unread::OverBudget)?;
        in_flight.body += more;
        drop(clients);
        match &mut self.permit {
            Some(permit) => permit.merge(extra),
            None => self.permit = Some(extra),
        }
        self.bytes = bytes;
        Ok(())
    }
}

impl Drop for BodyCharge {
    fn drop(&mut self) {
        let mut clients = self.limits.clients.lock().unwrap();
        if let Some(in_flight) = clients.get_mut(&self.key) {
            in_flight.body = in_flight.body.saturating_sub(self.bytes);
            if in_flight.is_empty() {
                clients.remove(&self.key);
            }
        }
    }
}

async fn read_body(
    body: Body,
    limit: usize,
    rules: StreamRules,
    charge: &mut BodyCharge,
) -> Result<Bytes, Unread> {
    let deadline = tokio::time::Instant::now() + rules.body_deadline;
    let mut stream = body.into_data_stream();
    let mut buffer = BytesMut::new();
    loop {
        let due = deadline.min(tokio::time::Instant::now() + rules.body_stall);
        let chunk = match tokio::time::timeout_at(due, stream.next()).await {
            Err(_) => return Err(Unread::Slow),
            Ok(None) => return Ok(buffer.freeze()),
            Ok(Some(Err(_))) => return Err(Unread::Broken),
            Ok(Some(Ok(chunk))) => chunk,
        };
        let total = buffer.len() + chunk.len();
        if total > limit {
            return Err(Unread::TooLarge);
        }
        charge.cover(total.saturating_sub(FREE_BODY_BYTES))?;
        buffer.extend_from_slice(&chunk);
    }
}

/// The rest of an unread body would be taken for the next request, so the
/// connection closes after this answer.
fn closing(mut response: Response) -> Response {
    response.headers_mut().insert(
        header::CONNECTION,
        header::HeaderValue::from_static("close"),
    );
    response
}

/// Why a request wasn't admitted.
#[derive(Debug, Eq, PartialEq)]
enum Refusal {
    /// Its client already has as many in flight as it may: the server may
    /// be idle, so health doesn't count it.
    ClientCap,
    /// Every slot it could take is in use.
    Full,
}

/// A request's admission: a slot in its class (and an upload's share of the
/// stream slots) and its client's count.
struct Ticket {
    limits: Arc<Inner>,
    class: RequestClass,
    key: Option<AddressKey>,
    _permits: Vec<OwnedSemaphorePermit>,
}

impl Drop for Ticket {
    fn drop(&mut self) {
        let Some(key) = self.key else { return };
        let mut clients = self.limits.clients.lock().unwrap();
        if let Some(in_flight) = clients.get_mut(&key) {
            let count = in_flight.count(self.class);
            *count = count.saturating_sub(1);
            if in_flight.is_empty() {
                clients.remove(&key);
            }
        }
    }
}

pub(crate) fn busy() -> Response {
    (
        StatusCode::SERVICE_UNAVAILABLE,
        [(header::RETRY_AFTER, "1")],
        "Catalog busy",
    )
        .into_response()
}

pub(crate) async fn run_work<T: Send + 'static>(
    limits: &Limits,
    operation: impl FnOnce() -> T + Send + 'static,
) -> Result<T, WorkUnavailable> {
    let permit = limits.work_permit()?;
    tokio::task::spawn_blocking(move || {
        let _permit = permit;
        operation()
    })
    .await
    .map_err(|_| WorkUnavailable)
}

/// Uploads may take half the stream slots (at least one).
fn upload_slots(stream: usize) -> usize {
    stream.div_ceil(2)
}

/// Whether a request's handler reads its body as it arrives (uploads) rather
/// than having it read before admission.
fn streams_body(class: RequestClass, method: &Method) -> bool {
    class == RequestClass::Stream && !matches!(*method, Method::GET | Method::HEAD)
}

/// A request's body is read before it takes a slot, within
/// [`StreamRules::body_stall`] and [`StreamRules::body_deadline`], so a slot
/// is never held waiting for a client; only uploads, whose handlers stream
/// their bodies, are admitted first, and must then keep up the same rate as
/// answers. Uploads may take only half the stream slots, so an editor
/// trickling chunks at the minimum rate can't keep readers from their books. A request holds its slot until its response body ends or is
/// dropped. Every response body must keep moving: one slower than
/// [`StreamRules`] allow (a client that stops reading a large answer, say)
/// ends, gives its slot back and closes its connection. Small answers fit in
/// the socket's buffer, so they finish whatever the client does. Handler
/// deadlines are each listener's own (see [`bound_feeds`]).
async fn admit(State(limits): State<Limits>, request: Request, next: Next) -> Response {
    let class = (limits.inner.classify)(request.method(), request.uri().path());
    let client = ClientAddress::of(request.extensions());
    let rules = limits.inner.rules;
    let upload = streams_body(class, request.method());
    let request = if upload {
        request.map(|body| Body::new(Paced::new(body, rules)))
    } else {
        match limits.buffer(request, &client).await {
            Ok(request) => request,
            Err(refused) => return refused,
        }
    };
    let ticket = match limits.ticket(class, &client, upload) {
        Ok(ticket) => ticket,
        Err(refusal) => {
            if refusal == Refusal::Full {
                limits.inner.pressure.note(class);
            }
            return busy();
        }
    };
    let control = request.extensions().get::<ConnectionControl>().cloned();
    let (parts, body) = next.run(request).await.into_parts();
    Response::from_parts(parts, Body::new(Metered::new(body, ticket, rules, control)))
}

struct MeterShared {
    sent: AtomicU64,
    expired: AtomicBool,
    ticket: Mutex<Option<Ticket>>,
}

/// A response body that must average `min_bytes` per window. A
/// watchdog checks, since a client that stops reading stops the body being
/// polled at all; when it trips, the slot is released at once and the
/// connection closed.
struct Metered {
    body: Body,
    shared: Arc<MeterShared>,
    /// Stopped when the answer ends, so quick answers leave no timer behind.
    watchdog: tokio::task::JoinHandle<()>,
}

impl Drop for Metered {
    fn drop(&mut self) {
        self.watchdog.abort();
    }
}

impl Metered {
    fn new(
        body: Body,
        ticket: Ticket,
        rules: StreamRules,
        control: Option<ConnectionControl>,
    ) -> Self {
        let shared = Arc::new(MeterShared {
            sent: AtomicU64::new(0),
            expired: AtomicBool::new(false),
            ticket: Mutex::new(Some(ticket)),
        });
        let watchdog = tokio::spawn(watch_rate(Arc::downgrade(&shared), rules, control));
        Self {
            body,
            shared,
            watchdog,
        }
    }
}

/// Transfers are checked this many times a window, over the latest window.
const STEPS: usize = 4;

/// Checks four times a window, over the latest window.
async fn watch_rate(
    shared: Weak<MeterShared>,
    rules: StreamRules,
    control: Option<ConnectionControl>,
) {
    let step = rules.window / STEPS as u32;
    let mut recent = VecDeque::with_capacity(STEPS);
    loop {
        tokio::time::sleep(step).await;
        let Some(shared) = shared.upgrade() else {
            return;
        };
        recent.push_back(shared.sent.swap(0, Ordering::AcqRel));
        if recent.len() > STEPS {
            recent.pop_front();
        }
        if recent.len() == STEPS && recent.iter().sum::<u64>() < rules.min_bytes {
            shared.expired.store(true, Ordering::Release);
            drop(shared.ticket.lock().unwrap().take());
            if let Some(control) = control {
                control.close();
            }
            return;
        }
    }
}

impl HttpBody for Metered {
    type Data = Bytes;
    type Error = axum::Error;

    fn poll_frame(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
    ) -> Poll<Option<Result<Frame<Bytes>, axum::Error>>> {
        if self.shared.expired.load(Ordering::Acquire) {
            return Poll::Ready(Some(Err(axum::Error::new(std::io::Error::new(
                std::io::ErrorKind::TimedOut,
                "transfer too slow",
            )))));
        }
        let polled = Pin::new(&mut self.body).poll_frame(cx);
        match &polled {
            Poll::Ready(Some(Ok(frame))) => {
                if let Some(data) = frame.data_ref() {
                    self.shared
                        .sent
                        .fetch_add(data.len() as u64, Ordering::AcqRel);
                }
            }
            Poll::Ready(None) => {
                drop(self.shared.ticket.lock().unwrap().take());
                self.watchdog.abort();
            }
            _ => {}
        }
        polled
    }

    fn is_end_stream(&self) -> bool {
        self.body.is_end_stream()
    }

    fn size_hint(&self) -> SizeHint {
        self.body.size_hint()
    }
}

/// An upload's request body, which must keep up [`StreamRules`]' rate (the
/// same as answers') and never pause for `upload_stall`. A client that
/// trickles a byte now and then is cut off within a window and a step.
/// The handler is waiting on the body, so it is polled when the timers fire.
struct Paced {
    body: Body,
    rules: StreamRules,
    stall: Pin<Box<tokio::time::Sleep>>,
    step: Pin<Box<tokio::time::Sleep>>,
    /// Bytes in the current step, then in each of the latest steps.
    current: u64,
    recent: VecDeque<u64>,
}

impl Paced {
    fn new(body: Body, rules: StreamRules) -> Self {
        let now = tokio::time::Instant::now();
        Self {
            body,
            rules,
            stall: Box::pin(tokio::time::sleep_until(now + rules.upload_stall)),
            step: Box::pin(tokio::time::sleep_until(now + rules.window / STEPS as u32)),
            current: 0,
            recent: VecDeque::with_capacity(STEPS),
        }
    }

    /// Closes the steps that have ended; false once the latest window fell
    /// short.
    fn keeping_up(&mut self, now: tokio::time::Instant) -> bool {
        let step = self.rules.window / STEPS as u32;
        while now >= self.step.deadline() {
            let next = self.step.deadline() + step;
            self.step.as_mut().reset(next);
            self.recent.push_back(std::mem::take(&mut self.current));
            if self.recent.len() > STEPS {
                self.recent.pop_front();
            }
            if self.recent.len() == STEPS && self.recent.iter().sum::<u64>() < self.rules.min_bytes
            {
                return false;
            }
        }
        true
    }
}

fn too_slow(reason: &'static str) -> Poll<Option<Result<Frame<Bytes>, axum::Error>>> {
    Poll::Ready(Some(Err(axum::Error::new(std::io::Error::new(
        std::io::ErrorKind::TimedOut,
        reason,
    )))))
}

impl HttpBody for Paced {
    type Data = Bytes;
    type Error = axum::Error;

    fn poll_frame(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
    ) -> Poll<Option<Result<Frame<Bytes>, axum::Error>>> {
        let this = &mut *self;
        let polled = Pin::new(&mut this.body).poll_frame(cx);
        let now = tokio::time::Instant::now();
        match &polled {
            Poll::Ready(Some(Ok(frame))) => {
                if let Some(data) = frame.data_ref() {
                    this.current += data.len() as u64;
                    if !data.is_empty() {
                        this.stall.as_mut().reset(now + this.rules.upload_stall);
                    }
                }
            }
            Poll::Ready(_) => return polled,
            Poll::Pending => {}
        }
        if !this.keeping_up(now) {
            return too_slow("upload too slow");
        }
        if polled.is_pending() {
            if this.stall.as_mut().poll(cx).is_ready() {
                return too_slow("upload stalled");
            }
            // Registers the waker for the next step.
            let _ = this.step.as_mut().poll(cx);
        }
        polled
    }

    fn is_end_stream(&self) -> bool {
        self.body.is_end_stream()
    }

    fn size_hint(&self) -> SizeHint {
        self.body.size_hint()
    }
}

/// OPDS request bounds: feeds must answer within the deadline. Downloads are
/// exempt so slow readers can finish. Admission has already read the (small)
/// body.
pub(crate) async fn bound_feeds(
    State(limits): State<Limits>,
    request: Request,
    next: Next,
) -> Response {
    let feed = !request.uri().path().starts_with("/opds/books/");
    let deadline = limits.inner.deadline;
    if !feed {
        return next.run(request).await;
    }
    match tokio::time::timeout(deadline, next.run(request)).await {
        Ok(response) => response,
        Err(_) => busy(),
    }
}

#[cfg(test)]
mod tests {
    use std::net::SocketAddr;

    use super::*;
    use axum::{body::to_bytes, extract::connect_info::MockConnectInfo, routing::get};
    use tower::ServiceExt;

    const TINY: Capacities = Capacities {
        public: 1,
        short: 1,
        stream: 1,
    };

    impl Limits {
        fn with_deadline(capacities: Capacities, deadline: Duration) -> Self {
            let limits = Self::new(capacities, opds_class);
            let mut inner = Arc::try_unwrap(limits.inner).ok().unwrap();
            inner.deadline = deadline;
            Self {
                inner: Arc::new(inner),
            }
        }
    }

    fn opds(router: Router, limits: Limits) -> Router {
        limits.admit(router.layer(axum::middleware::from_fn_with_state(
            limits.clone(),
            bound_feeds,
        )))
    }

    fn app(limits: Limits) -> Router {
        opds(
            Router::new().route("/opds", get(|| async { "feed" })),
            limits,
        )
    }

    fn get_request(path: &str) -> Request {
        Request::builder().uri(path).body(Body::empty()).unwrap()
    }

    #[tokio::test]
    async fn response_body_holds_admission_until_dropped() {
        let limits = Limits::with_deadline(TINY, Duration::from_secs(1));
        let first = app(limits.clone())
            .oneshot(get_request("/opds"))
            .await
            .unwrap();
        let response = app(limits.clone())
            .oneshot(get_request("/opds"))
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(response.headers()[header::RETRY_AFTER], "1");
        drop(first);
        assert_eq!(limits.available(RequestClass::Short), 1);
        assert!(limits.inner.clients.lock().unwrap().is_empty());
    }

    #[tokio::test]
    async fn one_client_cant_take_every_short_or_public_slot() {
        let short = Capacities {
            public: 0,
            short: 100,
            stream: 0,
        };
        let public = Capacities {
            public: 100,
            short: 0,
            stream: 0,
        };
        let cases: [(Capacities, usize, Classifier); 2] = [
            (short, CLIENT_SHORT_IN_FLIGHT, |_, _| RequestClass::Short),
            (public, CLIENT_PUBLIC_IN_FLIGHT, |_, _| RequestClass::Public),
        ];
        for (capacities, cap, classify) in cases {
            let limits = Limits::new(capacities, classify);
            let app = limits.admit(Router::new().route("/opds", get(|| async { "feed" })));
            let from = |address: &str| {
                let peer: SocketAddr = format!("{address}:1").parse().unwrap();
                app.clone().layer(MockConnectInfo(peer))
            };
            let mut held = Vec::new();
            for _ in 0..cap {
                let response = from("203.0.113.9")
                    .oneshot(get_request("/opds"))
                    .await
                    .unwrap();
                assert_eq!(response.status(), StatusCode::OK);
                held.push(response);
            }
            let refused = from("203.0.113.9")
                .oneshot(get_request("/opds"))
                .await
                .unwrap();
            assert_eq!(refused.status(), StatusCode::SERVICE_UNAVAILABLE);
            let other = from("203.0.113.10")
                .oneshot(get_request("/opds"))
                .await
                .unwrap();
            assert_eq!(other.status(), StatusCode::OK, "another client gets in");
        }
    }

    #[tokio::test]
    async fn only_a_full_pool_counts_as_pressure() {
        let limits = Limits::new(
            Capacities {
                public: 0,
                short: 100,
                stream: 0,
            },
            |_, _| RequestClass::Short,
        );
        let app = limits
            .admit(Router::new().route("/opds", get(|| async { "feed" })))
            .layer(MockConnectInfo(SocketAddr::from(([203, 0, 113, 9], 1))));
        let mut held = Vec::new();
        for _ in 0..=CLIENT_SHORT_IN_FLIGHT {
            held.push(app.clone().oneshot(get_request("/opds")).await.unwrap());
        }
        assert_eq!(
            held.last().unwrap().status(),
            StatusCode::SERVICE_UNAVAILABLE
        );
        assert!(
            limits.pressure().refused_within(PRESSURE_MEMORY).is_empty(),
            "one client at its own cap isn't the server being busy"
        );

        let full = Limits::new(TINY, opds_class);
        let first = app_with(&full).oneshot(get_request("/opds")).await.unwrap();
        let refused = app_with(&full).oneshot(get_request("/opds")).await.unwrap();
        assert_eq!(refused.status(), StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(
            full.pressure().refused_within(PRESSURE_MEMORY),
            vec![RequestClass::Short]
        );
        drop(first);
    }

    fn app_with(limits: &Limits) -> Router {
        limits
            .admit(Router::new().route("/opds", get(|| async { "feed" })))
            .layer(MockConnectInfo(SocketAddr::from(([203, 0, 113, 9], 1))))
    }

    #[tokio::test]
    async fn soft_mode_clients_may_have_more_in_flight() {
        let limits = Limits::new(
            Capacities {
                public: 0,
                short: 1000,
                stream: 0,
            },
            opds_class,
        );
        let resolver = crate::client::ClientResolver::loopback_only();
        let router = axum::Router::new()
            .route("/opds", get(|| async { "feed" }))
            .layer(axum::middleware::from_fn_with_state(limits.clone(), admit))
            .layer(axum::middleware::from_fn_with_state(
                resolver,
                crate::client::resolve_client,
            ))
            .layer(MockConnectInfo(SocketAddr::from(([192, 168, 1, 30], 1))));
        let mut held = Vec::new();
        for _ in 0..CLIENT_SHORT_IN_FLIGHT * SOFT_MODE_MULTIPLIER {
            let response = router
                .clone()
                .oneshot(
                    Request::builder()
                        .uri("/opds")
                        .header("x-forwarded-for", "198.51.100.1")
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::OK);
            held.push(response);
        }
        let refused = router.oneshot(get_request("/opds")).await.unwrap();
        assert_eq!(refused.status(), StatusCode::SERVICE_UNAVAILABLE);
    }

    #[tokio::test]
    async fn classes_have_their_own_pools() {
        let limits = Limits::new(TINY, opds_class);
        let router = limits.admit(
            Router::new()
                .route("/opds", get(|| async { "feed" }))
                .route(
                    "/opds/books/1/files/EPUB/book.epub",
                    get(|| async { "book" }),
                ),
        );
        let feed = router.clone().oneshot(get_request("/opds")).await.unwrap();
        let download = router
            .clone()
            .oneshot(get_request("/opds/books/1/files/EPUB/book.epub"))
            .await
            .unwrap();
        assert_eq!(feed.status(), StatusCode::OK);
        assert_eq!(
            download.status(),
            StatusCode::OK,
            "feeds don't block downloads"
        );
        assert_eq!(limits.available(RequestClass::Short), 0);
        assert_eq!(limits.available(RequestClass::Stream), 0);
    }

    #[tokio::test]
    async fn a_stalled_upload_ends() {
        let limits = Limits::with_rules(
            TINY,
            |_, _| RequestClass::Stream,
            StreamRules {
                upload_stall: Duration::from_millis(50),
                ..StreamRules::default()
            },
        );
        let router = limits.admit(Router::new().route(
            "/upload",
            axum::routing::put(|body: Body| async move {
                match to_bytes(body, 1024).await {
                    Ok(bytes) => (StatusCode::OK, bytes.len().to_string()),
                    Err(_) => (StatusCode::REQUEST_TIMEOUT, "stalled".to_string()),
                }
            }),
        ));
        let (sender, receiver) = tokio::sync::mpsc::channel::<Result<Bytes, std::io::Error>>(1);
        sender.send(Ok(Bytes::from_static(b"some"))).await.unwrap();
        let body = Body::from_stream(futures_util::stream::unfold(
            receiver,
            |mut receiver| async move { receiver.recv().await.map(|item| (item, receiver)) },
        ));
        let response = router
            .oneshot(
                Request::builder()
                    .method("PUT")
                    .uri("/upload")
                    .body(body)
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::REQUEST_TIMEOUT);
        drop(sender);
    }

    /// A body fed from a task, as a client on a socket would send it.
    fn fed(sends: Vec<(Duration, usize)>) -> Body {
        let (sender, receiver) = tokio::sync::mpsc::channel::<Result<Bytes, std::io::Error>>(1);
        tokio::spawn(async move {
            for (pause, bytes) in sends {
                tokio::time::sleep(pause).await;
                if sender
                    .send(Ok(Bytes::from(vec![b'x'; bytes])))
                    .await
                    .is_err()
                {
                    return;
                }
            }
        });
        Body::from_stream(futures_util::stream::unfold(
            receiver,
            |mut receiver| async move { receiver.recv().await.map(|item| (item, receiver)) },
        ))
    }

    fn uploads(limits: &Limits) -> Router {
        limits.admit(Router::new().route(
            "/upload",
            axum::routing::patch(|body: Body| async move {
                match to_bytes(body, 64 * 1024 * 1024).await {
                    Ok(bytes) => (StatusCode::OK, bytes.len().to_string()),
                    Err(_) => (StatusCode::REQUEST_TIMEOUT, "cut off".to_string()),
                }
            }),
        ))
    }

    fn patch(body: Body) -> Request {
        Request::builder()
            .method("PATCH")
            .uri("/upload")
            .body(body)
            .unwrap()
    }

    #[tokio::test(start_paused = true)]
    async fn an_upload_sending_a_byte_every_25_seconds_ends_within_75() {
        let limits = Limits::new(TINY, |_, _| RequestClass::Stream);
        let started = tokio::time::Instant::now();
        // An hour of trickle, if nothing stops it.
        let body = fed(vec![(Duration::from_secs(25), 1); 144]);
        let response = uploads(&limits).oneshot(patch(body)).await.unwrap();
        let elapsed = started.elapsed();
        assert_eq!(response.status(), StatusCode::REQUEST_TIMEOUT);
        assert!(
            elapsed <= Duration::from_secs(75),
            "cut off after {elapsed:?}"
        );
        drop(response);
        assert_eq!(limits.available(RequestClass::Stream), 1);
    }

    #[tokio::test(start_paused = true)]
    async fn a_slow_steady_upload_finishes() {
        let limits = Limits::new(TINY, |_, _| RequestClass::Stream);
        // An e-reader on a poor link: 1.5 KB/s for five minutes, in bursts
        // with pauses of up to 20 s between them.
        let mut sends = Vec::new();
        for second in 0..300u64 {
            let pause = if second % 60 == 59 { 20 } else { 1 };
            sends.push((Duration::from_secs(pause), 1500));
        }
        let response = uploads(&limits).oneshot(patch(fed(sends))).await.unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(
            to_bytes(response.into_body(), 100).await.unwrap(),
            (300 * 1500).to_string()
        );
    }

    #[tokio::test]
    async fn uploads_leave_half_the_stream_slots_to_downloads() {
        let limits = Limits::new(
            Capacities {
                public: 0,
                short: 0,
                stream: 4,
            },
            |_, _| RequestClass::Stream,
        );
        let router = uploads(&limits).route("/book", get(|| async { "book" }));
        let from = |client: usize| {
            let peer: SocketAddr = format!("203.0.113.{client}:1").parse().unwrap();
            router.clone().layer(MockConnectInfo(peer))
        };
        let mut feeds = Vec::new();
        let mut uploading = Vec::new();
        for client in 1..=3 {
            let (feed, receiver) = tokio::sync::mpsc::channel::<Result<Bytes, std::io::Error>>(1);
            let body = Body::from_stream(futures_util::stream::unfold(
                receiver,
                |mut receiver| async move { receiver.recv().await.map(|item| (item, receiver)) },
            ));
            uploading.push(tokio::spawn(from(client).oneshot(patch(body))));
            feeds.push(feed);
        }
        let refused = uploading.pop().unwrap().await.unwrap().unwrap();
        assert_eq!(
            refused.status(),
            StatusCode::SERVICE_UNAVAILABLE,
            "a third upload waits"
        );
        let mut reading = Vec::new();
        for client in 4..=5 {
            let download = from(client).oneshot(get_request("/book")).await.unwrap();
            assert_eq!(
                download.status(),
                StatusCode::OK,
                "downloads keep their half"
            );
            reading.push(download);
        }
        drop((feeds, reading));
        for upload in uploading {
            let _ = upload.await;
        }
        assert!(limits.settled());
    }

    #[tokio::test]
    async fn bodies_past_the_free_allowance_share_a_budget_per_client() {
        let limits = Limits::new(
            Capacities {
                public: 0,
                short: 64,
                stream: 0,
            },
            |_, _| RequestClass::Short,
        )
        .with_body_limit(1024 * 1024);
        let app = limits.admit(Router::new().route(
            "/api/echo",
            axum::routing::post(|body: Bytes| async move { body.len().to_string() }),
        ));
        let from = |address: &str| {
            let peer: SocketAddr = format!("{address}:1").parse().unwrap();
            app.clone().layer(MockConnectInfo(peer))
        };
        // Bodies that send most of a mebibyte, then stop.
        let stalled = || {
            let (feed, receiver) = tokio::sync::mpsc::channel::<Result<Bytes, std::io::Error>>(1);
            let body = Body::from_stream(futures_util::stream::unfold(
                receiver,
                |mut receiver| async move { receiver.recv().await.map(|item| (item, receiver)) },
            ));
            (feed, body)
        };
        let mut waiting = Vec::new();
        for _ in 0..3 {
            let (feed, body) = stalled();
            feed.send(Ok(Bytes::from(vec![b'x'; 900 * 1024])))
                .await
                .unwrap();
            let request = Request::builder()
                .method("POST")
                .uri("/api/echo")
                .body(body)
                .unwrap();
            let task = tokio::spawn(from("203.0.113.9").oneshot(request));
            waiting.push((feed, task));
        }
        tokio::time::timeout(Duration::from_secs(2), async {
            while limits.buffered_body_bytes() < 2 * (900 - 16) * 1024 {
                tokio::task::yield_now().await;
            }
        })
        .await
        .unwrap();
        let third = waiting.pop().unwrap();
        let refused = third.1.await.unwrap().unwrap();
        assert_eq!(
            refused.status(),
            StatusCode::SERVICE_UNAVAILABLE,
            "past the client's share"
        );
        let other = from("203.0.113.10")
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/echo")
                    .body(Body::from(vec![b'x'; 512 * 1024]))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(other.status(), StatusCode::OK, "another client still sends");
        assert_eq!(limits.available(RequestClass::Short), 64 - 1);
        drop(other);
        for (feed, task) in waiting {
            drop(feed);
            let _ = task.await;
        }
        assert_eq!(limits.buffered_body_bytes(), 0, "the budget is given back");
        assert!(limits.inner.clients.lock().unwrap().is_empty());
    }

    #[tokio::test]
    async fn body_limit_covers_declared_and_chunked_bodies() {
        for declared in [false, true] {
            let mut request = Request::builder().uri("/opds");
            if declared {
                request = request.header(header::CONTENT_LENGTH, DEFAULT_BODY_BYTES + 1);
            }
            let chunks = futures_util::stream::iter([
                Ok::<_, std::io::Error>(vec![b'x'; DEFAULT_BODY_BYTES]),
                Ok(vec![b'x']),
            ]);
            let response = app(Limits::opds())
                .oneshot(request.body(Body::from_stream(chunks)).unwrap())
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::PAYLOAD_TOO_LARGE);
        }
    }

    #[tokio::test]
    async fn admission_reads_bodies_up_to_its_listeners_limit() {
        let echo = || {
            Router::new().route(
                "/api/echo",
                axum::routing::post(
                    |body: axum::body::Bytes| async move { body.len().to_string() },
                ),
            )
        };
        let post = || {
            Request::builder()
                .method("POST")
                .uri("/api/echo")
                .body(Body::from(vec![b'x'; DEFAULT_BODY_BYTES * 4]))
                .unwrap()
        };
        let refused = Limits::opds().admit(echo()).oneshot(post()).await.unwrap();
        assert_eq!(refused.status(), StatusCode::PAYLOAD_TOO_LARGE);
        let limits = Limits::opds().with_body_limit(DEFAULT_BODY_BYTES * 4);
        let response = limits.admit(echo()).oneshot(post()).await.unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(
            to_bytes(response.into_body(), 100).await.unwrap(),
            (DEFAULT_BODY_BYTES * 4).to_string()
        );
        assert_eq!(limits.buffered_body_bytes(), 0, "the budget is given back");
        assert!(limits.inner.clients.lock().unwrap().is_empty());
    }

    #[tokio::test]
    async fn timed_out_blocking_job_retains_its_work_slot() {
        let limits = Limits::with_deadline(
            Capacities {
                public: 0,
                short: 1,
                stream: 0,
            },
            Duration::from_millis(5),
        );
        let (started_tx, started_rx) = tokio::sync::oneshot::channel();
        let (release_tx, release_rx) = std::sync::mpsc::channel();
        let copy = limits.clone();
        let task = tokio::spawn(async move {
            run_work(&copy, move || {
                started_tx.send(()).unwrap();
                release_rx.recv().unwrap();
            })
            .await
        });
        started_rx.await.unwrap();
        task.abort();
        let _ = task.await;
        assert!(run_work(&limits, || ()).await.is_err());
        release_tx.send(()).unwrap();
        tokio::time::timeout(Duration::from_secs(1), async {
            while limits.inner.work.available_permits() == 0 {
                tokio::task::yield_now().await;
            }
        })
        .await
        .unwrap();
        assert!(run_work(&limits, || ()).await.is_ok());
    }

    #[tokio::test]
    async fn feed_deadline_does_not_cut_off_slow_successful_downloads() {
        let limits = Limits::with_deadline(
            Capacities {
                public: 0,
                short: 2,
                stream: 2,
            },
            Duration::from_millis(5),
        );
        let router = Router::new()
            .route(
                "/opds",
                get(|| async {
                    tokio::time::sleep(Duration::from_millis(50)).await;
                    "feed"
                }),
            )
            .route(
                "/opds/books/1/cover",
                get(|| async {
                    tokio::time::sleep(Duration::from_millis(50)).await;
                    "cover-bytes"
                }),
            );
        let router = opds(router, limits);
        let feed = router.clone().oneshot(get_request("/opds")).await.unwrap();
        assert_eq!(feed.status(), StatusCode::SERVICE_UNAVAILABLE);
        let asset = router
            .oneshot(get_request("/opds/books/1/cover"))
            .await
            .unwrap();
        assert_eq!(asset.status(), StatusCode::OK);
        assert_eq!(
            to_bytes(asset.into_body(), 100).await.unwrap(),
            "cover-bytes"
        );
    }
}
