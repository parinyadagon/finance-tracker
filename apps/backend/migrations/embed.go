package migrations

import "embed"

// Files contains the forward-only SQL migration set compiled into the migrator.
//
//go:embed *.sql
var Files embed.FS

const LatestVersion int64 = 8
