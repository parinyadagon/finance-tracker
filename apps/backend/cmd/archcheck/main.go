package main

import (
	"fmt"
	"go/ast"
	"go/parser"
	"go/scanner"
	"go/token"
	"go/types"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
)

const module = "finance-tracker/apps/api/"

type source struct {
	owner, layer, adapter string
}

type diagnostic struct {
	path, rule, message string
	line                int
}

func main() {
	root := "."
	if len(os.Args) == 2 {
		root = os.Args[1]
	} else if len(os.Args) != 1 {
		fmt.Fprintln(os.Stderr, "usage: archcheck [backend-root]")
		os.Exit(2)
	}
	diagnostics, err := check(root)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
	for _, d := range diagnostics {
		fmt.Fprintf(os.Stderr, "%s:%d: %s: %s\n", d.path, d.line, d.rule, d.message)
	}
	if len(diagnostics) != 0 {
		os.Exit(1)
	}
}

func classify(path string) (source, bool) {
	parts := strings.Split(path, "/")
	if len(parts) >= 2 && (parts[0] == "cmd" || parts[0] == "migrations") {
		return source{layer: "composition"}, true
	}
	if len(parts) >= 3 && parts[0] == "internal" && parts[1] == "platform" {
		return source{owner: "platform", layer: "platform"}, true
	}
	if len(parts) >= 4 && parts[0] == "internal" {
		switch parts[2] {
		case "domain", "application":
			return source{owner: parts[1], layer: parts[2]}, true
		case "adapter":
			if len(parts) >= 5 {
				return source{owner: parts[1], layer: "adapter", adapter: parts[3]}, true
			}
		}
	}
	return source{}, false
}

var purePackages = strings.Fields("bytes cmp container/heap container/list container/ring context crypto crypto/aes crypto/cipher crypto/des crypto/dsa crypto/ecdsa crypto/ed25519 crypto/elliptic crypto/hmac crypto/md5 crypto/rsa crypto/sha1 crypto/sha256 crypto/sha512 crypto/subtle crypto/x509 crypto/x509/pkix encoding encoding/ascii85 encoding/asn1 encoding/base32 encoding/base64 encoding/binary encoding/csv encoding/gob encoding/hex encoding/json encoding/pem encoding/xml errors fmt hash hash/adler32 hash/crc32 hash/crc64 hash/fnv io io/fs iter maps math math/big math/bits math/cmplx math/rand math/rand/v2 net/mail net/netip net/url path regexp regexp/syntax slices sort strconv strings sync sync/atomic time unicode unicode/utf8 unicode/utf16")

func pure(path string) bool {
	for _, allowed := range purePackages {
		if path == allowed {
			return true
		}
	}
	return strings.HasPrefix(path, "golang.org/x/text/")
}

var compositionTestImports = map[string]map[string]bool{
	"internal/ledger/adapter/postgres/reconciliation_repository_integration_test.go":        {"internal/ledger/adapter/token": true},
	"internal/ledger/adapter/postgres/reconciliation_http_integration_test.go":              {"internal/ledger/adapter/http": true, "internal/ledger/adapter/token": true},
	"internal/auth/adapter/postgres/session_creation_integration_test.go":                   {"internal/auth/adapter/http": true},
	"internal/ledger/adapter/postgres/expense_create_repository_http_integration_test.go":   {"internal/ledger/adapter/http": true},
	"internal/ledger/adapter/postgres/income_create_repository_http_integration_test.go":    {"internal/ledger/adapter/http": true},
	"internal/ledger/adapter/postgres/transaction_edit_repository_http_integration_test.go": {"internal/ledger/adapter/http": true},
	"internal/ledger/adapter/postgres/transaction_lifecycle_http_integration_test.go":       {"internal/ledger/adapter/http": true},
	"internal/ledger/adapter/postgres/transaction_lifecycle_integration_test.go":            {"internal/ledger/adapter/token": true},
	"internal/ledger/adapter/postgres/transfer_repository_integration_test.go":              {"internal/ledger/adapter/token": true},
	"internal/ledger/adapter/postgres/transfer_repository_http_integration_test.go":         {"internal/ledger/adapter/http": true, "internal/ledger/adapter/token": true},
	"internal/platform/postgres/connection_pool_integration_test.go": {
		"internal/auth/adapter/postgres": true,
	},
	"internal/platform/migrations/runner_integration_test.go": {
		"internal/auth/adapter/postgres": true, "internal/ledger/adapter/postgres": true,
	},
}

