package authhttp

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"time"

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
	server.POST("/api/auth/sign-up", func(c *echo.Context) error {
		var request SignUpRequest
		if err := decodeSignUpRequest(c.Request(), &request); err != nil {
			return echo.NewHTTPError(http.StatusBadRequest, "invalid request body")
		}
		clientIP, err := canonicalClientIP(c.Request(), trustForwardedClientIP)
		if err != nil {
			return err
		}
		result, err := signUp.SignUp(c.Request().Context(), application.SignUpCommand{
			Username:  request.Username,
			Email:     request.Email,
			Password:  request.Password,
			ClientIP:  clientIP,
			RequestID: c.Response().Header().Get("X-Request-ID"),
		})
		if err != nil {
			return err
		}
		c.SetCookie(cookies.Session(c.Request(), result.SessionToken, time.Now().Add(30*24*time.Hour)))
		return c.JSON(http.StatusCreated, SignUpResponse{Username: result.Username, Email: result.Email})
	})
}

func decodeSignUpRequest(request *http.Request, destination *SignUpRequest) error {
	decoder := json.NewDecoder(request.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(destination); err != nil {
		return err
	}
	if err := decoder.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		return fmt.Errorf("request body must contain exactly one JSON object")
	}
	return nil
}

func canonicalClientIP(request *http.Request, trustForwarded bool) (string, error) {
	if trustForwarded {
		forwarded := strings.TrimSpace(request.Header.Get("X-Forwarded-For"))
		if forwarded == "" || strings.Contains(forwarded, ",") {
			return "", echo.NewHTTPError(http.StatusBadRequest, "invalid forwarded client address")
		}
		parsed := net.ParseIP(forwarded)
		if parsed == nil {
			return "", echo.NewHTTPError(http.StatusBadRequest, "invalid forwarded client address")
		}
		return parsed.String(), nil
	}
	host, _, err := net.SplitHostPort(request.RemoteAddr)
	if err != nil {
		return "", echo.NewHTTPError(http.StatusBadRequest, "invalid client address")
	}
	parsed := net.ParseIP(host)
	if parsed == nil {
		return "", echo.NewHTTPError(http.StatusBadRequest, "invalid client address")
	}
	return parsed.String(), nil
}
