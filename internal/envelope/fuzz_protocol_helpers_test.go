package envelope

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// readVectorFile decodes one test/vectors file into v.
//
// Parameters:
//   - tb: the test handle.
//   - name: file name under vectorDir.
//   - v: destination.
func readVectorFile(tb testing.TB, name string, v any) {
	tb.Helper()
	raw, err := os.ReadFile(filepath.Join(vectorDir, name)) // #nosec G304 -- fixed test path
	if err != nil {
		tb.Fatal(err)
	}
	if err := json.Unmarshal(raw, v); err != nil {
		tb.Fatal(err)
	}
}

//   - tb: the test handle.
//
// Returns the fragments.
func fragmentSeeds(tb testing.TB) []string {
	var out []string
	for _, name := range []string{"fragment_v1.json", "fragment_v3.json"} {
		var cases []struct {
			Input string `json:"input"`
		}
		readVectorFile(tb, name, &cases)
		for _, c := range cases {
			out = append(out, c.Input)
		}
	}
	return out
}

// linkSeeds returns secret links built from the fragment vectors, plus a
// few origin and path variants.
//
// Parameters:
//   - tb: the test handle.
//
// Returns the links.
func linkSeeds(tb testing.TB) []string {
	id := strings.Repeat("0123456789abcdef", 2)
	out := []string{
		"http://[::1]:8080/secret/" + id + "#v1:" + strings.Repeat("A", 43),
		"https://user@gone.example/secret/" + id + "#v1:" + strings.Repeat("A", 43),
		"https://gone.example/secret/" + id + "?x#v1:" + strings.Repeat("A", 43),
		"https://gone.example/a/secret/" + id + "#v1:" + strings.Repeat("A", 43),
	}
	for _, frag := range fragmentSeeds(tb) {
		out = append(out, "https://gone.example/secret/"+id+"#"+frag)
	}
	return out
}
