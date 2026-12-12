package main

import (
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/andreyvit/secretsharing/internal/config"
)

// testBrandName is the instance name the branded page tests use.
const testBrandName = "Acme Secrets"

var brandRef = regexp.MustCompile(`\s(?:src|href)="(/brand/[^"]+)"`)

// brandAll returns a config hook that sets every branding setting, with an
// SVG logo in a temporary file.
func brandAll(t *testing.T) func(*config.Config) {
	t.Helper()
	logo := filepath.Join(t.TempDir(), "logo.svg")
	if err := os.WriteFile(logo, []byte(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 1"/>`), 0o600); err != nil {
		t.Fatal(err)
	}
	return func(c *config.Config) {
		c.BrandName, c.BrandLogo, c.AccentLight, c.AccentDark = testBrandName, logo, "#1d4ed8", "#93c5fd"
		c.ContactURL, c.ImprintURL, c.PrivacyURL = "mailto:it@example.com", "https://example.com/imprint", "https://example.com/privacy"
	}
}

// TestPages_BrandedContract renders every page with full branding and runs
// the same DOM contract as the default pages: no inline code, declared ids
// and references, fingerprinted assets.
func TestPages_BrandedContract(t *testing.T) {
	h := pageRouterWith(t, brandAll(t))
	assets := map[string]bool{}
	for _, p := range pageContractCases {
		t.Run(p.path, func(t *testing.T) {
			checkPageContract(t, h, p, assets)
			_, body := get(h, p.path)
			refs := brandRef.FindAllStringSubmatch(body, -1)
			if len(refs) != 1 || strings.Contains(body, testBrandName) {
				t.Fatalf("want only the accent stylesheet, got %v", refs)
			}
			for _, m := range refs {
				if !strings.Contains(m[1], "?v=") {
					t.Errorf("%s has no fingerprint", m[1])
				}
				if code, _ := get(h, m[1]); code != http.StatusOK {
					t.Errorf("%s: status %d", m[1], code)
				}
			}
		})
	}
	checkReferencedAssets(t, h, assets)
}
