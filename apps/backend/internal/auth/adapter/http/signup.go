package authhttp

import (
	"context"
	"net/http"

	"finance-tracker/apps/api/internal/auth/application"
	"finance-tracker/apps/api/internal/platform/webcookie"

	"github.com/labstack/echo/v5"
)

type SignUpUseCase interface {
	Availability() bool
	SignUp(context.Context, application.SignUpCommand) (application.SignUpResult, error)
}

func RegisterSignUp(
	server *echo.Echo,
	signUp SignUpUseCase,
	currentSession CurrentSessionLookup,
	cookies webcookie.Policy,
	trustForwardedClientIP bool,
) {
	server.GET("/api/auth/sign-up", func(c *echo.Context) error {
		return c.JSON(http.StatusOK, SignUpAvailabilityResponse{Enabled: signUp.Availability()})
	})
}
