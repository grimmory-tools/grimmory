# Komga API Support

Grimmory provides a Komga-compatible API that allows you to use Komga clients (like Tachiyomi, Tachidesk, Komelia, etc.) to access your Grimmory library.

## Features

The Komga API implementation in Grimmory provides the following endpoints:

Point your client at `http://your-grimmory-server/komga`. The paths below are relative to that base: `/api/v1/series` is served at `/komga/api/v1/series`, and the event stream at `/komga/sse/v1/events`.

### Libraries
- `GET /api/v1/libraries` - List all libraries
- `GET /api/v1/libraries/{libraryId}` - Get library details

### Series
- `GET /api/v1/series` - List series (pagination, filters and sorting, see below)
- `POST /api/v1/series/list` - List series with a Komga search condition body
- `GET /api/v1/series/new` - Recently added series
- `GET /api/v1/series/updated`, `GET /api/v1/series/latest` - Recently updated series
- `GET /api/v1/series/{seriesId}` - Get series details
- `GET /api/v1/series/{seriesId}/books` - List books in a series
- `GET /api/v1/series/{seriesId}/thumbnail` - Get series thumbnail

### Books
- `GET /api/v1/books` - List books (pagination, filters and sorting, see below)
- `POST /api/v1/books/list` - List books with a Komga search condition body
- `GET /api/v1/books/{bookId}` - Get book details
- `GET /api/v1/books/{bookId}/pages` - Get book pages metadata
- `GET /api/v1/books/{bookId}/pages/{pageNumber}` - Get book page image
- `GET /api/v1/books/{bookId}/file` - Download book file
- `GET /api/v1/books/{bookId}/thumbnail` - Get book thumbnail
- `GET /api/v1/books/ondeck`, `GET /api/v1/books/{bookId}/readlists` - Always empty

### Collections and reading lists
- `GET /api/v1/collections` - Magic shelves and regular shelves of the user. Shelf ids are prefixed with `shelf-`.
- `GET /api/v1/readlists` - Always empty (reading lists are not implemented)

### Genres, tags, publishers and authors
- `GET /api/v1/genres` - Categories
- `GET /api/v1/tags`, `GET /api/v1/tags/series` - Tags
- `GET /api/v1/publishers` - Publishers
- `GET /api/v1/authors` - Authors, a bare list unless `unpaged=false`
- `GET /api/v2/authors` - Authors, always a page

They accept `library_id` and `collection_id`; authors also accept `search`, `role` (only `writer` yields results) and `series_id`. With `series_id`, `library_id` and `collection_id` narrow the books of that series to the given libraries and collection.

### Users
- `GET /api/v2/users/me` - Get current user details. `?remember-me=true` also sets a `komga-remember-me` cookie (valid one year), which authenticates the following requests instead of the basic auth header.

### Server events
- `GET /sse/v1/events` - (outside `/api`) An event stream that never emits an event, so that clients such as Komelia can connect.

### Filtering and sorting

`GET /api/v1/series` and `GET /api/v1/books` accept these query parameters. Values of a multi-valued parameter can be repeated or comma separated, except `author`, which must be repeated. A malformed `library_id` is rejected with a 400.

| Parameter | Effect |
| --- | --- |
| `library_id` | Only books of these libraries |
| `search` | Matches title, series name and author |
| `collection_id` | Only books of a collection, as listed by `/api/v1/collections`. Shelves of other users are only visible when public |
| `read_status` | `UNREAD`, `IN_PROGRESS`, `READ` (for the authenticated user) |
| `genre`, `tag`, `publisher`, `language` | Match any of the values |
| `author` | `name[,role]`, repeat the parameter for several authors. The role is ignored, and a trailing part that is not a Komga role stays in the name (`Doe, Jane`) |
| `sort` | `property[,asc]` or `property,desc`, repeatable |

Sort properties for series: `metadata.titleSort` (default), `createdDate`, `lastModifiedDate`, `booksMetadata.releaseDate`, `booksCount`.
Sort properties for books: `metadata.numberSort`, `metadata.title`, `createdDate`, `lastModifiedDate`, `media.pagesCount`, `metadata.releaseDate`. Grimmory does not track modification dates, so `createdDate` and `lastModifiedDate` both sort by the date the book was added. For series, `booksMetadata.releaseDate` sorts by the latest publication date of the series.

A series matches a filter when at least one of its books does. It is then counted and sorted with all of its books, and a series name that exists in several libraries is one series per library.

`POST .../list` takes the Komga body `{"condition": {...}, "fullTextSearch": "..."}`. Supported conditions are `libraryId`, `collectionId`, `readStatus`, `genre`, `tag`, `publisher`, `language`, `author` and `title`, combined with `allOf` and `anyOf`, with the operators `is`, `isNot`, and for `title` also `contains`, `beginsWith`, `endsWith` and their negations. Other conditions are ignored, and an ignored condition is left out of its `allOf` or `anyOf` group.

## Data Model Mapping

Grimmory organizes books differently than Komga:

- **Komga**: Libraries → Series → Books
- **Grimmory**: Libraries → Books (with optional series metadata)

The Komga API layer automatically creates virtual "series" by grouping books with the same series name in their metadata. Books without a series name are grouped under "Unknown Series".

## Enabling the Komga API

1. Navigate to **Settings** in Grimmory
2. Find the **Komga API** section
3. Toggle **Enable Komga API** to ON
4. Click **Save**

## Authentication

The Komga API uses the same OPDS user accounts for authentication. To access the Komga API:

1. Create an OPDS user account in Grimmory settings
2. Use those credentials when configuring your Komga client

Authentication uses HTTP Basic Auth, the same as OPDS.

## Using with Komga Clients

### Tachiyomi / TachiyomiSY / TachiyomiJ2K

1. Install the Tachiyomi app
2. Add a source → Browse → Sources → Komga
3. Configure the source:
   - Server URL: `http://your-grimmory-server/komga`
   - Username: Your OPDS username
   - Password: Your OPDS password

### Komelia

1. Install Komelia
2. Add a server:
   - URL: `http://your-grimmory-server/komga`
   - Username: Your OPDS username
   - Password: Your OPDS password

### Tachidesk

1. Install Tachidesk
2. Add Komga extension
3. Configure:
   - Server URL: `http://your-grimmory-server/komga`
   - Username: Your OPDS username
   - Password: Your OPDS password

## Limitations

- Read progress tracking from Komga clients is not synchronized with Grimmory
- Reading lists, "on deck" books and the series condition `seriesId` are not implemented
- Not all Komga API endpoints are implemented (only the most commonly used ones)

## Troubleshooting

### Cannot connect to server

- Ensure the Komga API is enabled in Grimmory settings
- Verify your OPDS credentials are correct
- Check that your server is accessible from the client device

### Books not appearing

- Ensure books have metadata populated, especially series information
- Try refreshing the library in your Komga client

### Authentication failures

- The Komga API uses OPDS user accounts, not your main Grimmory account
- Create an OPDS user in the Settings → OPDS section
- Use those credentials in your Komga client

## API Compatibility

The Grimmory Komga API aims to be compatible with Komga v1.x API. While not all endpoints are implemented, the core functionality needed for reading and browsing is supported.

For the complete Komga API specification, see: https://github.com/gotson/komga
