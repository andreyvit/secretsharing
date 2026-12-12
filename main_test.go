package main

import (
	"bytes"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestShare(t *testing.T) {
	dir := t.TempDir()
	app := handler(dir)
	payload := bytes.Repeat([]byte{42}, maxSize)
	do := func(method, path string, body []byte, status int) string {
		t.Helper()
		r := httptest.NewRequest(method, path, bytes.NewReader(body))
		r.Header.Set("X-Secret", "1")
		w := httptest.NewRecorder()
		app.ServeHTTP(w, r)
		if w.Code != status {
			t.Fatalf("%s %s: got %d, want %d", method, path, w.Code, status)
		}
		return w.Body.String()
	}
	do("POST", "/", payload[:28], 400)
	do("POST", "/", append(payload, 0), 413)
	id := do("POST", "/", payload, 201)
	path := "/secret/" + id
	entries, err := os.ReadDir(dir)
	if err != nil || len(entries) != 1 || entries[0].Name() != id {
		t.Fatalf("unexpected files: %v, %v", entries, err)
	}
	if do("GET", path, nil, 200) != page {
		t.Fatal("preview should only return HTML")
	}
	for range 2 {
		if do("POST", path, nil, 200) != string(payload) {
			t.Fatal("ciphertext changed")
		}
	}
	do("DELETE", path, nil, 204)
	do("POST", path, nil, 404)
	do("DELETE", path, nil, 204)
	id = do("POST", "/", payload[:30], 201)
	name := filepath.Join(dir, id)
	now := time.Now()
	if err := os.Chtimes(name, now, now.Add(-lifetime)); err != nil {
		t.Fatal(err)
	}
	do("POST", "/secret/"+id, nil, 404)
	fresh := do("POST", "/", payload[:30], 201)
	sweep(dir, now)
	entries, err = os.ReadDir(dir)
	if err != nil || len(entries) != 1 || entries[0].Name() != fresh {
		t.Fatal("cleanup failed", entries, err)
	}
}

func TestRoutes(t *testing.T) {
	app := handler(t.TempDir())
	for _, path := range []string{"/api/secret", "/about", "/request", "/main.go", "/secret/../main.go", "/data", "/secret/123"} {
		w := httptest.NewRecorder()
		app.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		if w.Code != 404 {
			t.Errorf("%s returned %d", path, w.Code)
		}
	}
	w := httptest.NewRecorder()
	app.ServeHTTP(w, httptest.NewRequest("POST", "/", nil))
	if w.Code != 403 {
		t.Fatal("accepted a plain form submission")
	}
}
