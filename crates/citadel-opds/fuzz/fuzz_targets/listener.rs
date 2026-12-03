//! Drives the shared listener (`serve_with`) and admission over real
//! sockets with a script of connection operations: raw bytes, well-formed
//! and broken requests, bodies that never arrive or trickle, downloads left
//! unread, resets and pauses, from clients spread over a few addresses and
//! networks. Timeouts and caps are shortened so every path is reached.
//!
//! After each input every client socket closes, and every connection slot,
//! admission permit, per-client count and body budget byte must come back
//! within a few seconds; otherwise the target panics.
//!
//!     cargo +nightly fuzz run listener -- -max_total_time=900
#![no_main]

use std::{
    collections::HashMap,
    net::{IpAddr, Ipv4Addr, SocketAddr},
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc, Mutex, OnceLock,
    },
    time::Duration,
};

use arbitrary::Arbitrary;
use axum::{
    body::{to_bytes, Body, Bytes},
    http::Method,
    routing::{get, patch, post},
    Router,
};
use citadel_opds::{
    client::{resolve_client, ClientResolver, ForwardedHeader, IpRange, ProxyTrust},
    limits::{Capacities, Limits, RequestClass, StreamRules},
    listener::{serve_with, ListenerConfig, NetworkCaps},
};
use futures_util::StreamExt;
use libfuzzer_sys::fuzz_target;
use tokio::{
    io::AsyncWriteExt,
    net::{TcpSocket, TcpStream},
    runtime::Runtime,
};

#[derive(Arbitrary, Debug)]
enum Op {
    Connect {
        from: u8,
    },
    Raw {
        connection: u8,
        bytes: Vec<u8>,
    },
    Request {
        connection: u8,
        request: Template,
    },
    /// The first `cut` bytes of a request, as a client that stops partway.
    Partial {
        connection: u8,
        request: Template,
        cut: u16,
    },
    Pause {
        tenths_of_ms: u8,
    },
    Close {
        connection: u8,
    },
    Reset {
        connection: u8,
    },
    ShutdownWrite {
        connection: u8,
    },
}

#[derive(Arbitrary, Debug, Clone, Copy)]
enum Template {
    Get,
    Slow,
    Download,
    Public,
    SignIn,
    /// Declares a body of this size and sends `sent` bytes of it.
    DeclaredBody {
        declared: u16,
        sent: u16,
    },
    Chunked {
        chunks: u8,
        size: u8,
        finish: bool,
    },
    Upload {
        declared: u16,
        sent: u16,
    },
    ForwardedFor {
        client: u8,
    },
    Pipelined,
    Oversized,
    Http2Preface,
}

fn render(template: Template) -> Vec<u8> {
    let head = |method: &str, path: &str, extra: &str| {
        format!("{method} {path} HTTP/1.1\r\nHost: citadel\r\n{extra}\r\n").into_bytes()
    };
    match template {
        Template::Get => head("GET", "/", ""),
        Template::Slow => head("GET", "/slow", ""),
        Template::Download => head("GET", "/download", ""),
        Template::Public => head("GET", "/web", ""),
        Template::SignIn => {
            let mut request = head("POST", "/api/session", "Content-Length: 2\r\n");
            request.extend_from_slice(b"{}");
            request
        }
        Template::DeclaredBody { declared, sent } => {
            let mut request = head(
                "POST",
                "/api/session",
                &format!("Content-Length: {}\r\n", u32::from(declared) * 4),
            );
            request.extend(std::iter::repeat_n(
                b'x',
                usize::from(sent.min(declared)) * 4,
            ));
            request
        }
        Template::Chunked {
            chunks,
            size,
            finish,
        } => {
            let mut request = head("POST", "/api/session", "Transfer-Encoding: chunked\r\n");
            for _ in 0..chunks % 16 {
                request.extend(format!("{:x}\r\n", u32::from(size) * 64).as_bytes());
                request.extend(std::iter::repeat_n(b'y', usize::from(size) * 64));
                request.extend(b"\r\n");
            }
            if finish {
                request.extend(b"0\r\n\r\n");
            }
            request
        }
        Template::Upload { declared, sent } => {
            let mut request = head(
                "PATCH",
                "/upload",
                &format!("Content-Length: {}\r\n", u32::from(declared) * 16),
            );
            request.extend(std::iter::repeat_n(
                b'u',
                usize::from(sent.min(declared)) * 16,
            ));
            request
        }
        Template::ForwardedFor { client } => head(
            "GET",
            "/",
            &format!("X-Forwarded-For: 2001:db8:{client:x}::1, 198.51.100.{client}\r\n"),
        ),
        Template::Pipelined => {
            let mut request = head("GET", "/", "");
            request.extend(head("GET", "/slow", ""));
            request.extend(head("POST", "/api/session", "Content-Length: 1\r\n"));
            request
        }
        Template::Oversized => {
            let mut request = b"GET / HTTP/1.1\r\nHost: citadel\r\nX-Padding: ".to_vec();
            request.extend(std::iter::repeat_n(b'a', 40 * 1024));
            request.extend(b"\r\n\r\n");
            request
        }
        Template::Http2Preface => b"PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n".to_vec(),
    }
}

