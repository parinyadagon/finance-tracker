package ledgerhttp

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"strconv"

	authapplication "finance-tracker/apps/api/internal/auth/application"
	ledgerapplication "finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/webcookie"

	"github.com/labstack/echo/v5"
)

const maxLedgerRequestBytes int64 = 16 << 10

var accountPathID = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

type CurrentSessionLookup interface {
	Lookup(context.Context, string) (authapplication.CurrentSession, error)
}

type LedgerUseCase interface {
	PrepareDefaultCategories(context.Context, string) error
	CreateFirstAccount(context.Context, string, ledgerapplication.CreateFirstAccountInput) (ledgerapplication.AccountResult, error)
	CreateAccount(context.Context, string, ledgerapplication.CreateAccountInput) (ledgerapplication.AccountResult, error)
	UpdateAccount(context.Context, string, string, ledgerapplication.UpdateAccountInput) (ledgerapplication.AccountResult, error)
	ListActiveAccounts(context.Context, string) ([]ledgerapplication.AccountResult, error)
}

func Register(server *echo.Echo, ledger LedgerUseCase, sessions CurrentSessionLookup, cookies webcookie.Policy) {
	server.POST("/api/onboarding/prepare", func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		c.Request().Body = http.MaxBytesReader(c.Response(), c.Request().Body, maxLedgerRequestBytes)
		body, err := io.ReadAll(c.Request().Body)
		if err != nil {
			var tooLarge *http.MaxBytesError
			if errors.As(err, &tooLarge) {
				return httpapi.NewPublicError(http.StatusRequestEntityTooLarge, "REQUEST_TOO_LARGE", nil)
			}
			return echo.ErrBadRequest
		}
		if len(body) != 0 {
			return echo.ErrBadRequest
		}
		if err := ledger.PrepareDefaultCategories(c.Request().Context(), owner); err != nil {
			return publicLedgerError(err)
		}
		return c.NoContent(http.StatusNoContent)
	})
	server.POST("/api/onboarding/complete", func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		var request CompleteOnboardingRequest
		if err := decodeAccountBody(c, &request); err != nil {
			return err
		}
		input, err := accountInput(request.Name, request.Type, request.OpeningBalanceMinor, request.TrackingStartDate)
		if err != nil {
			return err
		}
		result, err := ledger.CreateFirstAccount(c.Request().Context(), owner, input)
		if err != nil {
			return publicLedgerError(err)
		}
		return c.JSON(http.StatusCreated, accountSummary(result))
	})
	server.GET("/api/accounts", func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		accounts, err := ledger.ListActiveAccounts(c.Request().Context(), owner)
		if err != nil {
			return publicLedgerError(err)
		}
		response := make([]AccountSummaryResponse, len(accounts))
		for index := range accounts {
			response[index] = accountSummary(accounts[index])
		}
		return c.JSON(http.StatusOK, response)
	})
	server.POST("/api/accounts", func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		var request CreateAccountRequest
		if err := decodeAccountBody(c, &request); err != nil {
			return err
		}
		input, err := accountInput(request.Name, request.Type, request.OpeningBalanceMinor, request.TrackingStartDate)
		if err != nil {
			return err
		}
		result, err := ledger.CreateAccount(c.Request().Context(), owner, input)
		if err != nil {
			return publicLedgerError(err)
		}
		return c.JSON(http.StatusCreated, accountSummary(result))
	})
	server.PATCH("/api/accounts/:id", func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		accountID := c.Param("id")
		if !accountPathID.MatchString(accountID) {
			return echo.ErrNotFound
		}
		var request UpdateAccountRequest
		if err := decodeAccountBody(c, &request); err != nil {
			return err
		}
		input, err := accountInput(request.Name, request.Type, request.OpeningBalanceMinor, request.TrackingStartDate)
		if err != nil {
			return err
		}
		result, err := ledger.UpdateAccount(c.Request().Context(), owner, accountID,
			ledgerapplication.UpdateAccountInput{CreateAccountInput: input, Version: request.Version})
		if err != nil {
			var conflict *ledgerapplication.AccountConflictError
			if errors.As(err, &conflict) {
				return c.JSON(http.StatusConflict, AccountConflictResponse{
					Code: "RESOURCE_CONFLICT", Message: http.StatusText(http.StatusConflict),
					FieldErrors: map[string][]string{}, RequestID: c.Response().Header().Get("X-Request-ID"),
					CurrentVersion: conflict.Current.Version, CurrentAccount: accountSummary(conflict.Current),
				})
			}
			return publicLedgerError(err)
		}
		return c.JSON(http.StatusOK, accountSummary(result))
	})
}