func allowed(from source, path, imported string) bool {
	if from.layer == "composition" {
		return true
	}
	if !strings.HasPrefix(imported, module) {
		return from.layer == "adapter" || from.layer == "platform" || pure(imported) || imported == "time/tzdata" || (from.layer == "application" && imported == "crypto/rand") || (strings.HasSuffix(path, "_test.go") && (imported == "testing" || imported == "reflect"))
	}
	local := strings.TrimPrefix(imported, module)
	if compositionTestImports[path][local] {
		return true
	}
	to, known := classify(local + "/package.go")
	if !known {
		return false
	}
	if from.layer == "platform" {
		return to.layer == "platform" || local == "migrations"
	}
	switch from.layer {
	case "domain":
		return from.owner == to.owner && to.layer == "domain"
	case "application":
		return to.layer == "application" || (from.owner == to.owner && to.layer == "domain") || local == "internal/platform/idempotency"
	case "adapter":
		return to.layer == "application" || to.layer == "platform" || (from.owner == to.owner && (to.layer == "domain" || (to.layer == "adapter" && from.adapter == to.adapter)))
	}
	return false
}

var idempotencyContract = map[string]bool{"Store": true, "Request": true, "Record": true, "ValidKey": true}

type bindingImporter struct{}

func (bindingImporter) Import(path string) (*types.Package, error) {
	parts := strings.Split(path, "/")
	pack := types.NewPackage(path, parts[len(parts)-1])
	pack.MarkComplete()
	return pack, nil
}

func importBindings(positions *token.FileSet, file *ast.File) *types.Info {
	info := &types.Info{Uses: make(map[*ast.Ident]types.Object)}
	config := types.Config{Importer: bindingImporter{}, Error: func(error) {}}
	_, _ = config.Check(file.Name.Name, positions, []*ast.File{file}, info)
	return info
}

func check(root string) ([]diagnostic, error) {
	var diagnostics []diagnostic
	for _, directory := range []string{"cmd", "internal", "migrations"} {
		err := filepath.WalkDir(filepath.Join(root, directory), func(filename string, entry fs.DirEntry, walkErr error) error {
			if walkErr != nil {
				return walkErr
			}
			if entry.Type()&os.ModeSymlink != 0 {
				return fmt.Errorf("source symlink is not supported: %s", filename)
			}
			if entry.IsDir() || !strings.HasSuffix(filename, ".go") {
				return nil
			}
			relative, err := filepath.Rel(root, filename)
			if err != nil {
				return err
			}
			path := filepath.ToSlash(relative)
			from, known := classify(path)
			if !known {
				diagnostics = append(diagnostics, diagnostic{path: path, line: 1, rule: "source-layout", message: "Go source must belong to composition, Platform, Domain, Application or an Adapter"})
			}
			positions := token.NewFileSet()
			file, parseErr := parser.ParseFile(positions, filename, nil, parser.AllErrors|parser.SkipObjectResolution)
			if parseErr != nil {
				line, message := 1, parseErr.Error()
				if errors, ok := parseErr.(scanner.ErrorList); ok && len(errors) > 0 {
					line, message = errors[0].Pos.Line, errors[0].Msg
				}
				diagnostics = append(diagnostics, diagnostic{path: path, line: line, rule: "parse", message: message})
				return nil
			}
			if !known {
				return nil
			}
			var bindings *types.Info
			for _, imported := range file.Imports {
				dependency, err := strconv.Unquote(imported.Path.Value)
				if err != nil {
					return err
				}
				if !allowed(from, path, dependency) {
					diagnostics = append(diagnostics, diagnostic{path: path, line: positions.Position(imported.Pos()).Line, rule: "dependency", message: "forbidden import " + dependency})
				}
				if from.layer != "application" || dependency != module+"internal/platform/idempotency" {
					continue
				}
				name := "idempotency"
				if imported.Name != nil {
					name = imported.Name.Name
				}
				if name == "." || name == "_" {
					diagnostics = append(diagnostics, diagnostic{path: path, line: positions.Position(imported.Pos()).Line, rule: "technical-contract", message: "idempotency contract requires a named import"})
					continue
				}
				if bindings == nil {
					bindings = importBindings(positions, file)
				}
				ast.Inspect(file, func(node ast.Node) bool {
					selector, ok := node.(*ast.SelectorExpr)
					if !ok {
						return true
					}
					identifier, ok := selector.X.(*ast.Ident)
					if !ok || identifier.Name != name {
						return true
					}
					object := bindings.Uses[identifier]
					packageName, isPackage := object.(*types.PkgName)
					if object == nil {
						diagnostics = append(diagnostics, diagnostic{path: path, line: positions.Position(node.Pos()).Line, rule: "technical-contract", message: "cannot resolve idempotency qualifier binding"})
					} else if isPackage && packageName.Imported().Path() == dependency && !idempotencyContract[selector.Sel.Name] {
						diagnostics = append(diagnostics, diagnostic{path: path, line: positions.Position(node.Pos()).Line, rule: "technical-contract", message: "Application may use only idempotency Store, Request, Record and ValidKey"})
					}
					return true
				})
			}
			return nil
		})
		if err != nil {
			return nil, err
		}
	}
	sort.Slice(diagnostics, func(i, j int) bool {
		a, b := diagnostics[i], diagnostics[j]
		if a.path != b.path {
			return a.path < b.path
		}
		if a.line != b.line {
			return a.line < b.line
		}
		return a.rule < b.rule
	})
	return diagnostics, nil
}