/// Who a client socket stands for: v4 and v6 clients, some sharing a /64,
/// /56 or /24, a private network and a trusted proxy.
fn address(from: u8) -> IpAddr {
    let host = u16::from(from);
    match from % 6 {
        0 => format!("203.0.113.{}", from % 8),
        1 => format!("198.51.100.{}", from % 3),
        2 => format!("2001:db8:0:1::{host:x}"),
        3 => format!("2001:db8:0:{:x}::1", host % 5),
        4 => format!("192.168.1.{}", from % 4),
        _ => "172.18.0.5".to_string(),
    }
    .parse()
    .unwrap()
}

struct Harness {
    runtime: Runtime,
    address: SocketAddr,
    aliases: Arc<Mutex<HashMap<u16, IpAddr>>>,
    open: Arc<AtomicUsize>,
    limits: Limits,
}

fn classify(method: &Method, path: &str) -> RequestClass {
    match path {
        "/download" | "/upload" => RequestClass::Stream,
        "/web" if method == Method::GET => RequestClass::Public,
        _ => RequestClass::Short,
    }
}

fn harness() -> &'static Harness {
    static HARNESS: OnceLock<Harness> = OnceLock::new();
    HARNESS.get_or_init(|| {
        // libFuzzer's own `main` skips Rust's: a write to a socket the server
        // has closed must fail, not kill the process.
        // SAFETY: setting a signal's disposition to ignore before any thread
        // writes to a socket.
        unsafe { libc::signal(libc::SIGPIPE, libc::SIG_IGN) };
        let runtime = tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .enable_all()
            .build()
            .unwrap();
        let limits = Limits::with_rules(
            Capacities {
                public: 2,
                short: 4,
                stream: 2,
            },
            classify,
            StreamRules {
                window: Duration::from_millis(200),
                min_bytes: 4 * 1024,
                upload_stall: Duration::from_millis(100),
                body_stall: Duration::from_millis(100),
                body_deadline: Duration::from_millis(300),
            },
        )
        .with_body_limit(64 * 1024);
        let clients = ClientResolver::new(
            ProxyTrust::new(Some(vec![IpRange::parse("172.18.0.0/16").unwrap()])),
            ForwardedHeader::XForwardedFor,
        );
        let router = limits
            .admit(
                Router::new()
                    .route("/", get(|| async { "hello" }))
                    .route("/web", get(|| async { "app" }))
                    .route(
                        "/slow",
                        get(|| async {
                            tokio::time::sleep(Duration::from_millis(20)).await;
                            "late"
                        }),
                    )
                    .route(
                        "/download",
                        get(|| async {
                            Body::from_stream(
                                futures_util::stream::repeat_with(|| {
                                    Ok::<_, std::io::Error>(Bytes::from(vec![b'd'; 16 * 1024]))
                                })
                                .take(64),
                            )
                        }),
                    )
                    .route(
                        "/api/session",
                        post(|body: Bytes| async move { body.len().to_string() }),
                    )
                    .route(
                        "/upload",
                        patch(|body: Body| async move {
                            match to_bytes(body, 1024 * 1024).await {
                                Ok(bytes) => bytes.len().to_string(),
                                Err(_) => "cut off".to_string(),
                            }
                        }),
                    ),
            )
            .layer(axum::middleware::from_fn_with_state(
                clients.clone(),
                resolve_client,
            ));
        let aliases: Arc<Mutex<HashMap<u16, IpAddr>>> = Arc::default();
        let open = Arc::new(AtomicUsize::new(0));
        let map = aliases.clone();
        let config = ListenerConfig {
            header_read_timeout: Duration::from_millis(150),
            idle_timeout: Duration::from_millis(250),
            max_connections: 12,
            loopback_reserved: 2,
            per_peer: 4,
            caps_from: 6,
            per_network: NetworkCaps {
                v4_24: 6,
                v6_56: 5,
                v6_48: 8,
            },
            peer_alias: Some(Arc::new(move |peer: SocketAddr| {
                match map.lock().unwrap().get(&peer.port()) {
                    Some(address) => SocketAddr::new(*address, peer.port()),
                    None => peer,
                }
            })),
            open_connections: Some(open.clone()),
            ..ListenerConfig::default()
        };
        let address = runtime.block_on(async {
            let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
                .await
                .unwrap();
            let address = listener.local_addr().unwrap();
            tokio::spawn(serve_with(
                listener,
                router,
                clients,
                config,
                std::future::pending(),
            ));
            address
        });
        Harness {
            runtime,
            address,
            aliases,
            open,
            limits,
        }
    })
}

