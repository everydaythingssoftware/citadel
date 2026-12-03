//! The shared listener against real sockets on an ephemeral port, with its
//! timeouts and caps shortened through `ListenerConfig`. Tests stand many
//! peers up on 127.0.0.1 by binding each client socket first and telling the
//! listener which address that source port stands for.
use std::{
    collections::HashMap,
    net::{IpAddr, Ipv4Addr, SocketAddr},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use axum::{
    body::{Body, Bytes},
    routing::get,
    Router,
};
use citadel_opds::{
    client::{resolve_client, ClientResolver, ForwardedHeader, IpRange, ProxyTrust},
    limits::{Capacities, Limits, RequestClass, StreamRules},
    listener::{serve_with, ListenerConfig, PeerAlias},
};
use futures_util::StreamExt;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpSocket, TcpStream},
    sync::oneshot,
};

#[derive(Clone, Default)]
struct Aliases(Arc<Mutex<HashMap<u16, IpAddr>>>);

impl Aliases {
    fn alias(&self) -> PeerAlias {
        let map = self.0.clone();
        Arc::new(
            move |peer: SocketAddr| match map.lock().unwrap().get(&peer.port()) {
                Some(address) => SocketAddr::new(*address, peer.port()),
                None => peer,
            },
        )
    }
}

struct Server {
    address: SocketAddr,
    aliases: Aliases,
    stop: Option<oneshot::Sender<()>>,
    task: tokio::task::JoinHandle<std::io::Result<()>>,
}

impl Server {
    async fn start(router: Router, clients: ClientResolver, config: ListenerConfig) -> Self {
        let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
            .await
            .unwrap();
        let address = listener.local_addr().unwrap();
        let aliases = Aliases::default();
        let config = ListenerConfig {
            peer_alias: Some(aliases.alias()),
            ..config
        };
        let (stop, stopped) = oneshot::channel();
        let task = tokio::spawn(serve_with(listener, router, clients, config, async move {
            let _ = stopped.await;
        }));
        Self {
            address,
            aliases,
            stop: Some(stop),
            task,
        }
    }

    /// A connection the listener sees as coming from `from`, or from
    /// 127.0.0.1 itself.
    async fn connect(&self, from: Option<&str>) -> TcpStream {
        self.connect_with(from, None).await
    }

    async fn connect_with(&self, from: Option<&str>, receive_buffer: Option<u32>) -> TcpStream {
        let socket = TcpSocket::new_v4().unwrap();
        if let Some(size) = receive_buffer {
            socket.set_recv_buffer_size(size).unwrap();
        }
        socket.bind((Ipv4Addr::LOCALHOST, 0).into()).unwrap();
        if let Some(from) = from {
            let port = socket.local_addr().unwrap().port();
            self.aliases
                .0
                .lock()
                .unwrap()
                .insert(port, from.parse().unwrap());
        }
        socket.connect(self.address).await.unwrap()
    }

    async fn stop(mut self) {
        let _ = self.stop.take().unwrap().send(());
        tokio::time::timeout(Duration::from_secs(5), &mut self.task)
            .await
            .expect("graceful shutdown finishes")
            .unwrap()
            .unwrap();
    }
}

fn shortened() -> ListenerConfig {
    ListenerConfig {
        header_read_timeout: Duration::from_millis(300),
        idle_timeout: Duration::from_millis(1200),
        ..ListenerConfig::default()
    }
}

fn trusting(ranges: &[&str]) -> ClientResolver {
    ClientResolver::new(
        ProxyTrust::new(Some(
            ranges.iter().map(|r| IpRange::parse(r).unwrap()).collect(),
        )),
        ForwardedHeader::XForwardedFor,
    )
}

fn app() -> Router {
    Router::new().route("/", get(|| async { "hello" })).route(
        "/slow",
        get(|| async {
            tokio::time::sleep(Duration::from_secs(30)).await;
            "late"
        }),
    )
}

const REQUEST: &[u8] = b"GET / HTTP/1.1\r\nHost: citadel\r\n\r\n";

