// Package web embeds the assets served by the self-contained binary.
package web

import "embed"

//go:embed *.tmpl.html css fonts img js messages/*.json
var Assets embed.FS
