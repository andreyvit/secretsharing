package integration_test

import (
	"bytes"
	"os"
	"os/exec"
	"testing"
)

func withByte(b []byte, i int, v byte) []byte { c := bytes.Clone(b); c[i] = v; return c }

type jsFile struct {
	Name string `json:"name"`
	Type string `json:"type"`
	Data []byte `json:"data"`
}

// jsMsg is the interop bridge's request and reply shape (test/interop/interop.js).
type jsMsg struct {
	Op      string   `json:"op,omitempty"`
	Message string   `json:"message,omitempty"`
	Files   []jsFile `json:"files,omitempty"`
	Version uint8    `json:"version,omitempty"`
	Key     string   `json:"key,omitempty"`
	Nonce   []byte   `json:"nonce,omitempty"`
	Body    []byte   `json:"body,omitempty"`
	Private string   `json:"private,omitempty"`
}

// interopCase is one message shape exercised in both directions.
type interopCase struct {
	name    string
	message string
	files   []jsFile
}

var interopCases = []interopCase{
	{name: "v1 text", message: "hello across implementations ✓"},
	{name: "v1 files", message: "two files", files: []jsFile{
		{Name: "a.txt", Type: "text/plain", Data: []byte("alpha")},
		{Name: "b.bin", Type: "application/octet-stream", Data: []byte{0, 1, 2, 255}},
	}},
}

// requireNode returns the node binary, skipping the test when it is absent
// unless GONE_REQUIRE_NODE=1 (set in CI) makes that a failure.
//
// Parameters:
//   - t: the test.
//
// Returns:
//   - string: path to node.
func requireNode(t *testing.T) string {
	t.Helper()
	node, err := exec.LookPath("node")
	if err != nil {
		if os.Getenv("GONE_REQUIRE_NODE") == "1" {
			t.Fatal("node is required (GONE_REQUIRE_NODE=1)")
		}
		t.Skip("node not installed")
	}
	return node
}

// bridge runs one request through the browser code via the interop script.
//
// Parameters:
//   - t: the test.
//   - req: the request.
//
// Returns:
//   - jsMsg: the decoded reply.
func bridge(t *testing.T, req jsMsg) jsMsg {
	t.Helper()
	var reply jsMsg
	if code := runBridge(t, req, &reply); code != "" {
		t.Fatalf("interop %s: %s", req.Op, code)
	}
	return reply
}

// Parameters:
//   - t: the test.
//   - got: the bridge's open reply.
//   - want: the case that was sent.
func assertPayload(t *testing.T, got jsMsg, want interopCase) {
	t.Helper()
	if got.Message != want.message || len(got.Files) != len(want.files) {
		t.Fatalf("got %q with %d files", got.Message, len(got.Files))
	}
	for i, f := range want.files {
		if got.Files[i].Name != f.Name || !bytes.Equal(got.Files[i].Data, f.Data) {
			t.Fatalf("file %d: %q %q", i, got.Files[i].Name, got.Files[i].Data)
		}
	}
}
