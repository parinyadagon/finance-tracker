package ledgerhttp

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"finance-tracker/apps/api/internal/platform/httpapi"

	"github.com/labstack/echo/v5"
)

const maxLedgerRequestBytes int64 = 16 << 10

func decodeJSONBody(c *echo.Context, destination any) error {
	if err := decodeJSONRequest(c.Response(), c.Request(), destination); err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			return httpapi.NewPublicError(http.StatusRequestEntityTooLarge, "REQUEST_TOO_LARGE", nil)
		}
		return echo.ErrBadRequest
	}
	return nil
}

func decodeJSONRequest(response http.ResponseWriter, request *http.Request, destination any) error {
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
