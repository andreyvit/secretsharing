# Secret Sharing

Run `go run .` and open http://127.0.0.1:3303. For public use, put HTTPS in front of the loopback listener. Go embeds the three web files. There is no frontend build or database.

The browser encrypts text and up to 10 attachments with AES-256-GCM. The key stays in the URL fragment. The encrypted payload can be up to 10 MiB. Anyone with the full link can read the secret repeatedly. Anyone with the random ID can delete it. Keep URLs out of proxy logs.

Each file in `$RUNTIME_DIRECTORY/secrets` (default `./data/secrets`) holds a 12-byte nonce and ciphertext. Files are written once. Reads stop seven days after the last write. Cleanup runs at startup and hourly. Manual deletion unlinks the file immediately. It cannot revoke copies already downloaded.

Use a private data directory. For volatile systemd storage, set `RuntimeDirectoryPreserve=restart` to keep links through service restarts. A reboot still clears tmpfs. Existing SQLite records need a separate export before switching binaries.

`GONE_BRAND_NAME` sets the browser title prefix. `GONE_BRAND_ACCENT` accepts light and dark colors such as `#1D4ED8/#93C5FD`.

Run `go test -race ./...` to test storage and routing.

[AGPLv3](LICENSE). Based on [Gone](https://github.com/haukened/gone), copyright © 2025–2026 The Gone Project Contributors. If you modify the app, point the Source link in index.html to your corresponding source.