/// Reads one small response (headers and a short body) off a keep-alive
/// connection.
async fn response(stream: &mut TcpStream) -> String {
    let mut buffer = vec![0; 4096];
    let mut text = String::new();
    let deadline = Instant::now() + Duration::from_secs(5);
    while !(text.contains("\r\n\r\n") && body_complete(&text)) {
        let read = tokio::time::timeout_at(deadline.into(), stream.read(&mut buffer))
            .await
            .expect("a response in time")
            .unwrap();
        assert!(read > 0, "closed before answering: {text:?}");
        text.push_str(&String::from_utf8_lossy(&buffer[..read]));
    }
    text
}

fn body_complete(text: &str) -> bool {
    let Some((head, body)) = text.split_once("\r\n\r\n") else {
        return false;
    };
    head.lines()
        .find_map(|line| {
            line.to_ascii_lowercase()
                .strip_prefix("content-length:")
                .map(|length| length.trim().parse::<usize>().unwrap())
        })
        .is_none_or(|length| body.len() >= length)
}

async fn ask(stream: &mut TcpStream, request: &[u8]) -> String {
    stream.write_all(request).await.unwrap();
    response(stream).await
}

/// Waits for the server to close `stream`, returning how long that took.
async fn closed_within(stream: &mut TcpStream, limit: Duration) -> Duration {
    let started = Instant::now();
    let mut buffer = [0; 1024];
    loop {
        match tokio::time::timeout(limit, stream.read(&mut buffer)).await {
            Err(_) => panic!("still open after {limit:?}"),
            Ok(Ok(0)) | Ok(Err(_)) => return started.elapsed(),
            Ok(Ok(_)) => {}
        }
    }
}

async fn refused(stream: &mut TcpStream) -> bool {
    let _ = stream.write_all(REQUEST).await;
    let mut buffer = [0; 64];
    match tokio::time::timeout(Duration::from_secs(2), stream.read(&mut buffer)).await {
        Ok(Ok(0)) | Ok(Err(_)) => true,
        Ok(Ok(_)) => false,
        Err(_) => panic!("neither answered nor closed"),
    }
}

#[tokio::test]
async fn a_request_head_that_stalls_is_closed_after_the_header_timeout() {
    let server = Server::start(app(), ClientResolver::loopback_only(), shortened()).await;
    let mut stream = server.connect(None).await;
    stream
        .write_all(b"GET / HTTP/1.1\r\nHost: citadel\r\n")
        .await
        .unwrap();
    let waited = closed_within(&mut stream, Duration::from_secs(3)).await;
    assert!(waited >= Duration::from_millis(200), "{waited:?}");

    let mut silent = server.connect(None).await;
    closed_within(&mut silent, Duration::from_secs(3)).await;
    server.stop().await;
}

#[tokio::test]
async fn an_idle_keep_alive_connection_outlives_the_header_timeout_then_closes() {
    let server = Server::start(app(), ClientResolver::loopback_only(), shortened()).await;
    let mut stream = server.connect(None).await;
    assert!(ask(&mut stream, REQUEST).await.ends_with("hello"));
    // Longer than the header timeout: idle connections aren't held to it.
    tokio::time::sleep(Duration::from_millis(600)).await;
    assert!(ask(&mut stream, REQUEST).await.ends_with("hello"));
    let waited = closed_within(&mut stream, Duration::from_secs(4)).await;
    assert!(waited >= Duration::from_millis(900), "{waited:?}");
    server.stop().await;
}

