export interface paths {
    "/api/health": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description How each part of the server is doing. 200 while it can serve, 503 when it can't. Answers at any address; the reasons are for signed-in administrators only. Without a session cookie the answer is at most two seconds old and is served even while the server is busy. */
        get: operations["getHealth"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/account/provider-credentials": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description The signed-in user's saved provider keys. Keys themselves are never returned. */
        get: operations["listProviderCredentials"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/account/provider-credentials/{provider}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** @description Check a provider key with the provider, then save it for the signed-in user, replacing any earlier key. */
        put: operations["saveProviderCredential"];
        post?: never;
        /** @description Forget the signed-in user's key for a provider. */
        delete: operations["deleteProviderCredential"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/authors": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listAuthors"];
        put?: never;
        /** @description Add authors. A name already in the library (ignoring case) isn't added again; its existing author comes back instead. Names can't be blank. */
        post: operations["createAuthors"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/authors/{author_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** @description Delete an author with no books. Deleting an author that doesn't exist succeeds: it's already gone. */
        delete: operations["deleteAuthor"];
        options?: never;
        head?: never;
        /** @description Change an author's name, sortable name or link. Fields left out (or null) stay as they are. A name can't be blank or another author's (409). */
        patch: operations["updateAuthor"];
        trace?: never;
    };
    "/api/v0/books/delete": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Permanently delete books and their files; this can't be undone. Nothing is deleted if any ID is unknown. Folders that could not be removed are listed, relative to the library, in folder_failures. */
        post: operations["deleteBooks"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/books/facets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Count the books a query matches by read state, series, language, format, tag and author. Each count leaves out the query's own filter on that dimension. Sort, limit and offset are ignored. */
        post: operations["queryBookFacets"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/books/filter-fields": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description The filter fields with at least one value among the books a query keeps, each scoped as listFilterValues scopes it, in the Filter menu's order. Sort, limit and offset are ignored. */
        post: operations["listFilterFields"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/books/filter-values": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description The values of one filter field (authors, series, tags, publishers, languages or formats) that the books a query keeps have, for the Filter menu. A field whose values combine by any of leaves its own included values out of the scope, so it can widen; one combining by all of keeps them. An optional search keeps values whose name contains it, best matches first. HTTP requires a limit between 1 and 1000. Sort, limit and offset of the book query are ignored. */
        post: operations["listFilterValues"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/books/matches": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Books the library may already hold for a book about to be added, strongest match first (at most five): the same ISBN, the same title with an author in common, or the same title where one has no author. Matches only inform; adding is never refused. */
        post: operations["findBookMatches"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/books/query": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Query the configured library. HTTP requires an explicit limit between 0 and 200; zero returns only the total. No arbitrary library paths are accepted. */
        post: operations["queryBooks"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/books/{book_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getBook"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** @description Change a book's metadata. Fields left out (or null) stay as they are; `timestamp` is ignored. The title can't be blank, and every ID in `author_id_list` must be an existing author. */
        patch: operations["updateBook"];
        trace?: never;
    };
    "/api/v0/books/{book_id}/cover": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getBookCover"];
        /** @description Set a book's cover from an uploaded image. The image is decoded within limits and stored re-encoded as JPEG. */
        put: operations["setBookCoverFromFile"];
        /** @description Set a book's cover from a metadata result. The server fetches the full-size image from the provider; clients never send a URL. 410 when the cover ID has expired. */
        post: operations["setBookCoverFromMetadata"];
        delete?: never;
        options?: never;
        head: operations["getBookCoverHead"];
        patch?: never;
        trace?: never;
    };
    "/api/v0/books/{book_id}/custom-values": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getCustomValues"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/books/{book_id}/custom-values/{column_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["setCustomValue"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/books/{book_id}/files/{format}/{filename}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["downloadBookFile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head: operations["downloadBookFileHead"];
        patch?: never;
        trace?: never;
    };
    "/api/v0/books/{book_id}/genres": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Add genres to the ones a book already has. The library's genre column is created the first time any book gets one. */
        post: operations["addBookGenres"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/books/{book_id}/identifiers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Add an identifier (such as an ISBN) to a book, or replace one of its identifiers. A book has at most one identifier of each type (ignoring case), so adding a second is refused with 409. */
        post: operations["upsertBookIdentifier"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/books/{book_id}/identifiers/{identifier_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["deleteBookIdentifier"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/books/{book_id}/thumbnail": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getCoverThumbnail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/covers/thumbnails": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Cached thumbnails only. The bounded in-memory index is rebuilt on demand after a restart. */
        get: operations["listCoverThumbnails"];
        put?: never;
        post: operations["ensureCoverThumbnails"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/custom-columns": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listCustomColumns"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/library": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getLibrary"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/metadata/covers/{cover_id}/prefetch": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Start fetching a chosen cover at full size so applying it is quick. */
        post: operations["prefetchMetadataCover"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/metadata/covers/{cover_id}/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description A small JPEG of a result's cover, fetched by the server from the provider. 410 when the ID has expired; search again. */
        get: operations["previewMetadataCover"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/metadata/isbn/{isbn}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Look one provider up by ISBN. No match is an empty list, not an error. */
        get: operations["lookUpMetadataByIsbn"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/metadata/providers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Metadata providers and whether the signed-in user can use each. Keyless providers are always available. */
        get: operations["listMetadataProviders"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/metadata/providers/{provider}/test": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Check that the server can reach a provider, with the user's own key when it needs one. */
        post: operations["testMetadataProvider"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/metadata/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Free-text search one provider. No results is an empty list, not an error. Answers are cached briefly; uncached lookups count against a per-user rate limit. */
        get: operations["searchMetadata"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/publishers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listPublishers"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/series": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listSeries"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/server/addresses": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description The public URLs browsers may reach Citadel at, where they are set, and the address this request used. Read-only: only the server's configuration sets them, and with none Citadel answers at any address. Administrators only. */
        get: operations["getServerAddresses"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/server/update": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Which Citadel this server runs, and for administrators whether a newer release is out. The server asks GitHub once a day. */
        get: operations["getServerUpdate"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/session": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description The signed-in user, or 401 when the browser has no valid session. */
        get: operations["getSession"];
        put?: never;
        /** @description Sign in with a Citadel username and password. Sets an HttpOnly session cookie. */
        post: operations["signIn"];
        /** @description End this browser's session and clear its cookie. */
        delete: operations["signOut"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/setup": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Whether an administrator exists and a library is set up. Public, so the sign-in page knows which form to show. */
        get: operations["getSetupStatus"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/setup/administrator": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Create the first administrator with the setup code the server printed, and sign them in. Refused once an administrator exists. */
        post: operations["createAdministrator"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/setup/directories": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Subfolders of a server folder (dotfolders hidden), one level at a time, for choosing a library location. Administrators only. */
        get: operations["listDirectories"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/setup/library": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description The served library, if one was chosen, and where the directory browser starts. Administrators only. */
        get: operations["getLibrarySetup"];
        put?: never;
        /** @description Create a new library or adopt an existing one at a server path, register it, grant the administrator access and start serving it. 409 while a library is already served. Administrators only. */
        post: operations["chooseLibrary"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/setup/library/inspect": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description What is at an absolute server path: a library (with its size and schema version), an empty folder, something else, or a reason it can't be used. Administrators only. */
        post: operations["inspectPath"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/setup/library/reopen": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Try the registered library's folder again after it was unreachable. Administrators only. */
        post: operations["reopenLibrary"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/setup/library/upgrade": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Bring the served library to Calibre's current database format, after backing its database up beside it. Administrators only. */
        post: operations["upgradeLibrary"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/shelves": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description The signed-in user's shelves for the served library, in sidebar order. */
        get: operations["listShelves"];
        put?: never;
        /** @description Create a shelf for the signed-in user in the served library. Names are unique per user and library, ignoring case. */
        post: operations["createShelf"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/shelves/by-book/{book_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description The signed-in user's shelves holding a book, with the source feed that matched it when one did. */
        get: operations["listBookShelves"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/shelves/default": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Create the default shelf for the signed-in user in the served library once. Returns it when created, or null when shelves already exist or the default was settled. */
        post: operations["ensureDefaultShelf"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/shelves/order": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** @description Rewrite the sidebar order of the signed-in user's shelves in the served library. */
        put: operations["reorderShelves"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/shelves/{shelf_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** @description Replace a shelf's name, rules, scalar settings and hand-picked members atomically. */
        put: operations["updateShelf"];
        post?: never;
        /** @description Delete one of the signed-in user's shelves. Books in the library are untouched. */
        delete: operations["deleteShelf"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/shelves/{shelf_id}/name": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** @description Rename one of the signed-in user's shelves. */
        put: operations["renameShelf"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/shelves/{shelf_id}/sources": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description The signed-in reader's sources on a shelf, with snapshot state and unmatched entries. */
        get: operations["listShelfSources"];
        put?: never;
        /** @description Attach one of the reader's source feeds to a shelf, creating or refreshing its snapshot and matching it to the shelf's library. */
        post: operations["addShelfSource"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/shelves/{shelf_id}/sources/copy": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Link a shelf to every source feed another of the reader's shelves uses, in the same order, reusing their snapshots. Fetches nothing. */
        post: operations["copyShelfSources"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/shelves/{shelf_id}/sources/{source}/{feed_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** @description Detach a source feed from a shelf without touching the library or other shelves. */
        delete: operations["removeShelfSource"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/sources/connections": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description The signed-in reader's connected sources that can feed shelves. */
        get: operations["listSourceConnections"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/sources/{source}/feeds": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description List the feeds one connected source offers the signed-in reader. */
        get: operations["listSourceFeeds"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/sources/{source}/feeds/{feed_id}/prepare": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Ensure a feed snapshot is fresh, match it against the served library and report its state without linking it to a shelf. */
        post: operations["prepareSourceFeed"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/sources/{source}/feeds/{feed_id}/refresh": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Refresh one feed snapshot now. Capped per reader and source; over the cap answers 429 with Retry-After. */
        post: operations["refreshShelfSource"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/tags": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listTags"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/uploads": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listUploads"];
        put?: never;
        post: operations["createUpload"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/uploads/{upload_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getUpload"];
        put?: never;
        post?: never;
        delete: operations["cancelUpload"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/uploads/{upload_id}/commit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description Add a finished upload, and the uploads named in `also`, to the library: as one new book with the reviewed metadata, or (with `addTo` an existing book) as further formats of that book, replacing any it has. All are added or none. A possible duplicate is never refused. */
        post: operations["commitUpload"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/uploads/{upload_id}/content": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["sendUploadChunk"];
        trace?: never;
    };
    "/api/v0/uploads/{upload_id}/cover": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getUploadCover"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/version": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description Which Citadel this server is. Public. */
        get: operations["getServerVersion"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/views/books": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description One batched book view: a sorted page of books plus only the requested sidecars (facets, base total, base facets, filter fields). Pass the previous response's next_cursor with empty include to scroll sequentially, or offset for random jumps; a cursor whose query hash does not match is rejected with 400. HTTP requires an explicit limit between 0 and 200. */
        post: operations["queryBookView"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v0/views/subjects": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description A batched listing of subject values (authors, series, tags, publishers) with their book counts. Choose one kind or omit kind for all four in one response. */
        post: operations["querySubjectView"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        AddGenres: {
            genres: string[];
        };
        /** @description Where reviewed files go. */
        AddTo: {
            /** @enum {string} */
            kind: "newBook";
        } | {
            bookId: string;
            /** @enum {string} */
            kind: "existingBook";
        };
        ApplyCover: {
            /** @description A `cover_id` from a metadata result. */
            coverId: string;
        };
        AuthorUpdate: {
            external_url?: string | null;
            full_name?: string | null;
            sortable_name?: string | null;
        };
        /** @description A book about to be added, to look for in the library. */
        BookCandidate: {
            authorNames?: string[];
            /**
             * @description As typed or read from the file: an ISBN-10 or ISBN-13, with or
             *     without hyphens or a `urn:isbn:` prefix. Anything else is ignored.
             */
            identifier?: string | null;
            /** @description Any ISO 639 code (`en`, `eng`, `en-US`). */
            language?: string | null;
            title: string;
        };
        /** @description One book's value for one custom column. */
        BookCustomValue: {
            /** Format: int32 */
            column_id: number;
            value: components["schemas"]["CustomValueDto"];
        };
        BookFile: {
            Local: components["schemas"]["LocalFile"];
        } | {
            Remote: components["schemas"]["RemoteFile"];
        };
        /**
         * @description A value list of `LibraryBookQuery`, named in its `match_any`.
         * @enum {string}
         */
        BookListField: "Authors" | "Series" | "Tags" | "Publishers" | "Languages" | "Formats";
        /** @description A book in the library that may be the one being added. */
        BookMatch: {
            /** @description When it was added, as an RFC 3339 UTC date-time. */
            added: string | null;
            authorNames: string[];
            coverUrl: string | null;
            /** @description The formats it has, uppercase (`EPUB`, `PDF`). */
            formats: string[];
            /** @description The library book's ID. */
            id: string;
            /** @description Its ISBN as stored. */
            isbn: string | null;
            reason: components["schemas"]["MatchReason"];
            title: string;
        };
        /**
         * @description A book record from a provider. Providers return these fully populated from a
         *     single search call — there is no separate resolve step, so the cover-less
         *     MARC sources' subjects/publisher/language survive into the applied record.
         */
        BookMetadata: {
            authors: string[];
            /**
             * @description Opaque ID for this result's cover, for previews and applying it.
             *     Expires an hour after the result was last returned.
             */
            cover_id: string | null;
            description: string | null;
            /**
             * @description Explicit provider genre/form terms. Subject headings are never placed
             *     here merely because they look genre-like.
             */
            genre_candidates: components["schemas"]["GenreCandidate"][];
            identifier_label: string;
            isbn: string | null;
            /** @description MARC 3-letter language code. Parsed now; applied once CDL-2 lands. */
            language_code: string | null;
            provider: components["schemas"]["MetadataProvider"];
            /**
             * @description Provider-native id: hardcover id (stringified), LCCN, DNB control
             *     number, or Open Library OLID.
             */
            provider_id: string;
            publisher: string | null;
            /** Format: int32 */
            release_year: number | null;
            /** @description Hardcover deep-link slug; `None` for other providers. */
            slug: string | null;
            /** @description Subject headings, mapped to tag suggestions on the frontend. */
            subjects: string[];
            subtitle: string | null;
            title: string;
        };
        /**
         * @description Where a book stands in a series. `FirstInSeries` is book one: a series
         *     index of 1, so a prequel numbered 0 or 0.5 is not the start.
         * @enum {string}
         */
        BookSequence: "FirstInSeries" | "InSeries" | "Standalone";
        /** @description A shelf holding a book, and the source feed that put it there if any. */
        BookShelfPlacement: {
            /** Format: int32 */
            position: number;
            shelfId: string;
            shelfName: string;
            source: components["schemas"]["BookShelfSource"] | null;
        };
        /** @description A source feed that matched a book on a shelf, for the book drawer's line. */
        BookShelfSource: {
            entryTitle: string;
            entryWebUrl: string | null;
            feedId: string;
            feedName: string;
            feedWebUrl: string | null;
            source: components["schemas"]["SourceId"];
        };
        /** @enum {string} */
        BookSortOrder: "TitleAsc" | "TitleDesc" | "AuthorAsc" | "AuthorDesc" | "AddedDesc" | "AddedAsc" | "PublishedDesc" | "PublishedAsc";
        BookUpdate: {
            author_id_list?: string[] | null;
            description?: string | null;
            is_read?: boolean | null;
            /**
             * @description Language codes to write through to `books_languages_link` (canonicalized
             *     to Calibre's ISO 639-2/3 form). An empty list clears the book's
             *     languages; `None` leaves them unchanged.
             */
            language_list?: string[] | null;
            /** Format: date-time */
            publication_date?: string | null;
            /**
             * @description An empty (or whitespace) name unlinks the book from its series;
             *     `None` leaves it unchanged.
             */
            series?: string | null;
            /** Format: float */
            series_index?: number | null;
            tag_list?: string[] | null;
            /** Format: date-time */
            timestamp?: string | null;
            title?: string | null;
        };
        /**
         * @description Opt-in sidecar sections of a [`BookViewQuery`]. Empty means books, total
         *     and next_cursor only.
         * @enum {string}
         */
        BookViewInclude: "Facets" | "BaseTotal" | "BaseFacets" | "FilterFields" | "Thumbnails";
        /**
         * @description The request of `POST /api/v0/views/books` and `clb_query_book_view`:
         *     one filtered, sorted page of books plus opt-in sidecars.
         */
        BookViewQuery: {
            base_query?: components["schemas"]["LibraryBookQuery"] | null;
            /**
             * @description A stateless base64url keyset cursor from a previous response's
             *     `next_cursor`. When present it takes precedence over `query.offset`.
             */
            cursor?: string | null;
            /**
             * @description Sidecar sections to compute; empty returns books, total and
             *     `next_cursor` only.
             */
            include?: components["schemas"]["BookViewInclude"][];
            /**
             * @description The effective filter, sort, limit and offset of the view. A shelf or
             *     place baseline is represented the same way as everywhere else in the
             *     query model: its filters are in the query (or its `narrow`) while
             *     temporary filters narrow it.
             */
            query: components["schemas"]["LibraryBookQuery"];
        };
        /** @description One batched book view response, shared by HTTP and desktop IPC. */
        BookViewResponse: {
            base_facets?: components["schemas"]["LibraryBookFacets"] | null;
            /** @description The baseline's total, when `BaseTotal` was requested with `base_query`. */
            base_total?: number | null;
            facets?: components["schemas"]["LibraryBookFacets"] | null;
            /**
             * @description Filter fields with values in the effective query, when `FilterFields`
             *     was requested.
             */
            filter_fields?: components["schemas"]["BookListField"][] | null;
            items: components["schemas"]["LibraryBook"][];
            /** @description Opaque cursor for the next sorted page, when another page exists. */
            next_cursor?: string | null;
            /** @description Books matching the effective query, ignoring limit, offset and cursor. */
            total: number;
        };
        /** @enum {string} */
        Capability: "metadataLookup" | "covers" | "shelfFeeds";
        ChooseLibrary: {
            mode: components["schemas"]["SetupMode"];
            /** @description Display name; the folder's name when omitted. */
            name?: string | null;
            path: string;
            /**
             * @description Adopt only: serve the library without changing it, for libraries
             *     still managed in Calibre elsewhere. Adding, editing and upgrading are
             *     off.
             */
            readOnly?: boolean;
            /**
             * @description Adopt only: bring an older library to Calibre's current format first.
             *     A backup is kept beside its database.
             */
            upgrade?: boolean;
        };
        /** @description The metadata the user reviewed, to add the upload to the library with. */
        CommitUpload: {
            addTo?: components["schemas"]["AddTo"];
            /**
             * @description More staged files that join this one as further formats of the same
             *     book. All are added together, or none.
             */
            also?: string[];
            authorNames?: string[];
            /**
             * @description Stored as the book's ISBN when it is one (`urn:isbn:` and `ISBN:`
             *     prefixes are accepted); other identifiers are ignored.
             */
            identifier?: string | null;
            language?: string | null;
            /** Format: date */
            publicationDate?: string | null;
            publisher?: string | null;
            tags?: string[];
            /** @description Required for a new book. */
            title?: string;
        };
        /** @description What a cover looks like before it loads. */
        CoverColors: {
            palette: components["schemas"]["CoverPalette"] | null;
            /** @description The cover's ThumbHash, base64 (standard, padded). */
            thumbhash: string;
        };
        /** @description A cover's main colour and, when it has one, a second distinct colour. */
        CoverPalette: {
            dominant: components["schemas"]["PaletteColor"];
            secondary: components["schemas"]["PaletteColor"] | null;
        };
        CoverThumbnail: {
            book_id: string;
            cover_colors: components["schemas"]["CoverColors"] | null;
            /** Format: int32 */
            height: number;
            url: string;
            /** Format: int32 */
            width: number;
        };
        CreateAdministrator: {
            password: string;
            /** @description The code from the server's console, such as `K7QD-M2XV-H9RW`. */
            setupCode: string;
            username: string;
        };
        CreateAuthors: {
            authors: components["schemas"]["NewAuthor"][];
        };
        CreateUpload: {
            /** @description The file's name, which decides its format by extension. */
            fileName: string;
            /**
             * Format: int64
             * @description The file's total size in bytes.
             */
            size: number;
        };
        /** @description A custom column definition, as exposed to the frontend. */
        CustomColumnDef: {
            /** Format: int32 */
            column_id: number;
            /** @description Raw Calibre datatype string, e.g. `bool`, `text`, `enumeration`. */
            datatype: string;
            editable: boolean;
            /** @description Allowed values for enumeration columns. Empty for other datatypes. */
            enum_values: string[];
            is_multiple: boolean;
            /** @description Lookup name, e.g. `read` (Calibre exposes it as `#read`). */
            label: string;
            /** @description Human-readable heading, e.g. `Read`. */
            name: string;
            /** @description Whether reading and writing values of this column is supported. */
            supported: boolean;
        };
        /**
         * @description A custom-column value crossing the application boundary.
         *
         *     Mirrors `libcalibre::CustomValue`, except datetimes travel as RFC3339
         *     strings and integers as `i32` (specta cannot export `i64` without bigint
         *     support).
         */
        CustomValueDto: {
            Bool: boolean;
        } | {
            /** Format: int32 */
            Int: number;
        } | {
            /** Format: double */
            Float: number;
        } | {
            Text: string;
        } | {
            TextMultiple: string[];
        } | {
            /** @description RFC3339 datetime string, e.g. `2024-01-15T10:30:00+00:00`. */
            Datetime: string;
        } | {
            Enumeration: string;
        };
        /**
         * @description Result of deleting books. The books are gone from the library either way;
         *     `folder_failures` lists folders, relative to the library, that could not
         *     be removed, each with its error.
         */
        DeleteBooksOutcome: {
            /** Format: int32 */
            deleted: number;
            folder_failures: string[];
        };
        DeleteBooksRequest: {
            book_ids: string[];
        };
        DirectoryEntry: {
            isLibrary: boolean;
            name: string;
            path: string;
        };
        DirectoryListing: {
            entries: components["schemas"]["DirectoryEntry"][];
            parent: string | null;
            path: string;
        };
        FacetAuthor: {
            /** Format: int32 */
            count: number;
            /** @description The same form as `LibraryBookQuery.author_ids`. */
            id: string;
            name: string;
        };
        FacetEntity: {
            /** Format: int32 */
            count: number;
            /** Format: int32 */
            id: number;
            name: string;
        };
        FacetValue: {
            /** Format: int32 */
            count: number;
            value: string;
        };
        Feed: {
            /** Format: int32 */
            entryCount: number | null;
            id: string;
            kind: components["schemas"]["FeedKind"];
            name: string;
            updatedAt: string | null;
            webUrl: string | null;
        };
        FeedKind: {
            readingStatus: components["schemas"]["ReadingStatus"];
        } | "list";
        /** @description One condition of a filter expression. */
        FilterCondition: {
            /** @enum {string} */
            field: "List";
            list: components["schemas"]["BookListField"];
            /** @description The "None" value is one of them. */
            none?: boolean;
            operator: components["schemas"]["ListOperator"];
            values?: components["schemas"]["FilterValueId"][];
        } | {
            /** @enum {string} */
            field: "ReadState";
            state: components["schemas"]["ReadState"];
        } | {
            /** @enum {string} */
            field: "Sequence";
            sequence: components["schemas"]["BookSequence"];
        };
        /** @description A filter expression: a top-level match and its conditions and groups. */
        FilterExpression: {
            items?: components["schemas"]["FilterItem"][];
            match: components["schemas"]["FilterMatch"];
        };
        /**
         * @description A group of conditions combining by its own match. One level today:
         *     Citadel rejects a group inside a group.
         */
        FilterGroup: {
            items: components["schemas"]["FilterItem"][];
            match: components["schemas"]["FilterMatch"];
        };
        /** @description One item of a filter expression: a condition or a group of conditions. */
        FilterItem: (components["schemas"]["FilterCondition"] & {
            /** @enum {string} */
            kind: "Condition";
        }) | (components["schemas"]["FilterGroup"] & {
            /** @enum {string} */
            kind: "Group";
        });
        /**
         * @description How a filter expression's items combine: all of them, or any one.
         * @enum {string}
         */
        FilterMatch: "All" | "Any";
        /**
         * @description Where the condition a value list is for sits in `query.rules`: the
         *     top-level item index, then, when that item is a group, the condition
         *     index inside it.
         */
        FilterPath: {
            condition?: number | null;
            item: number;
        };
        FilterValue: {
            /**
             * @description The author's, series', tag's or publisher's name; the language's
             *     English name (its code in upper case when the app doesn't know it);
             *     the format.
             */
            name: string;
            value: components["schemas"]["FilterValueId"];
        };
        /**
         * @description A value of a filter field, as `LibraryBookQuery`'s lists take it: an
         *     author's id as text, a series', tag's or publisher's id as a number, a
         *     language code or an upper-case format as text.
         */
        FilterValueId: number | string;
        /**
         * @description Values in the field's order: authors, series and publishers by sort
         *     name, tags by name, languages by name, formats by format.
         */
        FilterValuePage: {
            /**
             * @description A book in the field's scope has no value in it, so "none" (the
             *     field in `empty_fields`) would keep books. The scope is the values'
             *     scope, whatever the search; for authors, normally false.
             */
            has_empty?: boolean;
            /** @description More values match than the limit let through. */
            more: boolean;
            values: components["schemas"]["FilterValue"][];
        };
        /**
         * @description Which values of `field` the books `query` keeps have.
         *
         *     A field whose values combine by any of (named in `query.match_any`)
         *     leaves its own included values out of the scope, so its other values
         *     can widen the choice; one combining by all of keeps them, so only values
         *     that occur with them are listed. Left-out values always stay left out.
         *     With `query.narrow`, that rule applies to the narrowing filters, where
         *     values are chosen; the rest of the query stays whole.
         *     Sort, limit and offset of `query` are ignored.
         */
        FilterValuesQuery: {
            at?: components["schemas"]["FilterPath"] | null;
            field: components["schemas"]["BookListField"];
            /**
             * Format: int32
             * @description At most this many values. `None` lists them all.
             */
            limit?: number | null;
            query: components["schemas"]["LibraryBookQuery"];
            /**
             * @description Keeps the values whose name contains it, ignoring case: those
             *     starting with it first, then those with a word starting with it. A
             *     language matches by its name or its code.
             */
            search?: string | null;
        };
        /**
         * @description Libraries already in the folders mounted for them, and empty mounted
         *     folders a new library could start in.
         */
        FoundLibraries: {
            createIn: components["schemas"]["Inspection"][];
            /** @description One per Calibre library, however many paths reach it. */
            libraries: components["schemas"]["Inspection"][];
        };
        GenreCandidate: {
            name: string;
            /**
             * @description Stable provider field identity, such as `hardcover:genre` or
             *     `marc:655`.
             */
            source: string;
            /** @description Provider vocabulary or thesaurus when one is declared. */
            vocabulary: string | null;
        };
        Health: {
            checks: components["schemas"]["HealthCheck"][];
            /** @description The worst of the checks. */
            status: components["schemas"]["HealthStatus"];
        };
        HealthCheck: {
            /** @description What is wrong or how it stands. Administrators only. */
            detail: string | null;
            /**
             * @description `database`, `providerKeys`, `library`, `webApp`, `opds`, `metadata`,
             *     `pdfCovers`, `stateDisk` or `libraryDisk`.
             */
            name: string;
            status: components["schemas"]["HealthStatus"];
        };
        /** @enum {string} */
        HealthStatus: "ok" | "degraded" | "failing";
        /** @description Book identifiers, such as ISBN, DOI, Google Books ID, etc. */
        Identifier: {
            /** Format: int32 */
            id: number;
            label: string;
            value: string;
        };
        InspectPath: {
            /** @description An absolute path on the server. */
            path: string;
        };
        InspectedLibrary: {
            /** Format: int64 */
            authorCount: number;
            /** Format: int64 */
            bookCount: number;
            /** @description Why not, when it can't, and how to fix it. */
            readOnlyReason: string | null;
            /** Format: int32 */
            schemaVersion: number;
            /**
             * @description False when the schema is older than this server opens; `message` says
             *     what to do.
             */
            supported: boolean;
            upgradeAvailable: boolean;
            /** @description The server can change it: add, edit and upgrade. */
            writable: boolean;
        };
        Inspection: {
            library: components["schemas"]["InspectedLibrary"] | null;
            /** @description Why the path can't be used as asked, when it can't. */
            message: string | null;
            /** @description The folder's own name, the default display name for a library here. */
            name: string;
            /** @description The path as the server resolved it. */
            path: string;
            status: components["schemas"]["InspectionStatus"];
        };
        /** @enum {string} */
        InspectionStatus: "library" | "empty" | "notEmpty" | "missing" | "notADirectory" | "denied" | "reserved" | "relative";
        LibraryAuthor: {
            /**
             * Format: int32
             * @description Number of books in the library linked to this author, from
             *     `Library::author_book_counts` (one GROUP BY pass over
             *     `books_authors_link`). The Authors page renders this directly
             *     instead of deriving counts from the whole book list.
             */
            book_count: number;
            id: string;
            name: string;
            sortable_name: string;
        };
        LibraryBook: {
            /**
             * @description When the book was added to the library (Calibre's `timestamp`), as an
             *     RFC 3339 UTC date-time.
             */
            added_at: string;
            author_list: components["schemas"]["LibraryAuthor"][];
            cover_image: components["schemas"]["LocalOrRemoteUrl"] | null;
            description: string | null;
            file_list: components["schemas"]["BookFile"][];
            id: string;
            identifier_list: components["schemas"]["Identifier"][];
            is_read: boolean;
            /**
             * @description Canonical Calibre language codes (ISO 639-2/3, e.g. `eng`, `fra`),
             *     ordered. Empty when the book has no language metadata.
             */
            language_list: string[];
            series: string | null;
            /** Format: float */
            series_index: number | null;
            sortable_title: string | null;
            tag_list: string[];
            title: string;
            uuid: string | null;
        };
        /**
         * @description Book counts for a `LibraryBookQuery`, by dimension. A language, format,
         *     tag or author counts the books that would remain with it added to the
         *     query; read state and place in a series are each one choice, counted
         *     with the query's own choice left out.
         */
        LibraryBookFacets: {
            /** @description The top eight authors, most books first, then by name. */
            authors: components["schemas"]["FacetAuthor"][];
            /** Format: int32 */
            first_in_series: number;
            /** @description Every format, upper-case, most books first, then by format. */
            formats: components["schemas"]["FacetValue"][];
            has_read_column: boolean;
            /** Format: int32 */
            in_series: number;
            /** @description Every language code, most books first, then by code. */
            languages: components["schemas"]["FacetValue"][];
            /** Format: int32 */
            read: number;
            /** Format: int32 */
            standalone: number;
            /** @description The top eight tags, most books first, then by name. */
            tags: components["schemas"]["FacetEntity"][];
            /**
             * Format: int32
             * @description Books matching the whole query, ignoring limit, offset and sort.
             */
            total: number;
            /** Format: int32 */
            unread: number;
        };
        /**
         * @description The filters of a [`LibraryBookQuery`], as its `narrow` takes them: each
         *     means what the query's field of the same name means.
         */
        LibraryBookFilter: {
            author_ids?: string[];
            empty_fields?: components["schemas"]["BookListField"][];
            excluded_author_ids?: string[];
            excluded_empty_fields?: components["schemas"]["BookListField"][];
            excluded_formats?: string[];
            excluded_languages?: string[];
            excluded_publisher_ids?: number[];
            excluded_series_ids?: number[];
            excluded_tag_ids?: number[];
            formats?: string[];
            hide_read?: boolean;
            languages?: string[];
            match_any?: components["schemas"]["BookListField"][];
            only_included?: boolean;
            publisher_ids?: number[];
            read_state?: components["schemas"]["ReadState"] | null;
            rules?: components["schemas"]["FilterExpression"] | null;
            sequence?: components["schemas"]["BookSequence"] | null;
            series_ids?: number[];
            tag_ids?: number[];
            text?: string | null;
        };
        LibraryBookPage: {
            items: components["schemas"]["LibraryBook"][];
            /**
             * Format: int32
             * @description Total number of books matching the filters, ignoring limit/offset.
             */
            total: number;
        };
        LibraryBookQuery: {
            /**
             * @description Every filter combines with every other, and each list keeps only the
             *     books that have all of its values: two tags means books with both.
             *     A list named in `match_any` keeps the books that have any of them.
             */
            author_ids?: string[];
            /**
             * @description Draft source feeds chosen in Edit Shelf; hosts resolve each feed's
             *     matches into `source_book_ids` before querying.
             */
            draft_source_feeds?: components["schemas"]["SourceFeedRef"][];
            /**
             * @description Fields in which a book has no value ("Series: none"): no series, no
             *     tags, no publisher, no language, no file. No value counts as one
             *     more value of the field's list, so with the field in `match_any` a
             *     book with no value or any listed value matches, and otherwise a book
             *     needs no value and every listed value (none, once values are listed).
             */
            empty_fields?: components["schemas"]["BookListField"][];
            /** @description Books never matched, whatever the filters say. */
            exclude_book_ids?: string[];
            /** @description Each excluded list keeps only the books that have none of its values. */
            excluded_author_ids?: string[];
            /**
             * @description Fields in which a book has at least one value: books with none are
             *     left out.
             */
            excluded_empty_fields?: components["schemas"]["BookListField"][];
            excluded_formats?: string[];
            excluded_languages?: string[];
            excluded_publisher_ids?: number[];
            excluded_series_ids?: number[];
            excluded_tag_ids?: number[];
            /** @description File formats, e.g. `EPUB`, compared case-insensitively. */
            formats?: string[];
            /** @description The same as `read_state: Unread`. */
            hide_read: boolean;
            /** @description Books matched whatever the filters say, unless excluded. */
            include_book_ids?: string[];
            /** @description Calibre language codes, e.g. `fra`. */
            languages?: string[];
            /**
             * Format: int32
             * @description Page size. `None` returns all matches.
             */
            limit?: number | null;
            /** @description The lists whose values combine by any rather than all. */
            match_any?: components["schemas"]["BookListField"][];
            narrow?: components["schemas"]["LibraryBookFilter"] | null;
            /** Format: int32 */
            offset: number;
            /** @description Only the included books (none when empty), still narrowed by the rest. */
            only_included?: boolean;
            publisher_ids?: number[];
            read_state?: components["schemas"]["ReadState"] | null;
            rules?: components["schemas"]["FilterExpression"] | null;
            sequence?: components["schemas"]["BookSequence"] | null;
            series_ids?: number[];
            sort: components["schemas"]["BookSortOrder"];
            /**
             * @description Book ids matched from the shelf's linked sources, unioned into the
             *     shelf like `include_book_ids` (ADR 0024 step 4).
             */
            source_book_ids?: string[];
            /**
             * @description Hosts resolve this shelf's source matches into `source_book_ids`
             *     before querying; `LibraryService` never reads it.
             */
            source_shelf_id?: string | null;
            tag_ids?: number[];
            /**
             * @description Substring match across title, author names, and series names.
             *     `None` or empty text matches all books.
             */
            text?: string | null;
        };
        LibraryDescriptor: {
            /**
             * @description This user may change the library: it isn't read-only and their grant
             *     isn't view-only.
             */
            canEdit: boolean;
            id: string;
            name: string;
            /** @description The whole library is served read-only, for everyone. */
            readOnly: boolean;
        };
        LibraryError: {
            code: components["schemas"]["LibraryErrorCode"];
            message: string;
        };
        /** @enum {string} */
        LibraryErrorCode: "invalidArgument" | "unauthorized" | "rateLimited" | "notFound" | "readOnly" | "unavailable" | "tooLarge" | "conflict" | "storageFull" | "unprocessable" | "internal";
        LibraryPublisher: {
            /** Format: int32 */
            book_count: number;
            /** Format: int32 */
            id: number;
            name: string;
        };
        LibrarySeries: {
            /** Format: int32 */
            book_count: number;
            /** Format: int32 */
            id: number;
            name: string;
        };
        LibrarySetup: {
            /** @description Where the directory browser starts. */
            browseRoot: string;
            /**
             * @description Libraries in the folders mounted for them, and empty mounts a new one
             *     could start in.
             */
            found: components["schemas"]["FoundLibraries"];
            library: components["schemas"]["ServedLibraryInfo"] | null;
        };
        LibraryTag: {
            /** Format: int32 */
            book_count: number;
            /** Format: int32 */
            id: number;
            name: string;
        };
        /**
         * @description How a list condition combines its values.
         * @enum {string}
         */
        ListOperator: "AllOf" | "AnyOf" | "NoneOf";
        LocalFile: {
            /** @description The MIME type of the file. Common values are `application/pdf` and `application/epub+zip`. */
            mime_type: string;
            /** @description The absolute path to the file, including extension. */
            path: string;
        };
        /** @enum {string} */
        LocalOrRemote: "Local" | "Remote";
        LocalOrRemoteUrl: {
            kind: components["schemas"]["LocalOrRemote"];
            local_path: string | null;
            url: string;
        };
        /**
         * @description Keys that are equal for files of the same book. Files of one new book
         *     share an `isbn` (as 13 digits) or `titleAuthors` (the title and authors,
         *     ignoring case, punctuation and name order; absent without authors).
         */
        MatchKeys: {
            isbn: string | null;
            titleAuthors: string | null;
        };
        /**
         * @description Why a book in the library may be the one being added, strongest first.
         * @enum {string}
         */
        MatchReason: "isbn" | "titleAndAuthor" | "title";
        /**
         * @description The metadata sources Citadel can look books up against. The serialized
         *     short form is the single id used across the Rust enum, the TS string union,
         *     and the frontend registry keys.
         * @enum {string}
         */
        MetadataProvider: "hardcover" | "loc" | "dnb" | "k10plus" | "openlibrary";
        MetadataProviderInfo: {
            /** @description Whether this user can look books up with the provider right now. */
            available: boolean;
            displayName: string;
            provider: components["schemas"]["MetadataProvider"];
            requiresKey: boolean;
            /** @description Why not, when it isn't. */
            unavailableReason: string | null;
        };
        NewAuthor: {
            name: string;
            sortable_name?: string | null;
        };
        /** @description A new shelf. `id` is only supplied by legacy imports, to keep old shelf links. */
        NewShelf: {
            excludeBookIds?: string[];
            hideRead?: boolean;
            id?: string | null;
            includeBookIds?: string[];
            name: string;
            query?: string;
            rules?: components["schemas"]["FilterExpression"];
            sortOrder?: components["schemas"]["ShelfSortOrder"];
        };
        /** @description The request to attach a feed to a shelf. */
        NewShelfSource: {
            feedId: string;
            source: components["schemas"]["SourceId"];
        };
        /** @description One of a cover's colours in OKLab, with how much of the cover it covers. */
        PaletteColor: {
            /** Format: double */
            a: number;
            /** Format: double */
            b: number;
            /** Format: double */
            l: number;
            /**
             * Format: double
             * @description Share of the cover's counted pixels in this colour, 0–1.
             */
            share: number;
        };
        /**
         * @description A feed prepared for Edit Shelf: its snapshot state and matches against
         *     one library.
         */
        PreparedSourceFeed: {
            errorCode: string | null;
            errorMessage: string | null;
            feedId: string;
            feedName: string;
            feedWebUrl: string | null;
            /** Format: int64 */
            fetchedAt: number | null;
            /** Format: int64 */
            lastAttemptAt: number;
            matchedBookIds: string[];
            source: components["schemas"]["SourceId"];
            status: components["schemas"]["SnapshotStatus"];
            /** Format: int32 */
            unmatchedCount: number;
            unmatchedEntries: components["schemas"]["UnmatchedSourceEntry"][];
        };
        ProviderCredentialInfo: {
            /** @description The provider account the key belongs to, when the provider says. */
            accountName: string | null;
            /**
             * Format: int64
             * @description When the key was saved, in Unix seconds.
             */
            createdAt: number;
            displayName: string;
            /**
             * @description The server can no longer read the key (its vault key changed); enter
             *     it again.
             */
            needsReentry: boolean;
            provider: components["schemas"]["MetadataProvider"];
            /**
             * Format: int64
             * @description When the provider last accepted the key, in Unix seconds.
             */
            verifiedAt: number | null;
        };
        ProviderStatus: {
            is_valid: boolean;
            message: string;
            provider: components["schemas"]["MetadataProvider"];
        };
        /** @enum {string} */
        ReadState: "Read" | "Unread";
        /** @enum {string} */
        ReadingStatus: "wantToRead" | "currentlyReading" | "read" | "paused" | "didNotFinish" | "ignored";
        /** @description A published Citadel release. */
        Release: {
            /** Format: date-time */
            publishedAt?: string | null;
            /** @description The release notes page. */
            url: string;
            version: string;
        };
        RemoteFile: {
            url: string;
        };
        SaveProviderCredential: {
            /** @description The provider API key. It is checked with the provider before saving. */
            secret: string;
        };
        SchemaUpgradeInfo: {
            /** @description The copy of `metadata.db` taken first, beside the library's database. */
            backup: string;
            /** Format: int32 */
            from: number;
            /** Format: int32 */
            to: number;
        };
        /** @description What the administrator sees about the served library. */
        ServedLibraryInfo: {
            /** @description False when the registered folder can't be opened right now; see `problem`. */
            available: boolean;
            id: string;
            name: string;
            path: string;
            problem: string | null;
            readOnly: boolean;
            /** @description The administrator chose to serve it read-only. */
            readOnlyChosen: boolean;
            /**
             * @description Why it is read-only when nobody chose that: the folder can't be
             *     changed by the server, and how to fix it.
             */
            readOnlyReason: string | null;
            /** Format: int32 */
            schemaVersion: number | null;
            upgradeAvailable: boolean;
        };
        ServerAddress: {
            /** @description An origin, such as `https://books.example.com`. */
            url: string;
        };
        ServerAddresses: {
            /**
             * @description The configured public URLs. Empty means Citadel answers at any
             *     address.
             */
            addresses: components["schemas"]["ServerAddress"][];
            /**
             * @description This machine's own address on the listener's port, such as
             *     `http://localhost:8081`. It always works, whatever the list says.
             */
            alwaysIncluded: string | null;
            /**
             * @description The config file that sets them, when the server runs from one; null
             *     when its settings come from environment variables
             *     (`CITADEL_PUBLIC_URLS`).
             */
            configFile: string | null;
            /** @description The address this request came in on. */
            current: string | null;
            /** @description `current` is in the list (not merely allowed as this machine's). */
            currentListed: boolean;
        };
        ServerVersion: {
            /** @description Version and commit together; also sent as the `Citadel-Build` header. */
            build: string;
            /** @description The commit the server was built from, abbreviated. */
            commit: string;
            /** @description The release version, such as `0.8.0`. */
            version: string;
        };
        SessionInfo: {
            /** @description May set the server up and administer it. */
            administrator: boolean;
            /**
             * @description False when the user exists but has no access to this server's library,
             *     or no library is set up yet.
             */
            libraryAccess: boolean;
            user: components["schemas"]["SessionUser"];
        };
        SessionUser: {
            id: string;
            username: string;
        };
        SetCustomValue: {
            value: components["schemas"]["CustomValueDto"] | null;
        };
        /** @enum {string} */
        SetupMode: "create" | "adopt";
        SetupStatus: {
            /**
             * @description False until the first administrator is created with the setup code
             *     the server printed when it started.
             */
            administratorExists: boolean;
            /** @description The chosen library is open and can be browsed. */
            libraryAvailable: boolean;
            /** @description A library has been chosen (it may still be unreachable). */
            libraryConfigured: boolean;
        };
        /** @description One shelf, with its rules, scalars and hand-picked members. */
        Shelf: {
            /** Format: int64 */
            createdAt: number;
            excludeBookIds: string[];
            hideRead: boolean;
            id: string;
            includeBookIds: string[];
            libraryId: string;
            name: string;
            /** Format: int32 */
            position: number;
            query: string;
            rules: components["schemas"]["FilterExpression"];
            sortOrder: components["schemas"]["ShelfSortOrder"];
            /** Format: int64 */
            updatedAt: number;
        };
        /** @description The shelf ids of one library in their new sidebar order. */
        ShelfOrder: {
            orderedIds: string[];
        };
        ShelfRename: {
            name: string;
        };
        /**
         * @description How a shelf sorts its books. Mirrors the frontend's `LibraryBookSortOrderKey`.
         * @enum {string}
         */
        ShelfSortOrder: "nameAz" | "nameZa" | "authorAz" | "authorZa" | "addedNewest" | "addedOldest";
        /** @description A shelf's source with its snapshot state and unmatched entries. */
        ShelfSourceStatus: {
            /** Format: int64 */
            createdAt: number;
            errorCode: string | null;
            errorMessage: string | null;
            feedId: string;
            feedName: string;
            feedWebUrl: string | null;
            /** Format: int64 */
            fetchedAt: number | null;
            id: string;
            /** Format: int64 */
            lastAttemptAt: number;
            /**
             * @description The library's books this feed matched, which the shelf shows unless
             *     left out by hand.
             */
            matchedBookIds: string[];
            /** Format: int32 */
            position: number;
            shelfId: string;
            source: components["schemas"]["SourceId"];
            status: components["schemas"]["SnapshotStatus"];
            unmatchedEntries: components["schemas"]["UnmatchedSourceEntry"][];
        };
        /**
         * @description The request to link a shelf to every feed another of the reader's shelves
         *     uses, as a shelf saved or duplicated from it does.
         */
        ShelfSourcesCopy: {
            fromShelfId: string;
        };
        /** @description A full replacement of a shelf's name, rules, scalars and members. */
        ShelfUpdate: {
            excludeBookIds?: string[];
            hideRead?: boolean;
            includeBookIds?: string[];
            name: string;
            query?: string;
            rules?: components["schemas"]["FilterExpression"];
            sortOrder?: components["schemas"]["ShelfSortOrder"];
        };
        SignInRequest: {
            password: string;
            username: string;
        };
        /** @enum {string} */
        SnapshotStatus: "ok" | "stale" | "failed";
        /** @description One reader's connected account at a source that can feed shelves. */
        SourceConnection: {
            /** @description The provider account's name, when it reported one. */
            accountName: string | null;
            capabilities: components["schemas"]["Capability"][];
            /** Format: int64 */
            createdAt: number;
            displayName: string;
            needsReentry: boolean;
            source: components["schemas"]["SourceId"];
            /** Format: int64 */
            verifiedAt: number | null;
        };
        /** @description A feed the reader has chosen in Edit Shelf but not yet saved. */
        SourceFeedRef: {
            feedId: string;
            source: components["schemas"]["SourceId"];
        };
        SourceId: string;
        /** @description A snapshot's refresh state, as returned by a manual refresh. */
        SourceSnapshot: {
            errorCode: string | null;
            errorMessage: string | null;
            feedId: string;
            /** Format: int64 */
            fetchedAt: number | null;
            /** Format: int64 */
            lastAttemptAt: number;
            source: components["schemas"]["SourceId"];
            status: components["schemas"]["SnapshotStatus"];
        };
        /** @description What the uploaded file says about itself, for the user to review. */
        StagedBook: {
            authorNames: string[];
            coverUrl?: string | null;
            /** @description The file's format, as its extension (`epub`, `azw3`, …). */
            format: string;
            identifier?: string | null;
            language?: string | null;
            /**
             * @description Equal for files of the same book, to group an EPUB and a MOBI of one
             *     new book.
             */
            matchKeys: components["schemas"]["MatchKeys"];
            /** Format: date */
            publicationDate?: string | null;
            publisher?: string | null;
            tags: string[];
            /** @description The file's own title, or its name when it has none. */
            title: string;
        };
        StagedUpload: {
            book?: components["schemas"]["StagedBook"] | null;
            /**
             * Format: date-time
             * @description When the server discards the upload: a fixed review deadline once the
             *     file has been read, otherwise an hour after its last chunk.
             */
            expiresAt: string;
            fileName: string;
            id: string;
            /**
             * @description Books the library may already hold, strongest match first. Best
             *     effort: empty when there are none or the library was too busy to say.
             */
            matches: components["schemas"]["BookMatch"][];
            /** Format: int64 */
            receivedBytes: number;
            /** Format: int64 */
            size: number;
        };
        /**
         * @description The subject lists a [`SubjectViewQuery`] can return.
         * @enum {string}
         */
        SubjectViewKind: "Authors" | "Series" | "Tags" | "Publishers";
        /**
         * @description The request of `POST /api/v0/views/subjects` and
         *     `clb_query_subject_view`: a clean batched listing of subject values with
         *     their book counts.
         */
        SubjectViewQuery: {
            kind?: components["schemas"]["SubjectViewKind"] | null;
            /**
             * Format: int32
             * @description At most this many subjects per returned list. `None` returns all.
             */
            limit?: number | null;
            /**
             * Format: int32
             * @description Subjects to skip in each returned list.
             */
            offset?: number;
            /** @description Only subjects whose name contains this text, ignoring case. */
            search?: string | null;
        };
        /**
         * @description The subject lists a [`SubjectViewQuery`] selected, each with its counts.
         *     Lists that were not requested are empty.
         */
        SubjectViewResponse: {
            authors: components["schemas"]["LibraryAuthor"][];
            publishers: components["schemas"]["LibraryPublisher"][];
            series: components["schemas"]["LibrarySeries"][];
            tags: components["schemas"]["LibraryTag"][];
        };
        ThumbnailQuery: {
            book_ids: string[];
        };
        /** @description A feed entry that matched no book in the shelf's library. */
        UnmatchedSourceEntry: {
            addedAt: string | null;
            authors: string[];
            entryId: string;
            /** Format: int64 */
            position: number | null;
            title: string;
            webUrl: string | null;
        };
        /**
         * @description Whether this server looks for new releases.
         * @enum {string}
         */
        UpdateChecks: "on" | "off" | "notForThisBuild";
        UpdateDetails: {
            available: components["schemas"]["Release"] | null;
            /**
             * Format: date-time
             * @description When the server last heard from GitHub.
             */
            checkedAt: string | null;
            checks: components["schemas"]["UpdateChecks"];
        };
        /**
         * @description Which Citadel the server runs, and for administrators whether a newer
         *     release is out.
         */
        UpdateStatus: {
            currentVersion: string;
            details: components["schemas"]["UpdateDetails"] | null;
        };
        UploadList: {
            /** Format: int64 */
            chunkBytes: number;
            /** Format: int64 */
            maxFileBytes: number;
            /**
             * Format: int64
             * @description How long a finished upload waits to be added or skipped.
             */
            reviewSeconds: number;
            uploads: components["schemas"]["StagedUpload"][];
        };
        UpsertIdentifier: {
            /**
             * Format: int32
             * @description Replace this identifier of the book; omit to add a new one.
             */
            existing_id?: number | null;
            label: string;
            value: string;
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    getHealth: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Health"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Health"];
                };
            };
        };
    };
    listProviderCredentials: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProviderCredentialInfo"][];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    saveProviderCredential: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description A provider that needs a key */
                provider: components["schemas"]["MetadataProvider"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SaveProviderCredential"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProviderCredentialInfo"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    deleteProviderCredential: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Provider ID */
                provider: components["schemas"]["MetadataProvider"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    listAuthors: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryAuthor"][];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    createAuthors: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateAuthors"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryAuthor"][];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    deleteAuthor: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Library author ID */
                author_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    updateAuthor: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Library author ID */
                author_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AuthorUpdate"];
            };
        };
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    deleteBooks: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DeleteBooksRequest"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DeleteBooksOutcome"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    queryBookFacets: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LibraryBookQuery"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryBookFacets"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    listFilterFields: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LibraryBookQuery"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BookListField"][];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    listFilterValues: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FilterValuesQuery"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["FilterValuePage"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    findBookMatches: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["BookCandidate"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BookMatch"][];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    queryBooks: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LibraryBookQuery"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryBookPage"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    getBook: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Library book ID */
                book_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryBook"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    updateBook: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Library book ID */
                book_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["BookUpdate"];
            };
        };
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    getBookCover: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                book_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Book asset */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "image/jpeg": string;
                };
            };
            /** @description Partial book asset */
            206: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Invalid request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Asset not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Range not satisfiable */
            416: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Library unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    setBookCoverFromFile: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Library book ID */
                book_id: string;
            };
            cookie?: never;
        };
        /** @description A JPEG, PNG or WebP image, up to `api.metadata.maxImageBytes` */
        requestBody: {
            content: {
                "image/*": number[];
            };
        };
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    setBookCoverFromMetadata: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Library book ID */
                book_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ApplyCover"];
            };
        };
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            410: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    getBookCoverHead: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                book_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Book asset */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "image/jpeg": string;
                };
            };
            /** @description Partial book asset */
            206: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Invalid request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Asset not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Range not satisfiable */
            416: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Library unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    getCustomValues: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                book_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BookCustomValue"][];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    setCustomValue: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Library book ID */
                book_id: string;
                /** @description A custom column ID from /api/v0/custom-columns */
                column_id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SetCustomValue"];
            };
        };
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    downloadBookFile: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                book_id: number;
                format: string;
                filename: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Book asset */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/octet-stream": string;
                };
            };
            /** @description Partial book asset */
            206: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Invalid request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Asset not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Range not satisfiable */
            416: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Library unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    downloadBookFileHead: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                book_id: number;
                format: string;
                filename: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Book asset */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/octet-stream": string;
                };
            };
            /** @description Partial book asset */
            206: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Invalid request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Asset not found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Range not satisfiable */
            416: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description Library unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
        };
    };
    addBookGenres: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Library book ID */
                book_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AddGenres"];
            };
        };
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    upsertBookIdentifier: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Library book ID */
                book_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpsertIdentifier"];
            };
        };
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    deleteBookIdentifier: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Library book ID */
                book_id: string;
                /** @description One of the book's identifier IDs */
                identifier_id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    getCoverThumbnail: {
        parameters: {
            query?: {
                /** @description Cover version token; when present the thumbnail may be cached immutably */
                v?: string;
            };
            header?: never;
            path: {
                book_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "image/jpeg": number[];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    listCoverThumbnails: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CoverThumbnail"][];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    ensureCoverThumbnails: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ThumbnailQuery"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CoverThumbnail"][];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    listCustomColumns: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomColumnDef"][];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    getLibrary: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryDescriptor"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    prefetchMetadataCover: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description A `cover_id` from a metadata result */
                cover_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            410: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    previewMetadataCover: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description A `cover_id` from a metadata result */
                cover_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Cover preview */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "image/jpeg": number[];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            410: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    lookUpMetadataByIsbn: {
        parameters: {
            query: {
                /** @description Provider ID, such as `openlibrary` or `loc`. */
                provider: components["schemas"]["MetadataProvider"];
            };
            header?: never;
            path: {
                /** @description ISBN-10 or ISBN-13, hyphens allowed */
                isbn: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BookMetadata"][];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    listMetadataProviders: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MetadataProviderInfo"][];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    testMetadataProvider: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Provider ID */
                provider: components["schemas"]["MetadataProvider"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProviderStatus"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    searchMetadata: {
        parameters: {
            query: {
                /** @description Provider ID, such as `openlibrary` or `loc`. */
                provider: components["schemas"]["MetadataProvider"];
                /** @description Title, author or keywords. */
                q: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BookMetadata"][];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    listPublishers: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryPublisher"][];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    listSeries: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibrarySeries"][];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    getServerAddresses: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ServerAddresses"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    getServerUpdate: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UpdateStatus"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    getSession: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SessionInfo"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    signIn: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SignInRequest"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SessionInfo"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    signOut: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    getSetupStatus: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SetupStatus"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    createAdministrator: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateAdministrator"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SessionInfo"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    listDirectories: {
        parameters: {
            query?: {
                /** @description An absolute path on the server; the browse root when omitted. */
                path?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DirectoryListing"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    getLibrarySetup: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibrarySetup"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    chooseLibrary: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ChooseLibrary"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ServedLibraryInfo"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    inspectPath: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InspectPath"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Inspection"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    reopenLibrary: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ServedLibraryInfo"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    upgradeLibrary: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SchemaUpgradeInfo"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    listShelves: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Shelf"][];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    createShelf: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["NewShelf"];
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Shelf"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    listBookShelves: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Book ID */
                book_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BookShelfPlacement"][];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    ensureDefaultShelf: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["NewShelf"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Shelf"] | null;
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    reorderShelves: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShelfOrder"];
            };
        };
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    updateShelf: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Shelf ID */
                shelf_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShelfUpdate"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Shelf"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    deleteShelf: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Shelf ID */
                shelf_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    renameShelf: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Shelf ID */
                shelf_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShelfRename"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Shelf"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    listShelfSources: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Shelf ID */
                shelf_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ShelfSourceStatus"][];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    addShelfSource: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Shelf ID */
                shelf_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["NewShelfSource"];
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ShelfSourceStatus"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    copyShelfSources: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Shelf ID that takes the feeds */
                shelf_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShelfSourcesCopy"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ShelfSourceStatus"][];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    removeShelfSource: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Shelf ID */
                shelf_id: string;
                /** @description Source ID */
                source: string;
                /** @description Feed ID */
                feed_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    listSourceConnections: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SourceConnection"][];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    listSourceFeeds: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Source ID */
                source: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Feed"][];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    prepareSourceFeed: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Source ID */
                source: string;
                /** @description Feed ID */
                feed_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PreparedSourceFeed"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    refreshShelfSource: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Source ID */
                source: string;
                /** @description Feed ID */
                feed_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SourceSnapshot"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    listTags: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryTag"][];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    listUploads: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UploadList"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    createUpload: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateUpload"];
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StagedUpload"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            507: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    getUpload: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Upload ID */
                upload_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StagedUpload"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    cancelUpload: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Upload ID */
                upload_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Upload cancelled */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    commitUpload: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Upload ID */
                upload_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CommitUpload"];
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryBook"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    sendUploadChunk: {
        parameters: {
            query?: never;
            header: {
                /** @description Byte offset of this chunk; must equal receivedBytes */
                "Upload-Offset": number;
            };
            path: {
                /** @description Upload ID */
                upload_id: string;
            };
            cookie?: never;
        };
        /** @description The next bytes of the file, at most chunkBytes */
        requestBody: {
            content: {
                "application/octet-stream": number[];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StagedUpload"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            /** @description The finished file is one Citadel refuses to read, such as an EPUB past its parsing limits; the upload is discarded */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    getUploadCover: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description Upload ID */
                upload_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "image/jpeg": number[];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    getServerVersion: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ServerVersion"];
                };
            };
        };
    };
    queryBookView: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["BookViewQuery"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BookViewResponse"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
    querySubjectView: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SubjectViewQuery"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SubjectViewResponse"];
                };
            };
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            500: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LibraryError"];
                };
            };
        };
    };
}
