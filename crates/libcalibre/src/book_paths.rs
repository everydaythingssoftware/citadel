//! Calibre book folder paths: `books.path` is a `/`-separated relative path
//! on every platform.

use diesel::sql_types::Integer;
use diesel::{sql_query, QueryableByName, RunQueryDsl, SqliteConnection};

use crate::CalibreError;

#[derive(QueryableByName)]
struct ExistsRow {
    #[diesel(sql_type = Integer)]
    present: i32,
}

/// Joins non-empty sanitised folder components with `/` for `books.path`.
pub(crate) fn calibre_relative_path(parts: &[&str]) -> String {
    parts
        .iter()
        .copied()
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("/")
}

/// Whether `books.path` still has legacy Windows `\` separators.
pub(crate) fn has_legacy_book_paths(conn: &mut SqliteConnection) -> Result<bool, CalibreError> {
    Ok(
        sql_query("SELECT EXISTS(SELECT 1 FROM books WHERE instr(path, '\\') > 0) AS present")
            .get_result::<ExistsRow>(conn)?
            .present
            != 0,
    )
}

/// Rewrites legacy `\` separators in `books.path` to `/`.
/// Kept permanently: backups and copied libraries can still carry them.
pub(crate) fn migrate_legacy_book_paths(
    conn: &mut SqliteConnection,
) -> Result<usize, CalibreError> {
    Ok(
        sql_query("UPDATE books SET path = replace(path, '\\', '/') WHERE instr(path, '\\') > 0")
            .execute(conn)?,
    )
}

#[cfg(test)]
mod tests {
    use super::calibre_relative_path;

    #[test]
    fn joins_components_with_forward_slashes() {
        assert_eq!(
            calibre_relative_path(&["Ursula K. Le Guin", "The Dispossessed (42)"]),
            "Ursula K. Le Guin/The Dispossessed (42)"
        );
    }

    #[test]
    fn skips_empty_components() {
        assert_eq!(calibre_relative_path(&["", "Book (1)"]), "Book (1)");
    }
}
