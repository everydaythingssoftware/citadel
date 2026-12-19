//! Tauri adapters for the shared `citadel-metadata` providers.

pub mod commands;
#[cfg(debug_assertions)]
mod fake_hardcover;

use std::sync::Arc;

use tauri::{
    http::{header, Request, Response, StatusCode},
    Manager, Runtime, UriSchemeContext, UriSchemeResponder,
};

/// Cover previews load from `citadel-cover://localhost/<cover_id>` (or
/// `http://citadel-cover.localhost/<cover_id>` on Windows), so the webview
/// never contacts provider hosts.
pub const COVER_SCHEME: &str = "citadel-cover";

pub fn client() -> Arc<citadel_metadata::MetadataClient> {
    let real: Arc<dyn citadel_core::http::HttpClient> = Arc::new(citadel_host::ReqwestHttp::new());
    #[cfg(debug_assertions)]
    let http = if fake_hardcover::is_enabled() {
        let path = std::env::var("CITADEL_DEV_LIBRARY_PATH").expect("checked by is_enabled");
        Arc::new(fake_hardcover::FakeHardcoverHttp::new(
            real,
            std::path::Path::new(&path),
        )) as Arc<dyn citadel_core::http::HttpClient>
    } else {
        real
    };
    #[cfg(not(debug_assertions))]
    let http = real;
    Arc::new(
        citadel_metadata::MetadataClient::new(
            citadel_metadata::ClientOptions {
                version: env!("CARGO_PKG_VERSION").into(),
                ..Default::default()
            },
            http,
        )
        .expect("metadata HTTP client builds"),
    )
}

#[cfg(debug_assertions)]
fn seed_fake_hardcover_credential(account: &crate::account::LocalAccount, enabled: bool) {
    if !enabled {
        return;
    }
    let Ok(user) = account.user() else {
        return;
    };
    let store = account.store();
    let vault = account.vault();
    let reseed = match store.provider_credential_secret(vault.as_ref(), &user.id, "hardcover") {
        Ok(Some(citadel_core::store::CredentialSecret::Available(secret))) => {
            secret == fake_hardcover::fake_key()
        }
        Ok(Some(citadel_core::store::CredentialSecret::NeedsReentry)) => false,
        Ok(None) | Err(_) => true,
    };
    if reseed {
        let _ = store.save_provider_credential(
            vault.as_ref(),
            &user.id,
            "hardcover",
            fake_hardcover::fake_key(),
            Some(fake_hardcover::fake_account_name()),
        );
    }
}

#[cfg(debug_assertions)]
pub fn seed_fake_hardcover_key(account: &crate::account::LocalAccount) {
    seed_fake_hardcover_credential(account, fake_hardcover::is_enabled());
}

#[cfg(debug_assertions)]
pub fn fake_hardcover_enabled() -> bool {
    fake_hardcover::is_enabled()
}

#[cfg(all(test, debug_assertions))]
mod fake_hardcover_seed_tests {
    use super::*;
    use citadel_core::store::CredentialSecret;

    #[test]
    fn seeds_the_fake_key_once_and_never_overwrites_a_real_one() {
        let directory = tempfile::tempdir().unwrap();
        let account = crate::account::LocalAccount::open(directory.path()).unwrap();
        let user = account.user().unwrap();
        let read = || {
            account
                .store()
                .provider_credential_secret(account.vault().as_ref(), &user.id, "hardcover")
                .unwrap()
        };
        seed_fake_hardcover_credential(&account, false);
        assert_eq!(read(), None);
        seed_fake_hardcover_credential(&account, true);
        assert_eq!(
            read(),
            Some(CredentialSecret::Available("dev-fake-hardcover".into()))
        );
        let summary = account
            .store()
            .provider_credentials(account.vault().as_ref(), &user.id)
            .unwrap()
            .remove(0);
        assert_eq!(summary.label.as_deref(), Some("sample-reader"));
        account
            .store()
            .save_provider_credential(
                account.vault().as_ref(),
                &user.id,
                "hardcover",
                "real-key",
                Some("reader"),
            )
            .unwrap();
        seed_fake_hardcover_credential(&account, true);
        assert_eq!(read(), Some(CredentialSecret::Available("real-key".into())));
    }
}

pub fn serve_cover_preview<R: Runtime>(
    context: UriSchemeContext<'_, R>,
    request: Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    let app = context.app_handle().clone();
    let cover_id = request.uri().path().trim_start_matches('/').to_string();
    tauri::async_runtime::spawn(async move {
        let client = app
            .state::<Arc<citadel_metadata::MetadataClient>>()
            .inner()
            .clone();
        let response = match client.cover_preview(&cover_id).await {
            Ok(bytes) => Response::builder()
                .header(header::CONTENT_TYPE, "image/jpeg")
                .header(header::CACHE_CONTROL, "private, max-age=180")
                .body(bytes.to_vec()),
            Err(error) => Response::builder()
                .status(match error.kind {
                    citadel_metadata::MetadataErrorKind::Gone => StatusCode::GONE,
                    _ => StatusCode::BAD_GATEWAY,
                })
                .body(Vec::new()),
        };
        responder.respond(response.expect("cover responses are valid"));
    });
}
