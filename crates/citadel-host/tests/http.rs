//! `ReqwestHttp` against a real socket: the core's HTTP tests answer from
//! routers in memory, so only these check what reqwest does with a request.
use std::time::Duration;

use axum::{http::StatusCode, response::Redirect, routing::get, Router};
use citadel_core::http::{HttpClient, HttpErrorKind, HttpRequest};
use citadel_host::ReqwestHttp;

async fn serve() -> String {
    let app = Router::new()
        .route("/once", get(|| async { Redirect::temporary("/done") }))
        .route("/twice", get(|| async { Redirect::temporary("/once") }))
        .route("/done", get(|| async { "done" }))
        .route(
            "/slow",
            get(|| async {
                tokio::time::sleep(Duration::from_secs(30)).await;
                "late"
            }),
        )
        .route("/missing", get(|| async { StatusCode::NOT_FOUND }));
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0))
        .await
        .unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await });
    format!("http://{address}")
}

#[tokio::test]
async fn a_redirect_is_returned_unless_the_request_follows_it() {
    let base = serve().await;
    let http = ReqwestHttp::new();

    let returned = http
        .send(HttpRequest::get(format!("{base}/once")))
        .await
        .unwrap();
    assert!(returned.is_redirect(), "{}", returned.status);
    assert_eq!(returned.header("location"), Some("/done"));

    let followed = http
        .send(HttpRequest::get(format!("{base}/once")).follow_redirects(1))
        .await
        .unwrap();
    assert_eq!(followed.status, 200);
    assert_eq!(followed.text().await.unwrap(), "done");
}

#[tokio::test]
async fn more_redirects_than_allowed_fail() {
    let base = serve().await;
    let too_many = ReqwestHttp::new()
        .send(HttpRequest::get(format!("{base}/twice")).follow_redirects(1))
        .await;
    assert!(too_many.is_err(), "followed past the limit");
}

#[tokio::test]
async fn a_slow_answer_times_out() {
    let base = serve().await;
    let error = ReqwestHttp::new()
        .send(HttpRequest::get(format!("{base}/slow")).timeout(Duration::from_millis(200)))
        .await
        .err()
        .expect("answered after the timeout");
    assert_eq!(error.kind, HttpErrorKind::Timeout);
}

#[tokio::test]
async fn an_error_status_is_a_response() {
    let base = serve().await;
    let missing = ReqwestHttp::new()
        .send(HttpRequest::get(format!("{base}/missing")))
        .await
        .unwrap();
    assert_eq!(missing.status, 404);
    assert!(!missing.is_success());
}
