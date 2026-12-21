//! Desktop application settings stored in `citadel.db`.
//!
//! Settings are JSON values keyed by their frontend `SettingsSchema` key,
//! stored in the existing `properties` table under a `settings.` prefix so they
//! share the database's migrations, backups and locking.
use diesel::prelude::*;

use super::{schema::properties, CitadelStore, Result};

const SETTING_PREFIX: &str = "settings.";

fn property_key(key: &str) -> String {
    format!("{SETTING_PREFIX}{key}")
}

impl CitadelStore {
    /// One setting's stored JSON, if it has been written.
    pub fn setting(&self, key: &str) -> Result<Option<String>> {
        Ok(properties::table
            .filter(properties::key.eq(property_key(key)))
            .select(properties::value)
            .first::<String>(&mut *self.connection())
            .optional()?)
    }

    /// Whether any setting has been written to this database.
    pub fn has_settings(&self) -> Result<bool> {
        Ok(diesel::select(diesel::dsl::exists(
            properties::table.filter(properties::key.like(format!("{SETTING_PREFIX}%"))),
        ))
        .get_result(&mut *self.connection())?)
    }

    /// Stores one setting's JSON value, replacing any earlier value.
    pub fn set_setting(&self, key: &str, value: &str) -> Result<()> {
        diesel::replace_into(properties::table)
            .values((
                properties::key.eq(property_key(key)),
                properties::value.eq(value),
            ))
            .execute(&mut *self.connection())?;
        Ok(())
    }

    /// Stores a batch of settings atomically, as happens when migrating a
    /// legacy `settings.json`.
    pub fn set_settings(&self, entries: &[(String, String)]) -> Result<()> {
        if entries.is_empty() {
            return Ok(());
        }
        let mut connection = self.connection();
        connection.immediate_transaction(|connection| {
            for (key, value) in entries {
                diesel::replace_into(properties::table)
                    .values((
                        properties::key.eq(property_key(key)),
                        properties::value.eq(value),
                    ))
                    .execute(connection)?;
            }
            Ok(())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::super::test_support::store;

    #[test]
    fn settings_round_trip_and_survive_reopen() {
        let (directory, store, _) = store();
        assert!(!store.has_settings().unwrap());
        assert_eq!(store.setting("theme").unwrap(), None);

        store.set_setting("theme", "\"dark\"").unwrap();
        store.set_setting("theme", "\"light\"").unwrap();
        assert!(store.has_settings().unwrap());
        assert_eq!(
            store.setting("theme").unwrap().as_deref(),
            Some("\"light\"")
        );
        assert_eq!(store.setting("other").unwrap(), None);

        store
            .set_settings(&[
                ("sharing".into(), r#"{"port":9028}"#.into()),
                ("startFullscreen".into(), "true".into()),
            ])
            .unwrap();

        drop(store);
        let reopened =
            crate::store::CitadelStore::open(&directory.path().join("citadel.db")).unwrap();
        assert_eq!(
            reopened.setting("sharing").unwrap().as_deref(),
            Some(r#"{"port":9028}"#)
        );
        assert_eq!(
            reopened.setting("startFullscreen").unwrap().as_deref(),
            Some("true")
        );
    }
}
