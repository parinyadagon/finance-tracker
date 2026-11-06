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
	authpassword "finance-tracker/apps/api/internal/auth/adapter/password"
	authpostgres "finance-tracker/apps/api/internal/auth/adapter/postgres"
	authapplication "finance-tracker/apps/api/internal/auth/application"
	ledgerhttp "finance-tracker/apps/api/internal/ledger/adapter/http"
	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	ledgertoken "finance-tracker/apps/api/internal/ledger/adapter/token"
	ledgerworker "finance-tracker/apps/api/internal/ledger/adapter/worker"
	ledgerapplication "finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/config"
	"finance-tracker/apps/api/internal/platform/diagnostics"
	"finance-tracker/apps/api/internal/platform/health"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/idempotency"
	platformmigrations "finance-tracker/apps/api/internal/platform/migrations"
	"finance-tracker/apps/api/internal/platform/postgres"
	"finance-tracker/apps/api/internal/platform/webcookie"

	"github.com/jmoiron/sqlx"
	"github.com/labstack/echo/v5"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, logger); err != nil {
		logger.Error("api_stopped", "reason", err.Error(), "diagnostic", diagnostics.Inspect(err, diagnostics.APIStopped))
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
	handler, err := newAPIHandler(cfg, db, logger)
	if err != nil {
		return err
	}
	server := &http.Server{
		Addr: cfg.HTTPAddress, Handler: handler,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      10 * time.Second,
		IdleTimeout:       60 * time.Second,
		// net/http can include untrusted request data in its own diagnostics.
		ErrorLog: slog.NewLogLogger(slog.NewTextHandler(discardWriter{}, nil), slog.LevelError),
	}
	workerCtx, cancelWorker := context.WithCancel(ctx)
	workerDone := make(chan struct{})
	go func() {
		defer close(workerDone)
		ledgerworker.RunTransactionCleanup(workerCtx, ledgerpostgres.NewRepository(db), logger, time.Minute)
	}()
	defer func() {
		cancelWorker()
		select {
		case <-workerDone:
		case <-time.After(cfg.ShutdownTimeout):
			logger.Error("transaction_cleanup_shutdown_deadline")
		}
	}()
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

func newAPIHandler(cfg config.Config, db *sqlx.DB, logger *slog.Logger) (*echo.Echo, error) {
	const passwordHashConcurrency = 1

	schema := health.CombineSchemaCheckers(
		platformmigrations.NewSchemaChecker(db),
		authpostgres.NewSchemaChecker(db),
		ledgerpostgres.NewSchemaChecker(db),
		idempotency.NewSchemaChecker(db),
	)
	cookiePolicy := webcookie.NewPolicy(cfg.SecureCookies)
	handler := httpapi.New(health.New(db, schema, cfg.ReadinessTimeout), logger, httpapi.SecurityOptions{
		Cookies:        cookiePolicy,
		TrustedOrigins: cfg.TrustedOrigins,
		Maintenance:    cfg.AccessMode == "maintenance",
	})
	sessions := authapplication.NewCurrentSessionService(authpostgres.NewSessionRepository(db))
	authhttp.RegisterCurrentSession(handler, sessions, cookiePolicy)
	ratePolicy, err := authapplication.NewRateLimitPolicy(
		cfg.SignUpRateLimitAttempts,
		cfg.SignUpRateLimitWindow,
	)
	if err != nil {
		return nil, errors.New("Sign Up rate-limit configuration is invalid")
	}
	rateLimits := authapplication.NewRateLimitGuard(
		authpostgres.NewRateLimitRepository(db),
		authapplication.RateLimitHMACSecret(cfg.AuthRateLimitHMACSecret),
	)
	passwords, err := authpassword.NewArgon2PasswordHasher(passwordHashConcurrency)
	if err != nil {
		return nil, errors.New("password hasher configuration is invalid")
	}
	signUp := authapplication.NewSignUpService(
		cfg.SignUpEnabled,
		rateLimits,
		authpostgres.NewRegistrationRepository(db),
		passwords,
		ratePolicy,
	)
	authhttp.RegisterSignUp(handler, signUp, sessions, cookiePolicy, cfg.TrustForwardedClientIP)
	loginIPPolicy, err := authapplication.NewRateLimitPolicy(
		cfg.LoginIPRateLimitAttempts,
		cfg.LoginIPRateLimitWindow,
	)
	if err != nil {
		return nil, errors.New("Login IP rate-limit configuration is invalid")
	}
	loginAccountPolicy, err := authapplication.NewRateLimitPolicy(
		cfg.LoginAccountRateLimitAttempts,
		cfg.LoginAccountRateLimitWindow,
	)
	if err != nil {
		return nil, errors.New("Login account rate-limit configuration is invalid")
	}
	loginDelayPolicy, err := authapplication.NewProgressiveDelayPolicy(cfg.LoginDelayBase, cfg.LoginDelayMax)
	if err != nil {
		return nil, errors.New("Login delay configuration is invalid")
	}
	dummyHash, err := passwords.Hash(context.Background(), "dummy-login-password-never-used")
	if err != nil {
		return nil, errors.New("Login dummy password hash initialization failed")
	}
	login := authapplication.NewLoginService(
		rateLimits,
		authpostgres.NewLoginRepository(db),
		passwords,
		dummyHash,
		loginIPPolicy,
		loginAccountPolicy,
		loginDelayPolicy,
	)
	authhttp.RegisterLogin(handler, login, cookiePolicy, cfg.TrustForwardedClientIP)
	logout := authapplication.NewLogoutService(authpostgres.NewLogoutRepository(db))
	authhttp.RegisterLogout(handler, logout, cookiePolicy)
	changePassword := authapplication.NewChangePasswordService(
		authpostgres.NewPasswordChangeRepository(db),
		passwords,
	)
	authhttp.RegisterChangePassword(handler, changePassword, cookiePolicy)
	ledgerRepository := ledgerpostgres.NewRepository(db)
	accounts := ledgerapplication.NewAccountService(ledgerRepository, ledgerRepository)
	onboarding := ledgerapplication.NewOnboardingService(ledgerRepository)
	ledgerhttp.RegisterOnboarding(handler, onboarding, sessions, cookiePolicy)
	ledgerhttp.RegisterAccounts(handler, accounts, sessions, cookiePolicy)
	ledgerhttp.RegisterCategoryLifecycle(handler, ledgerapplication.NewCategoryLifecycleService(ledgerRepository), sessions, cookiePolicy)
	ledgerhttp.RegisterAccountLifecycle(handler, ledgerapplication.NewAccountLifecycleService(ledgerRepository), sessions, cookiePolicy)
	income := ledgerapplication.NewIncomeService(ledgerRepository, time.Now)
	ledgerhttp.RegisterIncome(handler, income, sessions, cookiePolicy)
	expense := ledgerapplication.NewExpenseService(ledgerRepository, time.Now)
	ledgerhttp.RegisterExpense(handler, expense, sessions, cookiePolicy)
	transfer := ledgerapplication.NewTransferService(ledgerRepository, time.Now)
	ledgerhttp.RegisterTransfer(handler, transfer, sessions, cookiePolicy)
	ledgerhttp.RegisterReadViews(handler, ledgerapplication.NewReadService(ledgerRepository), sessions, cookiePolicy)
	ledgerhttp.RegisterTransactionList(handler, ledgerapplication.NewTransactionListService(ledgerRepository), sessions, cookiePolicy)
	ledgerhttp.RegisterFormPreferences(handler, ledgerapplication.NewFormPreferencesService(ledgerRepository), sessions, cookiePolicy)
	edit := ledgerapplication.NewTransactionEditService(ledgerRepository, ledgerRepository, time.Now)
	ledgerhttp.RegisterTransactionEdit(handler, edit, sessions, cookiePolicy)
	ledgerhttp.RegisterAdjustmentReason(handler, edit, sessions, cookiePolicy)
	ledgerhttp.RegisterReconciliation(handler, ledgerapplication.NewReconciliationService(ledgerRepository), sessions, cookiePolicy)
	ledgerhttp.RegisterTransactionLifecycle(handler, ledgerapplication.NewTransactionLifecycleService(ledgerRepository, ledgertoken.UndoGenerator{}), sessions, cookiePolicy)
	return handler, nil
}

type discardWriter struct{}

func (discardWriter) Write(p []byte) (int, error) { return len(p), nil }
