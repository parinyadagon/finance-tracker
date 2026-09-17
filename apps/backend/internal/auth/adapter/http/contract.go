package authhttp

// CurrentSessionResponse contains the display identity for an authenticated user.
type CurrentSessionResponse struct {
	Username string `json:"username"`
	Email    string `json:"email"`
}
