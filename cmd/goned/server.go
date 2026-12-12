package main

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"time"

	"github.com/andreyvit/secretsharing/internal/app"
	"github.com/andreyvit/secretsharing/internal/brand"
	"github.com/andreyvit/secretsharing/internal/config"
	"github.com/andreyvit/secretsharing/internal/httpx"
	"github.com/andreyvit/secretsharing/internal/i18n"
	"github.com/andreyvit/secretsharing/internal/janitor"
	"github.com/andreyvit/secretsharing/internal/metrics"
	"github.com/andreyvit/secretsharing/internal/store"
)

// shutdownTimeout bounds how long in-flight requests may take to finish once
// the process has been asked to stop.
const shutdownTimeout = 10 * time.Second

// buildService assembles the application service over the given storage.
//
// Parameters:
//   - idx: metadata index for secrets.
//   - blobs: filesystem storage for external payloads.
//   - cfg: configuration supplying size and claim limits.
//   - clock: time source.
//
// Returns:
//   - *app.Service: the configured service (Metrics left unset).
func buildService(idx store.Index, blobs store.BlobStorage, cfg *config.Config, clock app.Clock) *app.Service {
	st := store.New(idx, blobs, clock, cfg.InlineMaxBytes)
	svc := &app.Service{Store: st, Clock: clock, MaxBytes: cfg.MaxBytes, ClaimLease: cfg.ClaimLease}
	if _, ok := idx.(store.RequestIndex); ok {
		svc.Requests = st
	}
	return svc
}

// buildHandler wires the HTTP handler with templates, static assets and a readiness probe.
//
// Parameters:
//   - cfg: configuration supplying size and TTL limits and the policy.
//   - svc: application service backing the API.
//   - db: database used by the readiness probe.
//   - blobDir: blob directory used by the readiness probe.
//   - tmpls: parsed page templates; errorPage may be nil.
//   - assets: filesystem served under /static.
//
// Returns:
//   - *httpx.Handler: the configured handler; call Router to mount routes.
func buildHandler(cfg *config.Config, svc *app.Service, db *sql.DB, blobDir string, tmpls *templates, assets fs.FS) *httpx.Handler {
	h := httpx.New(svc, cfg.MaxBytes, readinessCheck(db, blobDir))
	h.IndexTmpl = tmpls.index
	h.AboutTmpl = tmpls.about
	h.SecretTmpl = tmpls.secret
	h.ManageTmpl = tmpls.manage
	h.RequestTmpl = tmpls.request
	h.RequestDetailTmpl = tmpls.requestDetail
	h.ReplyTmpl = tmpls.reply
	h.Requests = svc
	if tmpls.errorPage != nil {
		h.ErrorTmpl = tmpls.errorPage
	}
	h.I18n = tmpls.bundle
	h.Assets = http.FS(assets)
	h.Brand = tmpls.brand
	return h
}

// newServer builds the public HTTP server with conservative timeouts.
//
// Parameters:
//   - cfg: configuration supplying the listen address.
//   - handler: root handler to serve.
//
// Returns:
//   - *http.Server: the unstarted server.
func newServer(cfg *config.Config, handler http.Handler) *http.Server {
	// Headers must arrive quickly (slowloris defense); body read/write windows
	// are sized so a full MaxBytes payload succeeds on modest connections.
	return &http.Server{
		Addr:              cfg.Addr,
		ErrorLog:          newErrorLog(),
		Handler:           handler,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       60 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       120 * time.Second,
	}
}

// listenAndServe runs srv until it fails or ctx is canceled, in which case
// it shuts down gracefully, waiting up to shutdownTimeout for in-flight
// requests.
//
// Parameters:
//   - ctx: cancellation signal that triggers graceful shutdown.
//   - srv: the server to run.
//
// Returns:
//   - error: the listener error, or the shutdown error; nil on clean stop.
func listenAndServe(ctx context.Context, srv *http.Server) error {
	errCh := make(chan error, 1)
	go func() { errCh <- srv.ListenAndServe() }()
	select {
	case err := <-errCh:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return err
	case <-ctx.Done():
		return shutdownServer(srv)
	}
}

// shutdownServer gracefully stops srv, waiting up to shutdownTimeout.
//
// Parameters:
//   - srv: the server to stop.
//
// Returns:
//   - error: non-nil if in-flight requests did not finish in time.
func shutdownServer(srv *http.Server) error {
	ctx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
	defer cancel()
	return srv.Shutdown(ctx)
}

// components bundles the long-lived components assembled by run.
type components struct {
	cfg     *config.Config
	db      *sql.DB
	idx     store.Index
	blobDir string
	mgr     *metrics.Manager
	assets  fs.FS
}

// serve wires the service, janitor, rate limiters, and HTTP server, then blocks serving
// requests until the listener fails or ctx is canceled.
//
// Parameters:
//   - ctx: context for the janitor loop; canceling it stops the server.
//
// Returns:
//   - error: non-nil if blob storage, branding, templates, or the listener fail.
func (c *components) serve(ctx context.Context) error {
	blobs, err := newBlobStorage(c.blobDir)
	if err != nil {
		return err
	}
	bundle, err := i18n.Load(c.assets, "messages", i18n.Options{})
	if err != nil {
		return fmt.Errorf("load translations: %w", err)
	}
	br, err := brand.Load(c.cfg)
	if err != nil {
		return err
	}
	tmpls, err := loadTemplatesFrom(c.assets, version, bundle, br)
	if err != nil {
		return err
	}
	clock := realClock{}
	svc := buildService(c.idx, blobs, c.cfg, clock)
	svc.Metrics = c.mgr
	janStore := store.New(c.idx, blobs, clock, c.cfg.InlineMaxBytes).WithMetrics(c.mgr)
	jan := janitor.New(janStore, c.mgr, janitor.Config{Interval: time.Minute, Logger: slog.Default()})
	jan.Start(ctx)
	defer jan.Stop()

	h := buildHandler(c.cfg, svc, c.db, c.blobDir, tmpls, c.assets)
	applyRateLimits(ctx, h, c.cfg, c.mgr)
	srv := newServer(c.cfg, h.Router())
	slog.Info("starting server", "addr", c.cfg.Addr, "pid", os.Getpid())
	return listenAndServe(ctx, srv)
}