const MAX_CONNECTIONS: usize = 24;
const MAX_OPS: usize = 64;

async fn connect(harness: &Harness, from: u8) -> Option<TcpStream> {
    let socket = TcpSocket::new_v4().ok()?;
    socket.bind((Ipv4Addr::LOCALHOST, 0).into()).ok()?;
    let port = socket.local_addr().ok()?.port();
    if from != u8::MAX {
        harness.aliases.lock().unwrap().insert(port, address(from));
    }
    socket.connect(harness.address).await.ok()
}

async fn run(harness: &Harness, ops: Vec<Op>) {
    let mut connections: Vec<Option<TcpStream>> = Vec::new();
    for op in ops.into_iter().take(MAX_OPS) {
        let pick =
            |connection: u8, count: usize| (count > 0).then(|| usize::from(connection) % count);
        match op {
            Op::Connect { from } => {
                if connections.len() < MAX_CONNECTIONS {
                    connections.push(connect(harness, from).await);
                }
            }
            Op::Raw { connection, bytes } => {
                if let Some(Some(stream)) =
                    pick(connection, connections.len()).map(|i| &mut connections[i])
                {
                    let _ = stream.write_all(&bytes[..bytes.len().min(8 * 1024)]).await;
                }
            }
            Op::Request {
                connection,
                request,
            } => {
                if let Some(Some(stream)) =
                    pick(connection, connections.len()).map(|i| &mut connections[i])
                {
                    let _ = stream.write_all(&render(request)).await;
                }
            }
            Op::Partial {
                connection,
                request,
                cut,
            } => {
                if let Some(Some(stream)) =
                    pick(connection, connections.len()).map(|i| &mut connections[i])
                {
                    let bytes = render(request);
                    let _ = stream
                        .write_all(&bytes[..usize::from(cut).min(bytes.len())])
                        .await;
                }
            }
            Op::Pause { tenths_of_ms } => {
                tokio::time::sleep(Duration::from_micros(u64::from(tenths_of_ms) * 100)).await;
            }
            Op::Close { connection } => {
                if let Some(index) = pick(connection, connections.len()) {
                    connections[index] = None;
                }
            }
            Op::Reset { connection } => {
                if let Some(index) = pick(connection, connections.len()) {
                    if let Some(stream) = connections[index].take() {
                        let _ = stream.set_zero_linger();
                    }
                }
            }
            Op::ShutdownWrite { connection } => {
                if let Some(Some(stream)) =
                    pick(connection, connections.len()).map(|i| &mut connections[i])
                {
                    let _ = stream.shutdown().await;
                }
            }
        }
    }
    drop(connections);
    // Everything the server held for these clients must come back: closed
    // sockets end their connections, and with them every slot and count.
    let deadline = tokio::time::Instant::now() + Duration::from_secs(5);
    loop {
        let open = harness.open.load(Ordering::Acquire);
        if open == 0 && harness.limits.settled() {
            return;
        }
        if tokio::time::Instant::now() > deadline {
            panic!(
                "leaked: {open} connections open, admission settled: {}",
                harness.limits.settled()
            );
        }
        tokio::time::sleep(Duration::from_millis(1)).await;
    }
}

fuzz_target!(|ops: Vec<Op>| {
    let harness = harness();
    harness.runtime.block_on(run(harness, ops));
});
