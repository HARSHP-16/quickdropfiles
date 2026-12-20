# API

`POST /api/upload` accepts multipart `files`, optional `expires_in` (seconds), and `delete_after_download`. `POST /api/text` accepts JSON with `content` and the same options. Creation returns the share link, code, expiry and sender-only `delete_secret`. Send that secret in the `X-Delete-Secret` header to `DELETE /api/share/<token>` to revoke access.

`GET /api/share/<token>` returns metadata and reusable text. For one-time text, the content is null. An explicit `POST /api/consume/<token>` returns the one-time text and closes the share. For reusable text the same endpoint records a copy.

`GET /api/download/<token>/<file_id>` downloads a reusable file. One-time single-file downloads require POST. For a one-time share with multiple files, use `POST /api/download/<token>/all` to receive one ZIP. This endpoint also supports reusable file shares. The server closes a one-time share when it serves the prepared download. If the connection breaks afterward, the link is already closed.

`GET /api/lookup/<code>` resolves a formatted code.
