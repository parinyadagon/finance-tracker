package authhttp

// ChangePasswordRequest contains the new password accepted for an authenticated user.
type ChangePasswordRequest struct {
	Password string `json:"password"`
}

// CurrentSessionResponse contains the display identity for an authenticated user.
type CurrentSessionResponse struct {
	Username string `json:"username"`
	Email    string `json:"email"`
}

// LoginRequest contains the only credentials accepted by Login.
type LoginRequest struct {
	Identifier string `json:"identifier"`
	Password   string `json:"password"`
}

// LoginResponse contains the authenticated user's display identity without credentials.
type LoginResponse struct {
	Username string `json:"username"`
	Email    string `json:"email"`
}

// SignUpAvailabilityResponse reports whether public registration is accepting requests.
type SignUpAvailabilityResponse struct {
	Enabled bool `json:"enabled"`
}

// SignUpRequest contains the only fields accepted by public registration.
type SignUpRequest struct {
	Username string `json:"username"`
	Email    string `json:"email"`
	Password string `json:"password"`
}

// SignUpResponse contains the new user's display identity without credentials.
type SignUpResponse struct {
	Username string `json:"username"`
	Email    string `json:"email"`
}
