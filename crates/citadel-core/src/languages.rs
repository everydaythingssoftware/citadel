//! The English names the app shows for the language codes Calibre stores
//! (ISO 639-2/3, e.g. `fra`), so the server can search and label languages
//! as the app names them. The frontend's `src/lib/languages.ts` holds the
//! same curated table; a test keeps the two in step.

/// `(code, English name)`, in the frontend's suggestion order.
pub const LANGUAGES: [(&str, &str); 26] = [
    ("eng", "English"),
    ("spa", "Spanish"),
    ("fra", "French"),
    ("deu", "German"),
    ("ita", "Italian"),
    ("por", "Portuguese"),
    ("nld", "Dutch"),
    ("rus", "Russian"),
    ("pol", "Polish"),
    ("swe", "Swedish"),
    ("nor", "Norwegian"),
    ("dan", "Danish"),
    ("fin", "Finnish"),
    ("ces", "Czech"),
    ("ell", "Greek"),
    ("tur", "Turkish"),
    ("ara", "Arabic"),
    ("heb", "Hebrew"),
    ("hin", "Hindi"),
    ("jpn", "Japanese"),
    ("kor", "Korean"),
    ("zho", "Chinese"),
    ("ukr", "Ukrainian"),
    ("ron", "Romanian"),
    ("hun", "Hungarian"),
    ("lat", "Latin"),
];

/// The name the app shows for a stored code: the English name of a known
/// code, else the code in upper case, as `languageNameForCode` gives it.
pub fn name_for_code(code: &str) -> String {
    let code = code.trim();
    LANGUAGES
        .iter()
        .find(|(known, _)| known.eq_ignore_ascii_case(code))
        .map(|(_, name)| (*name).to_string())
        .unwrap_or_else(|| code.to_uppercase())
}
