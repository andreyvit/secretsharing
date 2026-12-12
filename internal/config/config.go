// Package config holds the service policy and loads the site branding.
package config

import (
	"net/netip"
	"os"
	"strings"
	"time"

	"github.com/andreyvit/secretsharing/internal/ratelimit"
)

type Config struct {
	Addr, DataDir                      string
	InlineMaxBytes, MaxBytes           int64
	ClaimLease                         time.Duration
	RateBurst                          int
	CreateRate, ReadRate               ratelimit.Rate
	TrustedPrefixes                    []netip.Prefix
	BrandName, BrandLogo, BrandAccent  string
	ContactURL, ImprintURL, PrivacyURL string
	AccentLight, AccentDark            string
}

var DefaultAppConfig = Config{
	Addr:            "127.0.0.1:3303",
	DataDir:         "./data",
	InlineMaxBytes:  8192,
	MaxBytes:        10 << 20,
	ClaimLease:      2 * time.Minute,
	RateBurst:       10,
	CreateRate:      ratelimit.Rate{Count: 10, Per: time.Minute},
	ReadRate:        ratelimit.Rate{Count: 30, Per: time.Minute},
	TrustedPrefixes: []netip.Prefix{netip.MustParsePrefix("127.0.0.1/32")},
}

func Load() (*Config, error) {
	c := DefaultAppConfig
	if dir := os.Getenv("RUNTIME_DIRECTORY"); dir != "" {
		c.DataDir = dir
	}
	env := func(key string) string { return strings.TrimSpace(os.Getenv("GONE_" + key)) }
	c.BrandName = env("BRAND_NAME")
	if c.BrandName == "" {
		c.BrandName = "Secret Sharing"
	}
	c.BrandLogo = env("BRAND_LOGO")
	c.BrandAccent = env("BRAND_ACCENT")
	c.ContactURL = env("CONTACT_URL")
	c.ImprintURL = env("IMPRINT_URL")
	c.PrivacyURL = env("PRIVACY_URL")
	if err := validateBranding(&c); err != nil {
		return nil, err
	}
	return &c, nil
}
