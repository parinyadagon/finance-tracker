package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"path/filepath"

	"finance-tracker/apps/api/internal/platform/contractschema"
)

func main() {
	output := flag.String("output", "", "schema output directory")
	flag.Parse()
	if *output == "" || flag.NArg() != 0 {
		fmt.Fprintln(os.Stderr, "usage: contractschema -output directory")
		os.Exit(2)
	}
	if err := writeSchemas(*output); err != nil {
		fmt.Fprintln(os.Stderr, "contractschema:", err)
		os.Exit(1)
	}
}

func writeSchemas(output string) error {
	bundle, err := contractschema.Render(endpointRoots())
	if err != nil {
		return err
	}
	registry, err := json.MarshalIndent(bundle.Registry, "", "  ")
	if err != nil {
		return err
	}
	if err := os.MkdirAll(output, 0o755); err != nil {
		return err
	}
	for _, item := range bundle.Registry.Entries {
		if err := os.WriteFile(filepath.Join(output, item.Name+".json"), bundle.Schemas[item.Name], 0o644); err != nil {
			return err
		}
	}
	return os.WriteFile(filepath.Join(output, "registry.json"), append(registry, '\n'), 0o644)
}