#[tokio::test]
async fn one_untrusted_peer_may_hold_32_connections_and_others_still_get_in() {
    let server = Server::start(
        app(),
        trusting(&["172.18.0.0/16"]),
        ListenerConfig {
            caps_from: 0,
            ..ListenerConfig::default()
        },
    )
    .await;
    let mut held = Vec::new();
    for _ in 0..32 {
        let mut stream = server.connect(Some("203.0.113.9")).await;
        assert!(ask(&mut stream, REQUEST).await.ends_with("hello"));
        held.push(stream);
    }
    let mut extra = server.connect(Some("203.0.113.9")).await;
    assert!(refused(&mut extra).await, "the 33rd is refused");
    let mut other = server.connect(Some("203.0.113.10")).await;
    assert!(ask(&mut other, REQUEST).await.ends_with("hello"));

    drop(held.pop());
    tokio::time::sleep(Duration::from_millis(100)).await;
    let mut again = server.connect(Some("203.0.113.9")).await;
    assert!(
        ask(&mut again, REQUEST).await.ends_with("hello"),
        "a closed connection gives its place back"
    );
    server.stop().await;
}

#[tokio::test]
async fn a_trusted_proxy_is_not_capped_per_peer() {
    let server = Server::start(
        app(),
        trusting(&["172.18.0.0/16"]),
        ListenerConfig::default(),
    )
    .await;
    let mut held = Vec::new();
    for _ in 0..100 {
        let mut stream = server.connect(Some("172.18.0.5")).await;
        assert!(ask(&mut stream, REQUEST).await.ends_with("hello"));
        held.push(stream);
    }
    server.stop().await;
}

fn small_cap() -> ListenerConfig {
    ListenerConfig {
        max_connections: 8,
        loopback_reserved: 2,
        ..ListenerConfig::default()
    }
}

#[tokio::test]
async fn at_the_cap_a_new_connection_evicts_the_oldest_idle_one() {
    let server = Server::start(app(), ClientResolver::loopback_only(), small_cap()).await;
    let mut idle = Vec::new();
    for peer in 1..=6 {
        let mut stream = server.connect(Some(&format!("203.0.113.{peer}"))).await;
        assert!(ask(&mut stream, REQUEST).await.ends_with("hello"));
        idle.push(stream);
    }
    let mut newcomer = server.connect(Some("203.0.113.7")).await;
    assert!(ask(&mut newcomer, REQUEST).await.ends_with("hello"));
    closed_within(&mut idle[0], Duration::from_secs(2)).await;
    assert!(
        ask(&mut idle[1], REQUEST).await.ends_with("hello"),
        "only the oldest is evicted"
    );
    server.stop().await;
}

#[tokio::test]
async fn reserved_loopback_slots_let_a_health_check_in_when_the_cap_is_full() {
    let server = Server::start(app(), ClientResolver::loopback_only(), small_cap()).await;
    let mut busy = Vec::new();
    for peer in 1..=6 {
        let mut stream = server.connect(Some(&format!("203.0.113.{peer}"))).await;
        stream
            .write_all(b"GET /slow HTTP/1.1\r\nHost: citadel\r\n\r\n")
            .await
            .unwrap();
        busy.push(stream);
    }
    tokio::time::sleep(Duration::from_millis(200)).await;
    let mut outsider = server.connect(Some("198.51.100.1")).await;
    assert!(
        refused(&mut outsider).await,
        "nothing idle to evict: refused"
    );
    let mut health = server.connect(None).await;
    assert!(ask(&mut health, REQUEST).await.ends_with("hello"));
    drop(busy);
    server.stop().await;
}

#[tokio::test]
async fn http2_prior_knowledge_is_refused() {
    let server = Server::start(app(), ClientResolver::loopback_only(), shortened()).await;
    let mut stream = server.connect(None).await;
    stream
        .write_all(b"PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n\x00\x00\x00\x04\x00\x00\x00\x00\x00")
        .await
        .unwrap();
    let mut answer = Vec::new();
    let _ = tokio::time::timeout(Duration::from_secs(3), stream.read_to_end(&mut answer)).await;
    // An HTTP/2 server would answer with a SETTINGS frame (type 4).
    assert!(
        answer.is_empty() || answer.starts_with(b"HTTP/1.1 "),
        "{:?}",
        String::from_utf8_lossy(&answer)
    );
    assert!(!answer.starts_with(b"HTTP/1.1 2"), "not served");
    server.stop().await;
}

