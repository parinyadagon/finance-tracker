package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"os/signal"
	"syscall"

	"finance-tracker/apps/api/internal/platform/config"
	"finance-tracker/apps/api/internal/platform/diagnostics"
	platformmigrations "finance-tracker/apps/api/internal/platform/migrations"
	"finance-tracker/apps/api/internal/platform/postgres"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, os.Args[1:], os.Getenv); err != nil {
		writeFailure(os.Stderr, err)
		os.Exit(1)
	}
}

func run(ctx context.Context, args []string, getenv func(string) string) error {
	if len(args) != 1 || (args[0] != "up" && args[0] != "status") {
		return errors.New("usage: migrate <up|status>")
	}
	cfg, err := config.LoadMigration(getenv)
	if err != nil {
		return err
	}
	db, err := postgres.Open(cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer db.Close()
	runner := platformmigrations.New(db.DB, cfg.RuntimeRole)
	if args[0] == "up" {
		count, err := runner.Up(ctx)
		if err != nil {
			return err
		}
		fmt.Printf("applied %d migration(s)\n", count)
		return nil
	}
	statuses, err := runner.Status(ctx)
	if err != nil {
		return err
	}
	for _, status := range statuses {
		fmt.Printf("%05d %s\n", status.Version, status.State)
	}
	return nil
}

func writeFailure(output io.Writer, err error) {
	fmt.Fprintln(output, err)
	slog.New(slog.NewJSONHandler(output, nil)).Error("migration_failed", "diagnostic", diagnostics.Inspect(err, diagnostics.MigrateCommand))
}
