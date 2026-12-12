package main

import (
	"crypto/rand"
	_ "embed"
	"encoding/hex"
	"errors"
	"html"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

//go:embed index.html
var page string

//go:embed style.css
var css string

//go:embed app.js
var js string

const lifetime = 7 * 24 * time.Hour
const maxSize = 12 + 10<<20 // nonce followed by ciphertext and authentication tag
var validID = regexp.MustCompile("^[a-f0-9]{32}$")

func main() {
	dir := os.Getenv("RUNTIME_DIRECTORY")
	if dir == "" {
		dir = "data"
	}
	dir = filepath.Join(dir, "secrets")
	if err := os.MkdirAll(dir, 0700); err != nil {
		log.Fatal(err)
	}
	if brand := os.Getenv("GONE_BRAND_NAME"); brand != "" {
		page = strings.Replace(page, "<title>Secret Sharing</title>", "<title>"+html.EscapeString(brand)+"</title>", 1)
	}
	if accent := os.Getenv("GONE_BRAND_ACCENT"); regexp.MustCompile(`^#[a-fA-F0-9]{6}/#[a-fA-F0-9]{6}$`).MatchString(accent) {
		css += "\n:root{--color-accent:light-dark(" + strings.ReplaceAll(accent, "/", ",") + ")}"
	}
	go func() {
		for {
			sweep(dir, time.Now())
			time.Sleep(time.Hour)
		}
	}()
	srv := http.Server{
		Addr: "127.0.0.1:3303", Handler: handler(dir),
		ReadHeaderTimeout: 5 * time.Second, ReadTimeout: time.Minute,
		WriteTimeout: time.Minute, IdleTimeout: 2 * time.Minute,
	}
	log.Fatal(srv.ListenAndServe())
}

func sweep(dir string, now time.Time) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		log.Print("cannot scan secret directory")
		return
	}
	for _, e := range entries {
		if !validID.MatchString(e.Name()) {
			continue
		}
		if info, err := e.Info(); err == nil && !now.Before(info.ModTime().Add(lifetime)) {
			if err := os.Remove(filepath.Join(dir, e.Name())); err != nil && !os.IsNotExist(err) {
				log.Print("cannot remove expired secret")
			}
		}
	}
}

func handler(dir string) http.Handler {
	pages := map[string]struct{ contentType, body string }{
		"/":          {"text/html; charset=utf-8", page},
		"/style.css": {"text/css", css},
		"/app.js":    {"text/javascript", js},
	}
	var limits limiter
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Cache-Control", "no-store")
		h.Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; img-src data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		path := r.URL.Path
		id, hasID := strings.CutPrefix(path, "/secret/")
		secret := hasID && validID.MatchString(id)
		if r.Method == "GET" || r.Method == "HEAD" {
			if path == "/readyz" || path == "/healthz" {
				if _, err := os.Stat(dir); err != nil {
					w.WriteHeader(503)
					return
				}
				io.WriteString(w, "ok\n")
				return
			}
			if secret {
				path = "/"
			}
			asset, ok := pages[path]
			if !ok {
				http.NotFound(w, r)
				return
			}
			h.Set("Content-Type", asset.contentType)
			io.WriteString(w, asset.body)
			return
		}
		if !secret && path != "/" {
			http.NotFound(w, r)
			return
		}
		// No CORS. A cross-origin form cannot set this header.
		if r.Header.Get("X-Secret") != "1" {
			w.WriteHeader(403)
			return
		}
		if r.Method != "POST" && !(secret && r.Method == "DELETE") {
			w.WriteHeader(405)
			return
		}
		if !limits.allow(r, !secret) {
			w.WriteHeader(429)
			return
		}
		if !secret {
			upload(w, r, dir)
			return
		}
		name := filepath.Join(dir, id)
		if r.Method == "DELETE" {
			if err := os.Remove(name); err != nil && !os.IsNotExist(err) {
				w.WriteHeader(500)
				return
			}
			w.WriteHeader(204)
			return
		}
		f, err := os.Open(name)
		if os.IsNotExist(err) {
			w.WriteHeader(404)
			return
		}
		if err != nil {
			w.WriteHeader(500)
			return
		}
		defer f.Close()
		info, err := f.Stat()
		if err != nil {
			w.WriteHeader(500)
			return
		}
		if time.Since(info.ModTime()) >= lifetime {
			w.WriteHeader(404)
			return
		}
		h.Set("Content-Type", "application/octet-stream")
		h.Set("Content-Length", strconv.FormatInt(info.Size(), 10))
		io.Copy(w, f)
	})
}

func upload(w http.ResponseWriter, r *http.Request, dir string) {
	var token [16]byte
	rand.Read(token[:])
	id := hex.EncodeToString(token[:])
	name := filepath.Join(dir, id)
	f, err := os.OpenFile(name, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		w.WriteHeader(500)
		return
	}
	n, err := io.Copy(f, http.MaxBytesReader(w, r.Body, maxSize))
	closeErr := f.Close()
	if err != nil || closeErr != nil || n < 29 {
		os.Remove(name)
		var tooBig *http.MaxBytesError
		switch {
		case errors.As(err, &tooBig):
			w.WriteHeader(413)
		case err != nil || closeErr != nil:
			w.WriteHeader(500)
		default:
			w.WriteHeader(400)
		}
		return
	}
	w.WriteHeader(201)
	io.WriteString(w, id)
}

// Caddy appends the client's address to X-Forwarded-For on the loopback listener.
type bucket struct {
	tokens float64
	last   time.Time
}
type limiter struct {
	sync.Mutex
	clients map[string]bucket
	cleanup time.Time
}

func (l *limiter) allow(r *http.Request, create bool) bool {
	ip, _, _ := net.SplitHostPort(r.RemoteAddr)
	if s := r.Header.Get("X-Forwarded-For"); ip == "127.0.0.1" && s != "" {
		if addr := net.ParseIP(strings.TrimSpace(s[strings.LastIndex(s, ",")+1:])); addr != nil {
			ip = addr.String()
		}
	}
	rate := 0.5
	if create {
		ip = "upload/" + ip
		rate = 1.0 / 6
	}
	l.Lock()
	defer l.Unlock()
	now := time.Now()
	if l.clients == nil {
		l.clients = make(map[string]bucket)
	}
	if now.After(l.cleanup) {
		for k, b := range l.clients {
			if now.Sub(b.last) > time.Minute {
				delete(l.clients, k)
			}
		}
		l.cleanup = now.Add(time.Minute)
	}
	b := l.clients[ip]
	b.tokens = min(10, b.tokens+now.Sub(b.last).Seconds()*rate)
	if b.tokens < 1 {
		return false
	}
	l.clients[ip] = bucket{b.tokens - 1, now}
	return true
}
