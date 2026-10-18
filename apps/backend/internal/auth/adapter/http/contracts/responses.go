package contracts

import (
	authhttp "finance-tracker/apps/api/internal/auth/adapter/http"
	"finance-tracker/apps/api/internal/platform/contractschema"
)

func CurrentSession() contractschema.Entry {
	return contractschema.For[authhttp.CurrentSessionResponse]("current-session", contractschema.ObjectProperties)
}

func LoginResponse() contractschema.Entry {
	return contractschema.For[authhttp.LoginResponse]("login-response", contractschema.ObjectProperties)
}

func SignUpResponse() contractschema.Entry {
	return contractschema.For[authhttp.SignUpResponse]("sign-up-response", contractschema.ObjectProperties)
}

func SignUpAvailability() contractschema.Entry {
	return contractschema.For[authhttp.SignUpAvailabilityResponse]("sign-up-availability", contractschema.ObjectProperties)
}
