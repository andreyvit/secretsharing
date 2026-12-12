package integration_test

import (
	"bytes"
	"encoding/base64"
	"fmt"
	"strings"
	"testing"

	"github.com/andreyvit/secretsharing/internal/envelope"
)

// fragmentCase parses s with ParseFragment and crypto.js parseFragment.
//
// Parameters:
//   - name: case name.
//   - s: the raw fragment, without '#'.
//
// Returns the case.
func fragmentCase(name, s string) diffCase {
	return diffCase{
		name: name,
		goV: func(*testing.T) verdict {
			f, err := envelope.ParseFragment(s)
			return goVerdict(fmt.Sprintf("v%d %x", f.Version(), f.Key()), err)
		},
		js:      diffReq{Op: "fragment", Fragment: s},
		jsValue: func(_ *testing.T, r diffReply) string { return fmt.Sprintf("v%d %x", r.Version, r.Key) },
	}
}

// fragmentCases are secret-link fragment boundaries (docs/protocol.md §7).
//
// Returns the cases.
func fragmentCases() []diffCase {
	key := base64.RawURLEncoding.EncodeToString(bytes.Repeat([]byte{7}, 32))
	pad := func(prefix string, n int) string { return prefix + strings.Repeat("A", n-len(prefix)) }
	return []diffCase{
		fragmentCase("v1 valid", "v1:"+key),
		fragmentCase("v2 unsupported", "v2:"+key),
		fragmentCase("percent-encoded payload", "v1:%41"+key[2:]),
		fragmentCase("percent-encoded colon", "v1%3A"+key),
		fragmentCase("second #", "v1:"+key+"#"),
		fragmentCase("second # inside", "v1:"+key[:20]+"#"+key[20:]),
		fragmentCase("512 chars, unsupported version", pad("v9:", 512)),
		fragmentCase("513 chars, unsupported version", pad("v9:", 513)),
		fragmentCase("512 chars, v1", pad("v1:", 512)),
		fragmentCase("version 01", "v01:"+key),
		fragmentCase("version 0", "v0:"+key),
		fragmentCase("version 3", "v3:"+key),
		fragmentCase("version 255", "v255:"+key),
		fragmentCase("version 256", "v256:"+key),
		fragmentCase("payload 42 chars", "v1:"+key[:42]),
		fragmentCase("payload 44 chars", "v1:"+key+"A"),
		fragmentCase("payload non-canonical last char", "v1:"+key[:42]+"B"),
		fragmentCase("payload padded", "v1:"+key+"="),
		fragmentCase("payload standard alphabet", "v1:"+key[:41]+"+/"),
		fragmentCase("empty payload", "v1:"),
	}
}

// TestDifferentialFragments feeds the same fragments to the Go and JS
// fragment parsers and fails when they disagree.
//
// Parameters:
//   - t: the test.
func TestDifferentialFragments(t *testing.T) {
	runDiff(t, fragmentCases())
}
