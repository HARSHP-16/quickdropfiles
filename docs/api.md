# API

`POST /api/upload` accepts multipart `files`, optional `expires_in` (seconds), and `delete_after_download`. `POST /api/text` accepts JSON with `content` and the same options. Creation returns the share link, code, expiry and sender-only `delete_secret`. Send that secret in the `X-Delete-Secret` header to `DELETE /api/share/<token>` to revoke access.

`GET /api/share/<token>` returns metadata and reusable text. For one-time text, the content is null. An explicit `POST /api/consume/<token>` returns the one-time text and closes the share. For reusable text the same endpoint records a copy.

`POST /api/download/<token>/<file_id>` downloads the chosen file with its original filename. Reusable shares also accept GET. For a one-time share, each file is consumed when the server starts its download, even if the connection breaks afterward. The other files stay available until downloaded or the share expires. Downloading the final file closes the link.

`GET /api/lookup/<code>` resolves a formatted code.
