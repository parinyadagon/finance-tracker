package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestDeprecatedGateCLI(t *testing.T) {
	name := "deprecatedcheck"
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	binary := filepath.Join(t.TempDir(), name)
	build := exec.Command("go", "build", "-o", binary, ".")
	if output, err := build.CombinedOutput(); err != nil {
		t.Fatalf("build gate: %v\n%s", err, output)
	}
	root := t.TempDir()
	write := func(path, text string) {
		t.Helper()
		filename := filepath.Join(root, path)
		if err := os.MkdirAll(filepath.Dir(filename), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filename, []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write("go.mod", "module example.com/deprecation-probe\n\ngo 1.27.1\n")
	write("legacy/legacy.go", `package legacy
// Deprecated: use Modern.
func Old() {}
func Modern() {}
type Service struct {
 // Deprecated: use Current.
 OldField int
 Current int
}
// Deprecated: use Run.
func (Service) OldMethod() {}
func (Service) Run() {}
`)
	write("retired/retired.go", "// Package retired provides the old API.\n//\n// Deprecated: use legacy.Modern.\npackage retired\nvar Value = 1\n")
	tests := []struct{ name, filename, code, rule string }{
		{"requested AST field", "probe.go", `package probe; import syntax "go/ast"; var identifier *syntax.Ident; var _ = identifier.Obj`, "DEPR1001"},
		{"promoted field", "probe.go", `package probe; import "go/ast"; type Wrapper struct { ast.Ident }; var wrapper Wrapper; var _ = wrapper.Obj`, "DEPR1001"},
		{"composite fields", "probe.go", `package probe; import "go/ast"; var _ = ast.Ident{Obj: nil}; var _ = ast.File{Scope:nil, Unresolved:nil}`, "DEPR1001"},
		{"modern and unrelated Obj", "probe.go", `package probe; import "go/ast"; import "go/types"; import "example.com/deprecation-probe/legacy"; var _ = ast.Ident{Name:"current"}; var _ types.Info; var _ = struct{ Obj int }{Obj:1}.Obj; var _ = legacy.Modern`, ""},
		{"imported symbols", "probe.go", `package probe; import alias "example.com/deprecation-probe/legacy"; var _ = alias.Old; var _ = alias.Service{}.OldField; var _ = alias.Service{}.OldMethod`, "SA1019"},
		{"deprecated package", "probe.go", `package probe; import "example.com/deprecation-probe/retired"; var _ = retired.Value`, "SA1019"},
		{"suppressed upstream diagnostic", "probe.go", "package probe\nimport \"example.com/deprecation-probe/legacy\"\n//lint:ignore SA1019 prove ignored diagnostics fail\nvar _ = legacy.Old\n", "SA1019"},
		{"suppressed supplemental diagnostic", "probe.go", "package probe\nimport \"go/ast\"\n//lint:file-ignore DEPR1001 prove ignored diagnostics fail\nvar _ = ast.Ident{Obj:nil}\n", "DEPR1001"},
		{"tests included", "probe_test.go", `package probe; import "go/ast"; var _ = ast.Ident{Obj:nil}`, "DEPR1001"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			write("probe.go", "package probe\n")
			write("probe_test.go", "package probe\n")
			write(test.filename, test.code)
			command := exec.Command(binary, "-checks=SA1019,DEPR1001", "-show-ignored", "-fail=all", "./...")
			command.Dir = root
			output, err := command.CombinedOutput()
			if test.rule == "" {
				if err != nil {
					t.Fatalf("modern API rejected: %v\n%s", err, output)
				}
			} else if err == nil || !strings.Contains(string(output), "("+test.rule+")") {
				t.Fatalf("want CLI failure with %s, got %v\n%s", test.rule, err, output)
			}
		})
	}
	write("go.mod", "module finance-tracker/apps/api/deprecation-probe\n\ngo 1.27.1\n")
	write("legacy/legacy.go", `package legacy
// Deprecated: use Modern.
func Old() {}
func Modern() {}
type Generic[T any] struct {
 // Deprecated: use Current.
 OldField T
 Current T
}
// Deprecated: use Run.
func (Generic[T]) OldMethod() {}
func (Generic[T]) Run() {}
`)
	projectCases := []struct{ name, code, rule string }{
		{"project imported function alias", `package probe; import alias "finance-tracker/apps/api/deprecation-probe/legacy"; var _ = alias.Old`, "DEPR1002"},
		{"project dot imported function", `package probe; import . "finance-tracker/apps/api/deprecation-probe/legacy"; var _ = Old`, "DEPR1002"},
		{"project same package function", "package probe\n// Deprecated: use modern.\nfunc old() {}\nfunc current() { old() }\n", "DEPR1002"},
		{"project generic method", `package probe; import "finance-tracker/apps/api/deprecation-probe/legacy"; func current() { legacy.Generic[int]{}.OldMethod() }`, "DEPR1002"},
		{"project generic field", `package probe; import "finance-tracker/apps/api/deprecation-probe/legacy"; var _ = legacy.Generic[int]{}.OldField`, "DEPR1002"},
		{"project deprecated package blank import", `package probe; import _ "finance-tracker/apps/api/deprecation-probe/retired"`, "DEPR1002"},
		{"project deprecated package import", `package probe; import "finance-tracker/apps/api/deprecation-probe/retired"; var _ = retired.Value`, "DEPR1002"},
		{"project declaration only and shadow", "package probe\n// Deprecated: use current.\nfunc old() {}\nfunc current(old func()) { old() }\n", ""},
		{"project modern methods", `package probe; import "finance-tracker/apps/api/deprecation-probe/legacy"; func current() { legacy.Modern(); legacy.Generic[int]{}.Run(); _ = legacy.Generic[int]{}.Current }`, ""},
		{"project ignored fact", "package probe\nimport \"finance-tracker/apps/api/deprecation-probe/legacy\"\n//lint:ignore DEPR1002 prove ignored project diagnostics fail\nvar _ = legacy.Old\n", "DEPR1002"},
	}
	for _, test := range projectCases {
		t.Run(test.name, func(t *testing.T) {
			write("probe.go", test.code)
			write("probe_test.go", "package probe\n")
			command := exec.Command(binary, "-checks=SA1019,DEPR1001,DEPR1002", "-show-ignored", "-fail=all", "./...")
			command.Dir = root
			output, err := command.CombinedOutput()
			if test.rule == "" {
				if err != nil {
					t.Fatalf("modern API rejected: %v\n%s", err, output)
				}
			} else if err == nil || !strings.Contains(string(output), "("+test.rule+")") {
				t.Fatalf("want CLI failure with %s, got %v\n%s", test.rule, err, output)
			}
		})
	}
}
