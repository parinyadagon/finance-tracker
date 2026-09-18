package authhttp_test

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	authhttp "finance-tracker/apps/api/internal/auth/adapter/http"
	"finance-tracker/apps/api/internal/auth/application"
	"finance-tracker/apps/api/internal/platform/health"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/webcookie"
)

type stubSignUpUseCase struct {
	enabled bool
	result  application.SignUpResult
	err     error
	calls   []application.SignUpCommand
}

func (s *stubSignUpUseCase) Availability() bool { return s.enabled }

func (s *stubSignUpUseCase) SignUp(_ context.Context, command application.SignUpCommand) (application.SignUpResult, error) {
	s.calls = append(s.calls, command)
	return s.result, s.err
}

func TestSignUpAvailabilityReflectsConfiguredToggle(t *testing.T) {
	for _, enabled := range []bool{true, false} {
		t.Run(map[bool]string{true: "enabled", false: "disabled"}[enabled], func(t *testing.T) {
			server := httpapi.New(
				health.New(available{}, available{}, time.Second),
				slog.New(slog.NewJSONHandler(&bytes.Buffer{}, nil)),
				httpapi.SecurityOptions{TrustedOrigins: []string{"http://127.0.0.1:3000"}},
			)
			useCase := &stubSignUpUseCase{enabled: enabled}
			authhttp.RegisterSignUp(server, useCase, nil, webcookie.NewPolicy(false), false)

			response := httptest.NewRecorder()
			server.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/api/auth/sign-up", nil))
			if response.Code != http.StatusOK {
				t.Fatalf("got %d: %s", response.Code, response.Body.String())
			}
			var payload authhttp.SignUpAvailabilityResponse
			if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
				t.Fatal(err)
			}
			if payload.Enabled != enabled || len(useCase.calls) != 0 {
				t.Fatalf("availability/calls = %v/%v; want %v/no calls", payload.Enabled, useCase.calls, enabled)
			}
		})
	}
}
