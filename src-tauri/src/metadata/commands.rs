use std::{str::FromStr, sync::Arc};

use citadel_core::store::{CredentialSecret, ProviderCredential};
use citadel_metadata::{BookMetadata, MetadataClient, MetadataProvider, ProviderStatus};
use serde::Serialize;
use tauri::State;

use crate::account::LocalAccount;

const MAX_SECRET_CHARS: usize = 4096;

#[derive(Clone, Debug, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ProviderCredentialSummary {
    pub provider: MetadataProvider,
    pub display_name: String,
    pub account_name: Option<String>,
    pub created_at: i64,
    pub verified_at: Option<i64>,
    pub needs_reentry: bool,
}

fn summary_from_stored(
    credential: ProviderCredential,
) -> Result<ProviderCredentialSummary, String> {
    let provider = MetadataProvider::from_str(&credential.provider)?;
    Ok(ProviderCredentialSummary {
        provider,
        display_name: provider.display_name().into(),
        account_name: credential.label,
        created_at: credential.created_at,
        verified_at: credential.verified_at,
        needs_reentry: credential.needs_reentry,
    })
}

fn normalize_secret(api_key: &str) -> Result<String, String> {
    let secret = api_key.trim();
    let secret = match secret.split_once(char::is_whitespace) {
        Some((scheme, rest)) if scheme.eq_ignore_ascii_case("bearer") => rest.trim(),
        _ if secret.eq_ignore_ascii_case("bearer") => "",
        _ => secret,
    };
    if secret.is_empty() {
        return Err("Enter an API key".into());
    }
    if secret.chars().count() > MAX_SECRET_CHARS || secret.chars().any(char::is_control) {
        return Err("That doesn't look like an API key".into());
    }
    Ok(secret.to_string())
}

fn keyed_provider(provider: &str) -> Result<MetadataProvider, String> {
    let provider = MetadataProvider::from_str(provider)?;
    if !provider.requires_key() {
        return Err(format!(
            "{} doesn't use an API key",
            provider.display_name()
        ));
    }
    Ok(provider)
}

fn vault_key(
    provider: MetadataProvider,
    supplied: &str,
    account: &LocalAccount,
) -> Result<String, String> {
    let supplied = supplied.trim();
    if !provider.requires_key() || !supplied.is_empty() {
        return Ok(supplied.to_string());
    }
    let user = account.user()?;
    match account
        .store()
        .provider_credential_secret(account.vault().as_ref(), &user.id, provider.id())
        .map_err(|error| error.to_string())?
    {
        Some(CredentialSecret::Available(secret)) => Ok(secret),
        Some(CredentialSecret::NeedsReentry) => Err(format!(
            "Enter your {} API key again in Settings",
            provider.display_name()
        )),
        None => Err(format!(
            "Add your {} API key in Settings",
            provider.display_name()
        )),
    }
}

/// Hand a legacy key from `settings.json` to the local user's vault row,
/// after which the frontend clears the settings copy.
#[tauri::command]
#[specta::specta]
pub fn clb_cmd_import_legacy_provider_key(
    account: State<'_, LocalAccount>,
    provider: String,
    api_key: String,
) -> Result<(), String> {
    let provider = keyed_provider(&provider)?;
    #[cfg(debug_assertions)]
    if provider.id() == "hardcover" && crate::metadata::fake_hardcover_enabled() {
        return Ok(());
    }
    let secret = normalize_secret(&api_key)?;
    let user = account.user()?;
    account
        .store()
        .save_provider_credential(
            account.vault().as_ref(),
            &user.id,
            provider.id(),
            &secret,
            None,
        )
        .map(drop)
        .map_err(|error| error.to_string())
}

/// The local user's saved provider keys, described without their secrets.
#[tauri::command]
#[specta::specta]
pub fn clb_query_provider_credentials(
    account: State<'_, LocalAccount>,
) -> Result<Vec<ProviderCredentialSummary>, String> {
    let user = account.user()?;
    account
        .store()
        .provider_credentials(account.vault().as_ref(), &user.id)
        .map_err(|error| error.to_string())?
        .into_iter()
        .map(summary_from_stored)
        .collect()
}

