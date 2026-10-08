package main

import (
	"go/types"
	"os"
	"strings"

	"golang.org/x/tools/go/analysis"
	"honnef.co/go/tools/analysis/facts/deprecated"
	"honnef.co/go/tools/lintcmd"
	"honnef.co/go/tools/staticcheck/sa1019"
)

// Staticcheck 0.8.1 omits trailing-comment deprecations on these Go 1.22 fields.
var astBindingFields = map[string][]string{"Ident": {"Obj"}, "File": {"Scope", "Unresolved"}}

var astDeprecations = &analysis.Analyzer{
	Name: "DEPR1001",
	Doc:  "reject deprecated go/ast binding fields omitted by upstream SA1019",
	Run: func(pass *analysis.Pass) (any, error) {
		for identifier, object := range pass.TypesInfo.Uses {
			field, ok := object.(*types.Var)
			if !ok || !field.IsField() || field.Pkg() == nil || field.Pkg().Path() != "go/ast" {
				continue
			}
			for owner, names := range astBindingFields {
				declaration := field.Pkg().Scope().Lookup(owner)
				if declaration == nil {
					continue
				}
				structure, ok := declaration.Type().Underlying().(*types.Struct)
				if !ok {
					continue
				}
				for index := 0; index < structure.NumFields(); index++ {
					if structure.Field(index) != field {
						continue
					}
					for _, name := range names {
						if name == field.Name() {
							pass.Reportf(identifier.Pos(), "go/ast.%s.%s is deprecated: use go/types bindings and parser.SkipObjectResolution", owner, name)
						}
					}
				}
			}
		}
		return nil, nil
	},
}

func projectPackage(pack *types.Package) bool {
	if pack == nil {
		return false
	}
	const module = "finance-tracker/apps/api"
	path := strings.TrimSuffix(strings.TrimSuffix(pack.Path(), ".test"), "_test")
	return path == module || strings.HasPrefix(path, module+"/")
}

var projectDeprecations = &analysis.Analyzer{
	Name:     "DEPR1002",
	Doc:      "reject deprecated project APIs skipped by upstream's dotless-module heuristic",
	Requires: []*analysis.Analyzer{deprecated.Analyzer},
	Run: func(pass *analysis.Pass) (any, error) {
		facts := pass.ResultOf[deprecated.Analyzer].(deprecated.Result)
		for identifier, object := range pass.TypesInfo.Uses {
			if function, ok := object.(*types.Func); ok {
				object = function.Origin()
			}
			if variable, ok := object.(*types.Var); ok {
				object = variable.Origin()
			}
			if !projectPackage(object.Pkg()) {
				continue
			}
			if annotation, found := facts.Objects[object]; found {
				pass.Reportf(identifier.Pos(), "%s.%s is deprecated: %s", object.Pkg().Path(), object.Name(), annotation.Msg)
			}
		}
		for _, file := range pass.Files {
			for _, imported := range file.Imports {
				var object types.Object = pass.TypesInfo.Implicits[imported]
				if imported.Name != nil {
					object = pass.TypesInfo.Defs[imported.Name]
				}
				packageName, ok := object.(*types.PkgName)
				if !ok || !projectPackage(packageName.Imported()) {
					continue
				}
				if annotation, found := facts.Packages[packageName.Imported()]; found {
					pass.Reportf(imported.Pos(), "%s is deprecated: %s", packageName.Imported().Path(), annotation.Msg)
				}
			}
		}
		return nil, nil
	},
}

func main() {
	command := lintcmd.NewCommand("deprecatedcheck")
	command.AddAnalyzers(sa1019.SCAnalyzer)
	command.AddBareAnalyzers(astDeprecations, projectDeprecations)
	command.ParseFlags(os.Args[1:])
	command.Run()
}
