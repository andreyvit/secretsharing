// Package store defines internal persistence adapter ports used by the
// higher-level SecretStore implementation. These ports isolate the concrete
// SQLite index and filesystem blob storage so they can be tested and evolved
// independently. Callers outside this package interact only with the
// app.SecretStore implementation, not these internal details.
package store

import (
	"context"
	"io"
	"time"

	"github.com/andreyvit/secretsharing/internal/app"
)

// Index abstracts the metadata/index operations (typically backed by SQLite).
// It stores secret metadata, inlined small ciphertext, and references to blob
// files for larger payloads.
type Index interface {
	// Insert stores a new row described by row.
	Insert(ctx context.Context, row NewRow) error
	// Claim reserves a live secret for a single client and returns its data
	// without deleting it. A fresh claim (retry=false) requires the row to be
	// unclaimed and records claimHash with a lease ending at claimedUntil. A retry
	// (retry=true) requires claimHash to match the stored hash while the lease is
	// valid. Rows past their TTL or claim lease are deleted and app.ErrNotFound is
	// returned, or ErrDeadExternal if the payload was external. For external
	// payloads, openExternal is called while the transaction is held; if
	// opening fails, the claim is rolled back.
	Claim(ctx context.Context, id, claimHash string, retry bool, now, claimedUntil time.Time, openExternal ExternalOpener) (*IndexResult, error)
	// Ack deletes a claimed secret row when claimHash matches the stored claim
	// and reports whether its payload was external. Request replies are not
	// secrets: Ack returns app.ErrNotFound for them. Returns app.ErrNotFound
	// otherwise.
	Ack(ctx context.Context, id, claimHash string) (external bool, err error)
	DeleteExpired(ctx context.Context, t time.Time) (expired []ExpiredRecord, err error)
	// ListExternalIDs returns IDs of secrets whose payloads are stored externally.
	ListExternalIDs(ctx context.Context) ([]string, error)
}

// ExternalOpener opens an external payload without consuming or deleting it.
type ExternalOpener func(id string) (io.ReadCloser, error)

// NewRow describes a secret row for Index.Insert.
type NewRow struct {
	ID         string
	Meta       app.Meta
	Inline     []byte // ciphertext stored in the row; nil for external payloads
	External   bool   // whether the ciphertext lives in blob storage
	Size       int64  // ciphertext size in bytes
	ManageHash string // hex SHA-256 of the sender's manage token
	Reply      bool   // whether the row is a request reply (claimable only via ClaimReply)
	CreatedAt  time.Time
	ExpiresAt  time.Time
}

// IndexResult bundles the data returned by Index.Claim.
type IndexResult struct {
	Meta         app.Meta
	Inline       []byte
	Reader       io.ReadCloser
	External     bool
	Size         int64
	ExpiresAt    time.Time
	ClaimHash    string    // hex SHA-256 of the active claim token; empty if unclaimed
	ClaimedUntil time.Time // lease deadline; zero if unclaimed
	Reply        bool      // whether the row is a request reply
	ManageHash   string    // hex SHA-256 of the manage token; empty if unmanaged
}

// BlobStorage abstracts large payload persistence (e.g. filesystem). Reads never
// delete: a claimed blob must survive until the client acknowledges receipt
// (Index.Ack) so interrupted downloads can be retried. Deletion happens via
// Delete on acknowledgement, expiry, or reconciliation; reconciliation uses List
// to clean orphans left by crashes between index removal and blob deletion.
type BlobStorage interface {
	// Write stores exactly size bytes from r as the blob for id. It never
	// replaces a blob: if one exists for id it fails with an error matching
	// fs.ErrExist.
	Write(id string, r io.Reader, size int64) error
	// Open returns a reader for the blob without deleting it on close.
	Open(id string) (io.ReadCloser, error)
	// Delete force-removes a blob by id (used by expiry and reconciliation).
	Delete(id string) error
	// List returns all blob IDs present in storage (filenames sans extension).
	List() ([]string, error)
}

// ExpiredRecord represents an expired secret needing blob cleanup (if blobPath non-empty).
type ExpiredRecord struct {
	ID       string
	External bool // true if payload stored in blob storage
	Claimed  bool // true if the row was claimed but never acknowledged
	Request  bool // true if the row was an open request that was never answered
}
