//! Stand-ins for the operating system that run everything in-process, for
//! tests: [`RouterHttp`] answers HTTP requests from a router, and
//! [`InProcessHost`] keeps the routers OPDS asks it to serve instead of
//! opening sockets. Neither touches the network.
use std::{
    collections::HashMap,
    io,
    net::SocketAddr,
    sync::{Arc, Mutex},
};

use axum::{body::Body, Router};
use citadel_core::http::{
    HttpBody, HttpClient, HttpError, HttpErrorKind, HttpFuture, HttpMethod, HttpRequest,
    HttpResponse,
};
use citadel_opds::{
    client::ClientResolver,
    host::{HostInterface, ListenSocket, Listening, OpdsHost},
};
use tower::ServiceExt;

/// Answers every request from `router`, whatever host its URL names, as a
/// server on that host would. Redirects are followed as the request asks and
/// as reqwest follows them: only 301, 302, 303, 307 and 308, a POST becomes
/// a GET after the first three, and credentials stay with the host they
/// were sent to.
#[derive(Clone)]
pub struct RouterHttp {
    router: Router,
}

impl RouterHttp {
    pub fn new(router: Router) -> Self {
        Self { router }
    }
}

impl HttpClient for RouterHttp {
    fn send(&self, request: HttpRequest) -> HttpFuture<'static, HttpResponse> {
        let router = self.router.clone();
        Box::pin(async move {
            let exchange = answer(router, request.clone());
            match request.timeout {
                Some(timeout) => tokio::time::timeout(timeout, exchange)
                    .await
                    .map_err(|_| HttpError::new(HttpErrorKind::Timeout, "timed out"))?,
                None => exchange.await,
            }
        })
    }
}

async fn answer(router: Router, mut request: HttpRequest) -> Result<HttpResponse, HttpError> {
    let mut redirects_left = request.follow_redirects;
    loop {
        let url = url::Url::parse(&request.url)
            .map_err(|error| HttpError::other(format!("invalid URL: {error}")))?;
        let mut builder = axum::http::Request::builder()
            .method(match request.method {
                HttpMethod::Get => "GET",
                HttpMethod::Post => "POST",
            })
            .uri(&url[url::Position::BeforePath..])
            .header(
                "host",
                &url[url::Position::BeforeHost..url::Position::AfterPort],
            );
        for (name, value) in &request.headers {
            builder = builder.header(name, value);
        }
        let http_request = builder
            .body(Body::from(request.body.clone().unwrap_or_default()))
            .map_err(|error| HttpError::other(error.to_string()))?;
        let response = router
            .clone()
            .oneshot(http_request)
            .await
            .map_err(|error| HttpError::other(error.to_string()))?;
        let status = response.status().as_u16();
        let headers: Vec<(String, String)> = response
            .headers()
            .iter()
            .filter_map(|(name, value)| {
                Some((name.as_str().to_string(), value.to_str().ok()?.to_string()))
            })
            .collect();
        let location = headers
            .iter()
            .find(|(name, _)| name == "location")
            .map(|(_, value)| value.clone());
        if matches!(status, 301 | 302 | 303 | 307 | 308) && request.follow_redirects > 0 {
            if let Some(location) = location {
                if redirects_left == 0 {
                    // As reqwest does, rather than hand back a redirect the
                    // caller asked to have followed.
                    return Err(HttpError::other("too many redirects"));
                }
                redirects_left -= 1;
                let next = url
                    .join(&location)
                    .map_err(|error| HttpError::other(error.to_string()))?;
                if matches!(status, 301 | 302 | 303) && request.method == HttpMethod::Post {
                    request.method = HttpMethod::Get;
                    request.body = None;
                    without(&mut request.headers, BODY_HEADERS);
                }
                if next.host_str() != url.host_str()
                    || next.port_or_known_default() != url.port_or_known_default()
                {
                    without(&mut request.headers, CREDENTIAL_HEADERS);
                }
                request.url = next.to_string();
                continue;
            }
        }
        let body = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .map_err(|error| HttpError::new(HttpErrorKind::Connection, error.to_string()))?;
        return Ok(HttpResponse {
            status,
            headers,
            body: Box::new(Whole(Some(body.to_vec()))),
        });
    }
}

const BODY_HEADERS: &[&str] = &[
    "content-type",
    "content-length",
    "content-encoding",
    "transfer-encoding",
];
const CREDENTIAL_HEADERS: &[&str] = &[
    "authorization",
    "cookie",
    "cookie2",
    "proxy-authorization",
    "www-authenticate",
];

fn without(headers: &mut Vec<(String, String)>, names: &[&str]) {
    headers.retain(|(name, _)| {
        !names
            .iter()
            .any(|dropped| name.eq_ignore_ascii_case(dropped))
    });
}

struct Whole(Option<Vec<u8>>);