/// Check a provider key with the provider, then save or replace it in the
/// local user's vault. The key is never logged or returned.
#[tauri::command]
#[specta::specta]
pub async fn clb_cmd_save_provider_credential(
    client: State<'_, Arc<MetadataClient>>,
    account: State<'_, LocalAccount>,
    provider: String,
    secret: String,
) -> Result<ProviderCredentialSummary, String> {
    let provider = keyed_provider(&provider)?;
    let secret = normalize_secret(&secret)?;
    let account_name = client
        .test(provider, Some(&secret))
        .await
        .map_err(|error| match error.kind {
            citadel_metadata::MetadataErrorKind::Unauthorized => {
                format!("{} didn't accept that API key", provider.display_name())
            }
            _ => error.message,
        })?;
    let user = account.user()?;
    let saved = account
        .store()
        .save_provider_credential(
            account.vault().as_ref(),
            &user.id,
            provider.id(),
            &secret,
            account_name.as_deref(),
        )
        .map_err(|error| error.to_string())?;
    summary_from_stored(saved)
}

/// Forget the local user's vault key for a provider. Returns whether one was
/// there to remove.
#[tauri::command]
#[specta::specta]
pub fn clb_cmd_delete_provider_credential(
    account: State<'_, LocalAccount>,
    provider: String,
) -> Result<bool, String> {
    let provider = MetadataProvider::from_str(&provider)?;
    let user = account.user()?;
    account
        .store()
        .delete_provider_credential(&user.id, provider.id())
        .map_err(|error| error.to_string())
}

/// Test that a provider is reachable / its credentials are valid.
#[tauri::command]
#[specta::specta]
pub async fn clb_cmd_test_metadata_provider(
    client: State<'_, Arc<MetadataClient>>,
    account: State<'_, LocalAccount>,
    provider: String,
    api_key: String,
) -> Result<ProviderStatus, String> {
    let provider = MetadataProvider::from_str(&provider)?;
    let api_key = vault_key(provider, &api_key, &account)?;

    Ok(match client.test(provider, Some(&api_key)).await {
        Ok(_) => ProviderStatus {
            provider,
            is_valid: true,
            message: "Connection successful".to_string(),
        },
        Err(error) => ProviderStatus {
            provider,
            is_valid: false,
            message: error.message,
        },
    })
}

/// Free-text search a provider. A clean "no results" is `Ok(vec![])`, not an error.
#[tauri::command]
#[specta::specta]
pub async fn clb_query_metadata_search(
    client: State<'_, Arc<MetadataClient>>,
    account: State<'_, LocalAccount>,
    provider: String,
    query: String,
    api_key: String,
) -> Result<Vec<BookMetadata>, String> {
    let provider = MetadataProvider::from_str(&provider)?;
    let api_key = vault_key(provider, &api_key, &account)?;
    Ok(client.search(provider, &query, Some(&api_key)).await?)
}

/// Look a provider up by ISBN. A clean "no match" is `Ok(vec![])`, not an error.
#[tauri::command]
#[specta::specta]
pub async fn clb_query_metadata_by_isbn(
    client: State<'_, Arc<MetadataClient>>,
    account: State<'_, LocalAccount>,
    provider: String,
    isbn: String,
    api_key: String,
) -> Result<Vec<BookMetadata>, String> {
    let provider = MetadataProvider::from_str(&provider)?;
    let api_key = vault_key(provider, &api_key, &account)?;
    Ok(client.by_isbn(provider, &isbn, Some(&api_key)).await?)
}

/// Fetch a chosen result's full-size cover ahead of applying it.
#[tauri::command]
#[specta::specta]
pub async fn clb_cmd_prefetch_metadata_cover(
    client: State<'_, Arc<MetadataClient>>,
    cover_id: String,
) -> Result<(), String> {
    Ok(client.prefetch_cover(&cover_id).await?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn provider_secrets_strip_bearer_and_reject_bad_input() {
        assert_eq!(normalize_secret("  abc ").unwrap(), "abc");
        assert_eq!(normalize_secret("Bearer abc").unwrap(), "abc");
        assert!(normalize_secret("Bearer ").is_err());
        assert!(normalize_secret("a\nb").is_err());
        assert!(normalize_secret(&"a".repeat(MAX_SECRET_CHARS + 1)).is_err());
    }

    #[test]
    fn metadata_lookups_fall_back_to_the_vault_when_no_key_is_supplied() {
        let directory = tempfile::tempdir().unwrap();
        let account = LocalAccount::open(directory.path()).unwrap();
        let user = account.user().unwrap();
        account
            .store()
            .save_provider_credential(
                account.vault().as_ref(),
                &user.id,
                "hardcover",
                "vault-key",
                None,
            )
            .unwrap();
        assert_eq!(
            vault_key(MetadataProvider::Hardcover, "", &account).unwrap(),
            "vault-key"
        );
        assert_eq!(
            vault_key(MetadataProvider::Hardcover, " supplied ", &account).unwrap(),
            "supplied"
        );
        assert_eq!(
            vault_key(MetadataProvider::OpenLibrary, "", &account).unwrap(),
            ""
        );
    }
}
