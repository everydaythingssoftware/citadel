//! Platform-agnostic core for Citadel.
//!
//! Owns the frontend-facing DTOs ([`LibraryBook`], [`LibraryAuthor`],
//! [`LocalOrRemoteUrl`], the file list) and the conversion from a `libcalibre`
//! [`Book`](libcalibre::Book) into them. None of this depends on
//! Tauri. Shared queries and mutations live in [`library::LibraryService`], with
//! serializable inputs in [`contracts`] and transport-independent [`error`] codes.
//! Every write names the [`Actor`] it is performed for. [`store`] owns
//! `citadel.db`: users, sessions, the library registry and grants. [`staging`]
//! reads book files for review before they are added.
//! The cover/file URL scheme is injected through [`BookUrlBuilder`]: desktop
//! supplies [`AssetUrlBuilder`] and the server supplies [`HttpUrlBuilder`].

mod actor;
mod author;
mod book;
mod url;
mod words;

pub use actor::Actor;
pub use author::LibraryAuthor;
pub use book::{
    BookFile, Identifier, LibraryBook, LocalFile, LocalOrRemote, LocalOrRemoteUrl, RemoteFile,
};
pub use cover_colors::{CoverColors, CoverPalette, PaletteColor};
pub use url::{path_to_asset_url, AssetUrlBuilder, BookUrlBuilder, HttpUrlBuilder};

pub mod contracts;
pub mod cover_colors;
pub mod error;
pub mod filter_values;
pub mod genres;
pub mod http;
pub mod languages;
pub mod library;
pub mod password;
pub mod pdf_cover;
pub mod shelves;
pub mod sources;
pub mod staging;
pub mod store;
pub mod vault;
mod view;
