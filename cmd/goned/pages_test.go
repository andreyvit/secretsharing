package main

import (
	"database/sql"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/andreyvit/secretsharing/internal/brand"
	"github.com/andreyvit/secretsharing/internal/config"
	"github.com/andreyvit/secretsharing/internal/store/sqlite"
	wembed "github.com/andreyvit/secretsharing/web"
)

var (
	idAttr     = regexp.MustCompile(`\sid="([^"]+)"`)
	refAttr    = regexp.MustCompile(`\s(?:for|aria-labelledby|aria-describedby|aria-controls)="([^"]+)"`)
	useHref    = regexp.MustCompile(`<use href="#([^"]+)"`)
	assetRef   = regexp.MustCompile(`\s(?:src|href)="(/static/[^"]+)"`)
	inlineCode = regexp.MustCompile(`(?i)<script>|<style|\sstyle="|\son[a-z]+="|javascript:`)
)

type pageContractCase struct {
	path   string
	status int
	ids    []string
}

var sharedPageIDs = []string{"main", "theme-toggle", "i-waiting", "i-lock"}

var pageContractCases = []pageContractCase{
	{"/", http.StatusOK, []string{
		"create-secret", "compose", "secret", "drop-zone", "secret-files", "file-list",
		"size-warning", "size-warning-text", "upload-progress",
		"submit-error", "submit-error-content", "result", "result-heading", "share-link",
		"copy-link", "copy-status", "submit-hint",
	}},
	{"/secret/" + strings.Repeat("a", 32), http.StatusOK, []string{
		"view-open", "open-secret", "download-progress", "consume-status", "consume-error",
		"consume-error-text", "view-revealed", "revealed-heading", "ack-warning", "message-panel",
		"copy-secret", "secret-output", "copy-status", "file-section", "file-output-list",
		"download-all", "view-gone",
	}},
	{"/does-not-exist", http.StatusNotFound, nil},
}

// pageRouter builds the production router backed by the real embedded
// templates and assets, with a temporary SQLite index and the default policy.
//
// Parameters:
//   - t: the calling test; resources are released via t.Cleanup.
//
// Returns:
//   - http.Handler: the fully wired router.
func pageRouter(t *testing.T) http.Handler {
	t.Helper()
	return pageRouterWith(t, nil)
}

// pageRouterWith is pageRouter with a hook that adjusts the configuration,
// such as the operator policy or branding, before the templates and router
// are built.
//
// Parameters:
//   - t: the calling test; resources are released via t.Cleanup.
//   - adjust: changes the configuration; nil keeps it.
//
// Returns:
//   - http.Handler: the fully wired router.
func pageRouterWith(t *testing.T, adjust func(*config.Config)) http.Handler {
	t.Helper()
	tmp := t.TempDir()
	db, err := sql.Open("sqlite", filepath.Join(tmp, "gone.db"))
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })
	idx, err := sqlite.New(db)
	if err != nil {
		t.Fatalf("sqlite init: %v", err)
	}
	cfg := &config.Config{MaxBytes: 2048}
	if adjust != nil {
		adjust(cfg)
	}
	br, err := brand.Load(cfg)
	if err != nil {
		t.Fatalf("load brand: %v", err)
	}
	tmpls, err := loadTemplatesFrom(wembed.Assets, "v0.0.0-test", testBundle(t), br)
	if err != nil {
		t.Fatalf("load templates: %v", err)
	}
	svc := buildService(idx, stubBlobStorage{}, cfg, realClock{})
	return buildHandler(cfg, svc, db, tmp, tmpls, wembed.Assets).Router()
}

// get issues a GET against h and returns the status code and body.
//
// Parameters:
//   - h: the handler under test.
//   - path: the request path.
//
// Returns:
//   - int: the response status code.
//   - string: the response body.
func get(h http.Handler, path string) (int, string) {
	rr := httptest.NewRecorder()
	h.ServeHTTP(rr, httptest.NewRequest(http.MethodGet, path, nil))
	return rr.Code, rr.Body.String()
}

// idSet returns every id declared in body, failing the test on duplicates.
//
// Parameters:
//   - t: the calling test.
//   - body: the rendered HTML.
//
// Returns:
//   - map[string]bool: the set of declared ids.
func idSet(t *testing.T, body string) map[string]bool {
	t.Helper()
	ids := map[string]bool{}
	for _, m := range idAttr.FindAllStringSubmatch(body, -1) {
		if ids[m[1]] {
			t.Errorf("duplicate id %q", m[1])
		}
		ids[m[1]] = true
	}
	return ids
}

// TestPages_DOMContract renders every page through the real router.
//
// Parameters:
//   - t: the test handle.
func TestPages_DOMContract(t *testing.T) {
	h := pageRouter(t)
	assets := map[string]bool{}
	for _, p := range pageContractCases {
		t.Run(p.path, func(t *testing.T) {
			checkPageContract(t, h, p, assets)
		})
	}
	checkReferencedAssets(t, h, assets)
}

func TestRetiredRoutes(t *testing.T) {
	h := pageRouter(t)
	id := strings.Repeat("a", 32)
	for _, p := range []string{"/about", "/request", "/request/" + id, "/reply/" + id, "/manage/" + id, "/api/request", "/api/request/" + id, "/api/secret/" + id + "/status", "/api/secret/" + id + "/revoke"} {
		for _, method := range []string{"GET", "POST", "DELETE"} {
			w := httptest.NewRecorder()
			h.ServeHTTP(w, httptest.NewRequest(method, p, nil))
			if w.Code != http.StatusNotFound {
				t.Errorf("%s %s returned %d", method, p, w.Code)
			}
		}
	}
}