impl HttpBody for Whole {
    fn chunk(&mut self) -> HttpFuture<'_, Option<Vec<u8>>> {
        let chunk = self.0.take().filter(|bytes| !bytes.is_empty());
        Box::pin(async move { Ok(chunk) })
    }
}

/// A computer with the given interfaces whose sockets are routers kept in
/// memory: [`InProcessHost::router`] hands a test what OPDS serves at an
/// address.
#[derive(Clone, Default)]
pub struct InProcessHost {
    interfaces: Vec<HostInterface>,
    ipv6: bool,
    listening: Arc<Mutex<HashMap<SocketAddr, (ListenSocket, Router)>>>,
}

impl InProcessHost {
    pub fn new(interfaces: Vec<HostInterface>, ipv6: bool) -> Self {
        Self {
            interfaces,
            ipv6,
            listening: Arc::default(),
        }
    }

    /// What is being served at `address`, while it is.
    pub fn router(&self, address: SocketAddr) -> Option<Router> {
        self.lock().get(&address).map(|(_, router)| router.clone())
    }

    /// Every socket being served, with the options it was opened with.
    pub fn sockets(&self) -> Vec<ListenSocket> {
        let mut sockets: Vec<_> = self.lock().values().map(|(socket, _)| *socket).collect();
        sockets.sort_by_key(|socket| socket.address);
        sockets
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<SocketAddr, (ListenSocket, Router)>> {
        self.listening
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }
}

impl OpdsHost for InProcessHost {
    fn interfaces(&self) -> io::Result<Vec<HostInterface>> {
        Ok(self.interfaces.clone())
    }

    fn supports_ipv6(&self) -> bool {
        self.ipv6
    }

    /// Requests reach the router in-process, with no peer address, so they
    /// count as from this machine and `clients` isn't needed.
    fn listen(
        &self,
        socket: ListenSocket,
        app: Router,
        _clients: ClientResolver,
    ) -> io::Result<Listening> {
        let mut listening = self.lock();
        if listening.contains_key(&socket.address) {
            return Err(io::Error::from(io::ErrorKind::AddrInUse));
        }
        listening.insert(socket.address, (socket, app));
        let (shutdown, stopped) = tokio::sync::oneshot::channel::<()>();
        let served = self.listening.clone();
        let stopped = tokio::spawn(async move {
            let _ = stopped.await;
            served
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner)
                .remove(&socket.address);
        });
        Ok(Listening { shutdown, stopped })
    }
}

#[cfg(test)]
mod tests {
    use axum::{
        http::HeaderMap,
        response::Redirect,
        routing::{get, post},
    };

    use super::*;

    /// The same answers `tests/http.rs` checks `ReqwestHttp` against.
    fn redirects() -> RouterHttp {
        RouterHttp::new(
            Router::new()
                .route("/once", get(|| async { Redirect::temporary("/done") }))
                .route("/twice", get(|| async { Redirect::temporary("/once") }))
                .route("/done", get(|| async { "done" })),
        )
    }

    #[tokio::test]
    async fn redirects_behave_as_reqwest_does() {
        let http = redirects();
        let returned = http
            .send(HttpRequest::get("http://books.test/once"))
            .await
            .unwrap();
        assert!(returned.is_redirect());
        assert_eq!(returned.header("location"), Some("/done"));

        let followed = http
            .send(HttpRequest::get("http://books.test/once").follow_redirects(1))
            .await
            .unwrap();
        assert_eq!(followed.text().await.unwrap(), "done");

        let too_many = http
            .send(HttpRequest::get("http://books.test/twice").follow_redirects(1))
            .await;
        assert!(too_many.is_err());
    }

    #[tokio::test]
    async fn a_followed_redirect_sends_what_reqwest_would() {
        let http = RouterHttp::new(
            Router::new()
                .route("/form", post(|| async { Redirect::to("/sent") }))
                .route("/stay", get(|| async { Redirect::temporary("/sent") }))
                .route(
                    "/away",
                    get(|| async { Redirect::temporary("http://elsewhere.test/sent") }),
                )
                .route(
                    "/sent",
                    get(|headers: HeaderMap| async move {
                        format!("key={}", headers.contains_key("authorization"))
                    }),
                ),
        );
        let sent = |request: HttpRequest| {
            let http = http.clone();
            async move {
                let request = request.header("authorization", "key").follow_redirects(1);
                http.send(request).await.unwrap().text().await.unwrap()
            }
        };

        // `/sent` answers GET only, so the POST arrived as a GET.
        let form = HttpRequest::post("http://books.test/form", b"title".to_vec());
        assert_eq!(sent(form).await, "key=true");
        assert_eq!(
            sent(HttpRequest::get("http://books.test/stay")).await,
            "key=true"
        );
        assert_eq!(
            sent(HttpRequest::get("http://books.test/away")).await,
            "key=false",
            "another host doesn't get the key"
        );
    }
}
