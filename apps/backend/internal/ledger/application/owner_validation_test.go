package application

import (
	"errors"
	"reflect"
	"strings"
	"testing"

	"finance-tracker/apps/api/internal/ledger/domain"
)

func TestOwnerValidationPreservesDistinctPolicies(t *testing.T) {
	upper := "ABCDEFAB-CDEF-0000-FFFF-ABCDEFABCDEF"
	for _, tc := range []struct {
		name, raw, loose, strict string
	}{
		{"opaque", "owner-1", "owner-1", ""},
		{"internal space", "Owner Name", "Owner Name", ""},
		{"uppercase UUID", upper, upper, strings.ToLower(upper)},
		{"zero UUID", "00000000-0000-0000-0000-000000000000", "00000000-0000-0000-0000-000000000000", "00000000-0000-0000-0000-000000000000"},
		{"empty", "", "", ""},
		{"leading space", " " + upper, "", ""},
		{"trailing space", upper + " ", "", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			for _, policy := range []struct {
				name string
				call func(string) (domain.UserID, error)
				want string
			}{{"domain", validatedOwnerID, tc.loose}, {"UUID", validatedUUIDOwnerID, tc.strict}} {
				t.Run(policy.name, func(t *testing.T) {
					owner, err := policy.call(tc.raw)
					if policy.want != "" {
						if err != nil || string(owner) != policy.want {
							t.Fatalf("owner=%q err=%v want=%q", owner, err, policy.want)
						}
						return
					}
					var validation *ValidationError
					if owner != "" || !errors.As(err, &validation) || !reflect.DeepEqual(validation.FieldErrors, map[string][]string{"userId": {"invalid"}}) {
						t.Fatalf("owner=%q err=%v", owner, err)
					}
				})
			}
		})
	}
}
