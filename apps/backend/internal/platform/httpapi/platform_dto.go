package httpapi

// HealthResponse is the stable transport contract shared with the Frontend.
type HealthResponse struct {
	Status string `json:"status"`
}

// CSRFResponse is the safe bootstrap contract used by browser transports.
type CSRFResponse struct {
	Token string `json:"token"`
}

// ErrorResponse is the stable public error envelope shared with the Frontend.
type ErrorResponse struct {
	Code        string              `json:"code"`
	Message     string              `json:"message"`
	FieldErrors map[string][]string `json:"fieldErrors"`
	RequestID   string              `json:"requestId"`
}
