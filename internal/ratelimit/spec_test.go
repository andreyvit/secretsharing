package ratelimit

import (
	"testing"
	"time"
)

func TestRateEnabledAndPerSecond(t *testing.T) {
	for _, tc := range []struct {
		name    string
		rate    Rate
		enabled bool
		perSec  float64
	}{
		{name: "zero", rate: Rate{}, enabled: false, perSec: 0},
		{name: "no interval", rate: Rate{Count: 5}, enabled: false, perSec: 0},
		{name: "negative count", rate: Rate{Count: -1, Per: time.Second}, enabled: false, perSec: 0},
		{name: "per second", rate: Rate{Count: 4, Per: time.Second}, enabled: true, perSec: 4},
		{name: "per minute", rate: Rate{Count: 30, Per: time.Minute}, enabled: true, perSec: 0.5},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := tc.rate.Enabled(); got != tc.enabled {
				t.Fatalf("Enabled() = %v, want %v", got, tc.enabled)
			}
			if got := tc.rate.PerSecond(); got != tc.perSec {
				t.Fatalf("PerSecond() = %v, want %v", got, tc.perSec)
			}
		})
	}
}