#[tokio::test]
async fn oversized_headers_are_refused() {
    let server = Server::start(app(), ClientResolver::loopback_only(), shortened()).await;
    let mut stream = server.connect(None).await;
    let mut request = b"GET / HTTP/1.1\r\nHost: citadel\r\nX-Padding: ".to_vec();
    request.extend(std::iter::repeat_n(b'a', 40 * 1024));
    request.extend(b"\r\n\r\n");
    let _ = stream.write_all(&request).await;
    let mut answer = Vec::new();
    let _ = tokio::time::timeout(Duration::from_secs(3), stream.read_to_end(&mut answer)).await;
    assert!(
        answer.starts_with(b"HTTP/1.1 431"),
        "{:?}",
        String::from_utf8_lossy(&answer)
    );
    server.stop().await;
}

#[tokio::test]
async fn a_trickling_download_gives_its_stream_slot_back() {
    let limits = Limits::with_rules(
        Capacities {
            public: 0,
            short: 4,
            stream: 1,
        },
        |_, path| {
            if path == "/download" {
                RequestClass::Stream
            } else {
                RequestClass::Short
            }
        },
        StreamRules {
            window: Duration::from_millis(400),
            min_bytes: 256 * 1024,
            ..StreamRules::default()
        },
    );
    let clients = ClientResolver::loopback_only();
    let router = limits
        .admit(Router::new().route(
            "/download",
            get(|| async {
                let chunks = futures_util::stream::repeat_with(|| {
                    Ok::<_, std::io::Error>(Bytes::from(vec![b'x'; 64 * 1024]))
                })
                .take(1024);
                Body::from_stream(chunks)
            }),
        ))
        .layer(axum::middleware::from_fn_with_state(
            clients.clone(),
            resolve_client,
        ));
    let server = Server::start(router, clients, ListenerConfig::default()).await;
    let mut stream = server.connect_with(None, Some(4096)).await;
    stream
        .write_all(b"GET /download HTTP/1.1\r\nHost: citadel\r\n\r\n")
        .await
        .unwrap();
    let mut buffer = [0; 16];
    let read = stream.read(&mut buffer).await.unwrap();
    assert!(read > 0);
    assert_eq!(limits.available(RequestClass::Stream), 0, "downloading");
    let started = Instant::now();
    let mut closed = false;
    while started.elapsed() < Duration::from_secs(10) {
        if limits.available(RequestClass::Stream) == 1 {
            break;
        }
        match tokio::time::timeout(Duration::from_millis(100), stream.read(&mut buffer)).await {
            Ok(Ok(0)) | Ok(Err(_)) => {
                closed = true;
                break;
            }
            _ => tokio::time::sleep(Duration::from_millis(100)).await,
        }
    }
    assert_eq!(
        limits.available(RequestClass::Stream),
        1,
        "the slot came back after {:?}",
        started.elapsed()
    );
    if !closed {
        closed_within(&mut stream, Duration::from_secs(5)).await;
    }
    server.stop().await;
}

