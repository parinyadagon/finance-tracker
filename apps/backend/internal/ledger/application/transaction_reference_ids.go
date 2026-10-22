package application

import (
	"sort"

	"finance-tracker/apps/api/internal/ledger/domain"
)

func validatedEditOwner(raw string) (domain.UserID, error) {
	owner, ok := canonicalUUID(raw)
	if !ok {
		return "", &ValidationError{FieldErrors: map[string][]string{"userId": {"invalid"}}}
	}
	return domain.UserID(owner), nil
}

func pointerValue(value *string) string {
	if value == nil {
		return ""
	}
	return *value
}

func sameEditReferences(a, b TransactionDetailResult) bool {
	return a.Type == b.Type && a.Version == b.Version && pointerValue(a.SourceAccountID) == pointerValue(b.SourceAccountID) && pointerValue(a.DestinationAccountID) == pointerValue(b.DestinationAccountID) && pointerValue(a.CategoryID) == pointerValue(b.CategoryID)
}

func sortedEditIDs(values ...string) []string {
	set := map[string]bool{}
	for _, id := range values {
		if id != "" {
			set[id] = true
		}
	}
	out := make([]string, 0, len(set))
	for id := range set {
		out = append(out, id)
	}
	sort.Strings(out)
	return out
}
