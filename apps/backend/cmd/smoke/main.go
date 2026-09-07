// Command smoke probes the local Caddy endpoints with certificate verification.
// Explicit loopback dialing avoids depending on the OS resolver's .localhost support.
package main

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"time"
)

func main() {
	caPath := flag.String("ca", "", "path to the exported Caddy root certificate")
	mode := flag.String("mode", "both", "dev, preview or both")
	expected := flag.Int("ready-code", 200, "expected readiness status (200 or 503)")
	flag.Parse()
	if err := run(*caPath, *mode, *expected); err != nil {
		fmt.Fprintln(os.Stderr, "smoke:", err)
		os.Exit(1)
	}
}

func run(caPath, mode string, readyCode int) error {
	if readyCode != 200 && readyCode != 503 {
		return errors.New("ready-code must be 200 or 503")
	}
	modes := []string{mode}
	if mode == "both" {
		modes = []string{"dev", "preview"}
	} else if mode != "dev" && mode != "preview" {
		return errors.New("mode must be dev, preview or both")
	}
	pem, err := os.ReadFile(caPath)
	if err != nil {
		return errors.New("cannot read the Caddy root certificate")
	}
	roots := x509.NewCertPool()
	if !roots.AppendCertsFromPEM(pem) {
		return errors.New("invalid Caddy root certificate")
	}
	transport := &http.Transport{
		TLSClientConfig: &tls.Config{RootCAs: roots, MinVersion: tls.VersionTLS12},
		DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
			return (&net.Dialer{Timeout: time.Second}).DialContext(ctx, "tcp", "127.0.0.1:8443")
		},
	}
	defer transport.CloseIdleConnections()
	client := &http.Client{
		Transport: transport, Timeout: 3 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	for _, selected := range modes {
		base := "https://" + selected + ".finance-tracker.localhost:8443"
		for _, probe := range []struct {
			path string
			code int
			api  bool
		}{
			{"/api/health/live", 200, true},
			{"/api/health/ready", readyCode, true},
			{"/api/does-not-exist", 404, true},
			{"/", 404, false},
		} {
			var probeError error
			for attempt := 0; attempt < 30; attempt++ {
				probeError = check(client, base+probe.path, probe.code, probe.api)
				if probeError == nil {
					break
				}
				time.Sleep(250 * time.Millisecond)
			}
			if probeError != nil {
				return fmt.Errorf("%s %s: %w", selected, probe.path, probeError)
			}
		}
		fmt.Printf("%s: verified TLS, liveness, readiness=%d, routing and error envelope\n", selected, readyCode)
	}
	return nil
}

func check(client *http.Client, address string, expected int, api bool) error {
	response, err := client.Get(address)
	if err != nil {
		return errors.New("HTTPS request failed; check Caddy, the certificate and the API listener")
	}
	defer response.Body.Close()
	body, err := io.ReadAll(io.LimitReader(response.Body, 65536))
	if err != nil {
		return errors.New("cannot read the HTTP response")
	}
	if response.StatusCode != expected {
		return fmt.Errorf("expected HTTP %d, got %d", expected, response.StatusCode)
	}
	if response.Header.Get("Cache-Control") != "no-store" {
		return errors.New("missing no-store header")
	}
	if !api {
		return nil
	}
	id := response.Header.Get("X-Request-ID")
	if id == "" {
		return errors.New("missing API request ID")
	}
	var envelope struct {
		Status      string              `json:"status"`
		Code        string              `json:"code"`
		Message     string              `json:"message"`
		FieldErrors map[string][]string `json:"fieldErrors"`
		RequestID   string              `json:"requestId"`
	}
	if json.Unmarshal(body, &envelope) != nil {
		return errors.New("invalid JSON response")
	}
	if expected == 200 && envelope.Status != "ok" {
		return errors.New("invalid success payload")
	}
	if expected != 200 && (envelope.Code == "" || envelope.Message == "" ||
		envelope.FieldErrors == nil || envelope.RequestID != id) {
		return errors.New("invalid API error envelope")
	}
	if expected == 503 && envelope.Code != "SERVICE_NOT_READY" {
		return errors.New("readiness failure has the wrong error code")
	}
	return nil
}
