package config

import "testing"

func cleanGoneEnvForTest(t *testing.T) {
	t.Helper()
	for _, key := range []string{"BRAND_NAME", "BRAND_LOGO", "BRAND_ACCENT", "CONTACT_URL", "IMPRINT_URL", "PRIVACY_URL"} {
		t.Setenv("GONE_"+key, "")
	}
}