#[tokio::test]
async fn an_unread_large_answer_gives_its_short_slot_back() {
    let limits = Limits::with_rules(
        Capacities {
            public: 0,
            short: 1,
            stream: 0,
        },
        |_, _| RequestClass::Short,
        StreamRules {
            window: Duration::from_millis(400),
            min_bytes: 256 * 1024,
            ..StreamRules::default()
        },
    );
    let clients = ClientResolver::loopback_only();
    let router = limits
        .admit(Router::new().route(
            "/authors",
            get(|| async {
                let chunks = futures_util::stream::repeat_with(|| {
                    Ok::<_, std::io::Error>(Bytes::from(vec![b'x'; 64 * 1024]))
                })
                .take(1024);
                Body::from_stream(chunks)
            }),
        ))
        .layer(axum::middleware::from_fn_with_state(
            clients.clone(),
            resolve_client,
        ));
    let server = Server::start(router, clients, ListenerConfig::default()).await;
    let mut stream = server.connect_with(None, Some(4096)).await;
    stream
        .write_all(b"GET /authors HTTP/1.1\r\nHost: citadel\r\n\r\n")
        .await
        .unwrap();
    // The client never reads the answer.
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert_eq!(limits.available(RequestClass::Short), 0, "answering");
    let started = Instant::now();
    while limits.available(RequestClass::Short) == 0 && started.elapsed() < Duration::from_secs(10)
    {
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert_eq!(
        limits.available(RequestClass::Short),
        1,
        "the slot came back after {:?}",
        started.elapsed()
    );
    closed_within(&mut stream, Duration::from_secs(5)).await;
    server.stop().await;
}

#[tokio::test]
async fn shutdown_closes_idle_connections_and_lets_requests_finish() {
    let router = Router::new().route(
        "/brief",
        get(|| async {
            tokio::time::sleep(Duration::from_millis(300)).await;
            "done"
        }),
    );
    let server = Server::start(
        router,
        ClientResolver::loopback_only(),
        ListenerConfig::default(),
    )
    .await;
    let mut idle = server.connect(None).await;
    let mut working = server.connect(None).await;
    working
        .write_all(b"GET /brief HTTP/1.1\r\nHost: citadel\r\n\r\n")
        .await
        .unwrap();
    tokio::time::sleep(Duration::from_millis(50)).await;
    let stopping = tokio::spawn(server.stop());
    assert!(response(&mut working).await.ends_with("done"));
    closed_within(&mut idle, Duration::from_secs(2)).await;
    stopping.await.unwrap();
}

const PARTIAL_HEAD: &[u8] = b"GET / HTTP/1.1\r\nHost: citadel\r\n";

/// Headers that never finish, held well past the test.
fn patient() -> ListenerConfig {
    ListenerConfig {
        header_read_timeout: Duration::from_secs(60),
        ..ListenerConfig::default()
    }
}

#[tokio::test]
async fn half_sent_headers_from_one_ipv6_64_dont_fill_the_table() {
    let server = Server::start(app(), ClientResolver::loopback_only(), patient()).await;
    // Every address differs, but they are all one /64: one client.
    let mut held = Vec::new();
    for host in 1..=992 {
        let mut stream = server
            .connect(Some(&format!("2001:db8:0:1::{host:x}")))
            .await;
        let _ = stream.write_all(PARTIAL_HEAD).await;
        held.push(stream);
    }
    tokio::time::sleep(Duration::from_millis(200)).await;
    let mut other = server.connect(Some("2001:db8:5::1")).await;
    assert!(ask(&mut other, REQUEST).await.ends_with("hello"));
    let mut neighbour = server.connect(Some("2001:db8:0:1::ffff")).await;
    assert!(refused(&mut neighbour).await, "the /64 is at its cap");
    drop(held);
    server.stop().await;
}

#[tokio::test]
async fn a_subscribers_56_and_a_sites_48_are_capped_together() {
    let server = Server::start(
        app(),
        ClientResolver::loopback_only(),
        ListenerConfig {
            caps_from: 0,
            ..patient()
        },
    )
    .await;
    let mut held = Vec::new();
    // 64 /64s of one /56, one connection each: the /56's share.
    for network in 0..64 {
        let mut stream = server
            .connect(Some(&format!("2001:db8:0:{network:x}::1")))
            .await;
        let _ = stream.write_all(PARTIAL_HEAD).await;
        held.push(stream);
    }
    let mut same_56 = server.connect(Some("2001:db8:0:ff::1")).await;
    assert!(refused(&mut same_56).await, "the /56 is at its cap");
    // A second /56 of the same /48 fills the /48's share.
    for network in 0..64 {
        let mut stream = server
            .connect(Some(&format!("2001:db8:0:1{network:02x}::1")))
            .await;
        let _ = stream.write_all(PARTIAL_HEAD).await;
        held.push(stream);
    }
    let mut same_48 = server.connect(Some("2001:db8:0:ff00::1")).await;
    assert!(refused(&mut same_48).await, "the /48 is at its cap");
    let mut elsewhere = server.connect(Some("2001:db8:1::1")).await;
    assert!(ask(&mut elsewhere, REQUEST).await.ends_with("hello"));
    // A private network isn't capped as a whole: each device is its own.
    for host in 1..=40 {
        let mut stream = server.connect(Some(&format!("192.168.1.{host}"))).await;
        let _ = stream.write_all(PARTIAL_HEAD).await;
        held.push(stream);
    }
    let mut lan = server.connect(Some("192.168.1.200")).await;
    assert!(ask(&mut lan, REQUEST).await.ends_with("hello"));
    drop(held);
    server.stop().await;
}

#[tokio::test]
async fn at_the_cap_the_client_holding_most_loses_its_oldest_stalled_connection() {
    let server = Server::start(
        app(),
        ClientResolver::loopback_only(),
        ListenerConfig {
            header_read_timeout: Duration::from_secs(60),
            ..small_cap()
        },
    )
    .await;
    let mut flood = Vec::new();
    for _ in 0..5 {
        let mut stream = server.connect(Some("203.0.113.9")).await;
        stream.write_all(PARTIAL_HEAD).await.unwrap();
        flood.push(stream);
    }
    let mut slow = server.connect(Some("203.0.113.10")).await;
    slow.write_all(PARTIAL_HEAD).await.unwrap();
    tokio::time::sleep(Duration::from_millis(100)).await;

    let mut newcomer = server.connect(Some("198.51.100.1")).await;
    assert!(ask(&mut newcomer, REQUEST).await.ends_with("hello"));
    closed_within(&mut flood[0], Duration::from_secs(2)).await;
    slow.write_all(b"\r\n").await.unwrap();
    assert!(
        response(&mut slow).await.ends_with("hello"),
        "a client with one connection keeps it"
    );
    server.stop().await;
}

#[tokio::test]
async fn behind_a_proxy_stalled_connections_give_way_to_new_ones() {
    let server = Server::start(
        app(),
        trusting(&["172.18.0.0/16"]),
        ListenerConfig {
            header_read_timeout: Duration::from_secs(60),
            ..small_cap()
        },
    )
    .await;
    let mut stalled = Vec::new();
    for _ in 0..6 {
        let mut stream = server.connect(Some("172.18.0.5")).await;
        stream.write_all(PARTIAL_HEAD).await.unwrap();
        stalled.push(stream);
    }
    tokio::time::sleep(Duration::from_millis(100)).await;
    let mut health = server.connect(Some("172.18.0.5")).await;
    assert!(ask(&mut health, REQUEST).await.ends_with("hello"));
    closed_within(&mut stalled[0], Duration::from_secs(2)).await;
    server.stop().await;
}

/// The API's own pools and caps, admitting a sign-in-like route.
fn admitted(limits: &Limits, clients: &ClientResolver) -> Router {
    limits
        .admit(Router::new().route(
            "/api/session",
            axum::routing::post(|body: Bytes| async move { format!("signed in {}", body.len()) }),
        ))
        .layer(axum::middleware::from_fn_with_state(
            clients.clone(),
            resolve_client,
        ))
}

const SIGN_IN: &[u8] =
    b"POST /api/session HTTP/1.1\r\nHost: citadel\r\nContent-Length: 2\r\n\r\n{}";
const IDLE_BODY: &[u8] =
    b"POST /api/session HTTP/1.1\r\nHost: citadel\r\nContent-Length: 1000\r\n\r\n";

#[tokio::test]
async fn requests_waiting_for_their_bodies_hold_no_admission_slot() {
    let limits = Limits::new(
        Capacities {
            public: 32,
            short: 64,
            stream: 32,
        },
        |_, _| RequestClass::Short,
    )
    .with_body_limit(1024 * 1024);
    let clients = ClientResolver::loopback_only();
    let server = Server::start(admitted(&limits, &clients), clients, patient()).await;
    // Four /64s of one /56, each at its per-client cap of 16.
    let mut idle = Vec::new();
    for network in 1..=4 {
        for host in 1..=16 {
            let mut stream = server
                .connect(Some(&format!("2001:db8:0:{network}::{host}")))
                .await;
            stream.write_all(IDLE_BODY).await.unwrap();
            idle.push(stream);
        }
    }
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert_eq!(limits.available(RequestClass::Short), 64);
    let mut fifth = server.connect(Some("2001:db8:1::1")).await;
    let answer = ask(&mut fifth, SIGN_IN).await;
    assert!(answer.starts_with("HTTP/1.1 200"), "{answer}");
    assert!(answer.ends_with("signed in 2"), "{answer}");
    drop(idle);
    server.stop().await;
}

#[tokio::test]
async fn a_body_that_stops_arriving_is_refused_without_ever_taking_a_slot() {
    let limits = Limits::with_rules(
        Capacities {
            public: 0,
            short: 1,
            stream: 0,
        },
        |_, _| RequestClass::Short,
        StreamRules {
            body_stall: Duration::from_millis(300),
            ..StreamRules::default()
        },
    );
    let clients = ClientResolver::loopback_only();
    let server = Server::start(admitted(&limits, &clients), clients, patient()).await;
    let mut stream = server.connect(None).await;
    stream.write_all(IDLE_BODY).await.unwrap();
    stream.write_all(b"{\"username\":").await.unwrap();
    let mut answer = Vec::new();
    let _ = tokio::time::timeout(Duration::from_secs(3), stream.read_to_end(&mut answer)).await;
    assert!(
        answer.starts_with(b"HTTP/1.1 408"),
        "{:?}",
        String::from_utf8_lossy(&answer)
    );
    assert_eq!(limits.available(RequestClass::Short), 1);
    server.stop().await;
}

#[tokio::test]
async fn at_the_cap_a_request_waiting_for_its_body_can_be_evicted() {
    let limits = Limits::new(
        Capacities {
            public: 0,
            short: 8,
            stream: 0,
        },
        |_, _| RequestClass::Short,
    );
    let clients = ClientResolver::loopback_only();
    let server = Server::start(
        admitted(&limits, &clients),
        clients,
        ListenerConfig {
            header_read_timeout: Duration::from_secs(60),
            ..small_cap()
        },
    )
    .await;
    let mut waiting = Vec::new();
    for _ in 0..6 {
        let mut stream = server.connect(Some("203.0.113.9")).await;
        stream.write_all(IDLE_BODY).await.unwrap();
        waiting.push(stream);
    }
    tokio::time::sleep(Duration::from_millis(100)).await;
    let mut newcomer = server.connect(Some("198.51.100.1")).await;
    let answer = ask(&mut newcomer, SIGN_IN).await;
    assert!(answer.ends_with("signed in 2"), "{answer}");
    closed_within(&mut waiting[0], Duration::from_secs(2)).await;
    server.stop().await;
}

#[tokio::test]
async fn an_upload_trickling_a_byte_at_a_time_ends_within_a_window() {
    // A tenth of a second here stands for three seconds in production: a
    // byte every 2.5 s against a 3 s stall timer and a 6 s window.
    let rules = StreamRules {
        window: Duration::from_millis(6_000),
        min_bytes: 6 * 1024,
        upload_stall: Duration::from_millis(3_000),
        ..StreamRules::default()
    };
    let limits = Limits::with_rules(
        Capacities {
            public: 0,
            short: 1,
            stream: 1,
        },
        |_, path| {
            if path == "/upload" {
                RequestClass::Stream
            } else {
                RequestClass::Short
            }
        },
        rules,
    );
    let clients = ClientResolver::loopback_only();
    let router = limits
        .admit(Router::new().route(
            "/upload",
            axum::routing::patch(|body: Body| async move {
                match axum::body::to_bytes(body, 1024 * 1024).await {
                    Ok(bytes) => format!("stored {}", bytes.len()),
                    Err(_) => "cut off".to_string(),
                }
            }),
        ))
        .layer(axum::middleware::from_fn_with_state(
            clients.clone(),
            resolve_client,
        ));
    let server = Server::start(router, clients, ListenerConfig::default()).await;
    let mut stream = server.connect(None).await;
    stream
        .write_all(b"PATCH /upload HTTP/1.1\r\nHost: citadel\r\nContent-Length: 100000\r\n\r\n")
        .await
        .unwrap();
    let started = Instant::now();
    let (mut reader, mut writer) = stream.into_split();
    let trickle = tokio::spawn(async move {
        loop {
            if writer.write_all(b"x").await.is_err() {
                return;
            }
            tokio::time::sleep(Duration::from_millis(2_500)).await;
        }
    });
    let mut answer = Vec::new();
    let mut buffer = [0; 1024];
    let bound = rules.window + rules.window / 4 + Duration::from_secs(2);
    while !String::from_utf8_lossy(&answer).contains("cut off") {
        match tokio::time::timeout_at((started + bound).into(), reader.read(&mut buffer)).await {
            Err(_) => panic!("still uploading after {:?}", started.elapsed()),
            Ok(Ok(0)) | Ok(Err(_)) => break,
            Ok(Ok(read)) => answer.extend_from_slice(&buffer[..read]),
        }
    }
    assert!(started.elapsed() >= rules.window, "{:?}", started.elapsed());
    trickle.abort();
    assert_eq!(limits.available(RequestClass::Stream), 1);
    server.stop().await;
}

#[tokio::test]
async fn a_flood_reconnecting_cant_evict_a_connection_before_it_is_read() {
    let server = Server::start(
        app(),
        ClientResolver::loopback_only(),
        ListenerConfig {
            header_read_timeout: Duration::from_secs(60),
            ..small_cap()
        },
    )
    .await;
    let mut flood = Vec::new();
    for _ in 0..5 {
        let mut stream = server.connect(Some("203.0.113.9")).await;
        stream.write_all(PARTIAL_HEAD).await.unwrap();
        flood.push(stream);
    }
    tokio::time::sleep(Duration::from_millis(100)).await;
    // Connected, request not yet sent: the table is full.
    let mut honest = server.connect(Some("198.51.100.1")).await;
    tokio::time::sleep(Duration::from_millis(100)).await;
    let mut reconnected = server.connect(Some("203.0.113.9")).await;
    reconnected.write_all(PARTIAL_HEAD).await.unwrap();
    closed_within(&mut flood[0], Duration::from_secs(2)).await;
    assert!(ask(&mut honest, REQUEST).await.ends_with("hello"));
    drop((flood, reconnected));
    server.stop().await;
}

#[tokio::test]
async fn a_quiet_listener_lets_one_network_hold_more_than_its_share() {
    let server = Server::start(
        app(),
        ClientResolver::loopback_only(),
        ListenerConfig {
            max_connections: 200,
            loopback_reserved: 0,
            caps_from: 100,
            ..ListenerConfig::default()
        },
    )
    .await;
    // A household: one /64, every device keeping connections open.
    let mut household = Vec::new();
    for device in 1..=90 {
        let mut stream = server
            .connect(Some(&format!("2001:db8:0:1::{device:x}")))
            .await;
        assert!(
            ask(&mut stream, REQUEST).await.ends_with("hello"),
            "{device}"
        );
        household.push(stream);
    }
    // Others fill the listener past half: now the caps apply.
    let mut others = Vec::new();
    for host in 1..=20 {
        let mut stream = server.connect(Some(&format!("198.51.100.{host}"))).await;
        assert!(ask(&mut stream, REQUEST).await.ends_with("hello"));
        others.push(stream);
    }
    let mut one_more = server.connect(Some("2001:db8:0:1::ffff")).await;
    assert!(refused(&mut one_more).await, "past its share while busy");
    let mut newcomer = server.connect(Some("203.0.113.50")).await;
    assert!(ask(&mut newcomer, REQUEST).await.ends_with("hello"));
    drop((household, others));
    server.stop().await;
}