func publicLedgerError(err error) error {
	var validation *ledgerapplication.ValidationError
	if errors.As(err, &validation) {
		fields := make(map[string][]string)
		for name, codes := range validation.FieldErrors {
			switch name {
			case "accountType":
				fields["type"] = append([]string(nil), codes...)
			case "name", "trackingStartDate", "openingBalanceMinor", "version":
				fields[name] = append([]string(nil), codes...)
			}
		}
		return httpapi.NewPublicError(http.StatusUnprocessableEntity, "VALIDATION_ERROR", fields)
	}
	if errors.Is(err, ledgerapplication.ErrOnboardingAlreadyCompleted) {
		return httpapi.NewPublicError(http.StatusConflict, "ONBOARDING_ALREADY_COMPLETED", nil)
	}
	if errors.Is(err, ledgerapplication.ErrOnboardingRequired) {
		return httpapi.NewPublicError(http.StatusConflict, "ONBOARDING_REQUIRED", nil)
	}
	if errors.Is(err, ledgerapplication.ErrAccountNameConflict) {
		return httpapi.NewPublicError(http.StatusUnprocessableEntity, "VALIDATION_ERROR", map[string][]string{
			"name": {"duplicate"},
		})
	}
	if errors.Is(err, ledgerapplication.ErrAccountNotFound) {
		return echo.ErrNotFound
	}
	return err
}

func decodeAccountBody(c *echo.Context, destination any) error {
	if err := decodeAccountRequest(c.Response(), c.Request(), destination); err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			return httpapi.NewPublicError(http.StatusRequestEntityTooLarge, "REQUEST_TOO_LARGE", nil)
		}
		return echo.ErrBadRequest
	}
	return nil
}

func accountInput(name, accountType, openingBalanceMinor, trackingStartDate string) (ledgerapplication.CreateAccountInput, error) {
	openingBalance, err := strconv.ParseInt(openingBalanceMinor, 10, 64)
	if err != nil {
		return ledgerapplication.CreateAccountInput{}, httpapi.NewPublicError(http.StatusUnprocessableEntity, "VALIDATION_ERROR", map[string][]string{
			"openingBalanceMinor": {"invalid"},
		})
	}
	return ledgerapplication.CreateAccountInput{
		Name: name, AccountType: accountType,
		OpeningBalanceMinor: openingBalance, TrackingStartDate: trackingStartDate,
	}, nil
}

func decodeAccountRequest(response http.ResponseWriter, request *http.Request, destination any) error {
	request.Body = http.MaxBytesReader(response, request.Body, maxLedgerRequestBytes)
	body, err := io.ReadAll(request.Body)
	if err != nil {
		return err
	}
	decoder := json.NewDecoder(bytes.NewReader(body))
	var payload json.RawMessage
	if err := decoder.Decode(&payload); err != nil {
		return err
	}
	if err := decoder.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		if err != nil {
			return err
		}
		return errors.New("request body must contain exactly one JSON object")
	}
	trimmed := bytes.TrimSpace(payload)
	if len(trimmed) == 0 || trimmed[0] != '{' {
		return errors.New("request body must be a JSON object")
	}
	objectDecoder := json.NewDecoder(bytes.NewReader(trimmed))
	objectDecoder.DisallowUnknownFields()
	return objectDecoder.Decode(destination)
}

func accountSummary(result ledgerapplication.AccountResult) AccountSummaryResponse {
	return AccountSummaryResponse{
		HasBeenUsed: result.HasBeenUsed,
		ID:          result.ID, Name: result.Name, Type: result.AccountType,
		OpeningBalanceMinor: strconv.FormatInt(result.OpeningBalanceMinor, 10),
		BalanceMinor:        strconv.FormatInt(result.BalanceMinor, 10),
		TrackingStartDate:   result.TrackingStartDate, Version: result.Version,
	}
}

func authenticatedOwner(c *echo.Context, sessions CurrentSessionLookup, cookies webcookie.Policy) (string, error) {
	cookie, err := c.Cookie(cookies.SessionName(c.Request()))
	if err != nil || cookie.Value == "" {
		return "", echo.ErrUnauthorized
	}
	current, err := sessions.Lookup(c.Request().Context(), cookie.Value)
	if err != nil {
		if errors.Is(err, authapplication.ErrUnauthenticated) {
			c.SetCookie(cookies.ExpiredSession(c.Request()))
			c.SetCookie(cookies.ExpiredCSRF(c.Request()))
			return "", echo.ErrUnauthorized
		}
		return "", err
	}
	if current.UserID == "" {
		return "", echo.ErrInternalServerError
	}
	return current.UserID, nil
}
