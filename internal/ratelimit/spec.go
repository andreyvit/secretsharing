// Package ratelimit implements per-client token-bucket rate limiting for the
// Gone HTTP API. It is pure logic with no HTTP dependencies: callers derive a
// client key with ClientKey and ask a Limiter whether a request may proceed.
// State is held in memory per process and is bounded in size.
package ratelimit

import "time"

// Rate is a request budget of Count requests per Per interval.
// The zero value means rate limiting is disabled.
type Rate struct {
	Count int
	Per   time.Duration
}

// Enabled reports whether the rate imposes a limit.
//
// Returns:
//   - bool: true when Count and Per are both positive.
func (r Rate) Enabled() bool {
	return r.Count > 0 && r.Per > 0
}

// PerSecond converts the rate into tokens per second.
//
// Returns:
//   - float64: tokens added per second; 0 when the rate is disabled.
func (r Rate) PerSecond() float64 {
	if !r.Enabled() {
		return 0
	}
	return float64(r.Count) / r.Per.Seconds()
}
