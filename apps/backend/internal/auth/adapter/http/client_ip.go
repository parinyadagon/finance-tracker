package authhttp

import (
	"net"
	"net/http"
	"strings"

	"github.com/labstack/echo/v5"
)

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
