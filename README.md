# Secret Sharing

A small Go server for sending a secret once.
This is an independent fork of [Gone](https://github.com/haukened/gone).

- Unopened secrets expire after seven days.
- Each message can include up to 10 files. The encrypted upload, including metadata, must fit in 10 MiB.
- The browser encrypts the message and files. The link fragment carries the key. Anyone with the full link can open it, so share it privately.
- Visiting the page does not consume the secret. The recipient presses Open, the browser decrypts the payload and acknowledges deletion.
- The server accepts Gone v1 secrets.

## Run

Use the Go version in go.mod. The binary embeds the web app.

    go build -o secretsharing ./cmd/goned
    ./secretsharing

Open http://127.0.0.1:3303 locally. For remote users, terminate HTTPS at a reverse proxy on the same host. Only 127.0.0.1 is trusted to set X-Forwarded-For. The server allows anonymous creation. It limits each client to 10 creates and 30 reads per minute, with a burst of 10.

SQLite and encrypted blobs live in ./data, or in the runtime directory supplied by systemd. Use a dedicated directory. The server sets its permissions to 0700. A volatile runtime directory loses pending secrets when removed. Set RuntimeDirectoryPreserve=restart to retain them across service restarts.

## Branding

Use GONE_BRAND_ACCENT to set the light and dark accent colors, e.g. `#1D4ED8/#93C5FD`. The server still accepts the other branding settings for compatibility. The interface omits the brand name, logo and custom links.


## Tests

    go test -race ./...
    node --test test/js/*.test.js
    cd test/e2e && npm ci && npm test

The browser tests use Chrome and need port 3303 free.

## License

[AGPLv3](LICENSE). Copyright © 2025–2026 The Gone Project Contributors.
This fork simplifies the server and web client, fixes the service policy, and removes the CLI, optional sign-in, metrics endpoint and passphrase protocol.
If you serve a modified version, update the source links to offer its corresponding source.
