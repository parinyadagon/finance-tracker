package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	authhttp "finance-tracker/apps/api/internal/auth/adapter/http"
	authpostgres "finance-tracker/apps/api/internal/auth/adapter/postgres"
	authapplication "finance-tracker/apps/api/internal/auth/application"
	"finance-tracker/apps/api/internal/platform/config"
	"finance-tracker/apps/api/internal/platform/health"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/postgres"
	"finance-tracker/apps/api/internal/platform/webcookie"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, logger); err != nil {
		// run returns only sanitized errors.
		logger.Error("api_stopped", "reason", err.Error())
		os.Exit(1)
	}
}

func run(ctx context.Context, logger *slog.Logger) error {
	cfg, err := config.Load(os.Getenv)
	if err != nil {
		return err
	}
	db, err := postgres.Open(cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer db.Close()
	schema := authpostgres.NewSchemaChecker(db)
	cookiePolicy := webcookie.NewPolicy(cfg.SecureCookies)
	handler := httpapi.New(health.New(db, schema, cfg.ReadinessTimeout), logger, httpapi.SecurityOptions{
		Cookies:        cookiePolicy,
		TrustedOrigins: cfg.TrustedOrigins,
	})
	authhttp.RegisterCurrentSession(handler,
		authapplication.NewCurrentSessionService(authpostgres.NewSessionRepository(db)), cookiePolicy)
	server := &http.Server{
		Addr: cfg.HTTPAddress, Handler: handler,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      10 * time.Second,
		IdleTimeout:       60 * time.Second,
		// net/http can include untrusted request data in its own diagnostics.
		ErrorLog: slog.NewLogLogger(slog.NewTextHandler(discardWriter{}, nil), slog.LevelError),
	}
	serveErrors := make(chan error, 1)
	go func() { serveErrors <- server.ListenAndServe() }()
	logger.Info("api_starting", "address", cfg.HTTPAddress)
	select {
	case err := <-serveErrors:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return errors.New("HTTP listener failed; check the configured address and port")
	case <-ctx.Done():
		logger.Info("api_shutdown_started")
		shutdownCtx, cancel := context.WithTimeout(context.Background(), cfg.ShutdownTimeout)
		defer cancel()
		if err := server.Shutdown(shutdownCtx); err != nil {
			_ = server.Close()
			return errors.New("HTTP shutdown deadline exceeded")
		}
		logger.Info("api_shutdown_complete")
		return nil
	}
}

type discardWriter struct{}

func (discardWriter) Write(p []byte) (int, error) { return len(p), nil }
