package application

import (
	"context"
	"errors"
	"testing"
	"time"
)

func TestTransactionEditAcceptsTransferWithoutCategory(t *testing.T) {
	_, input, _ := newEditStub(t)
	input.Type, input.SourceAccountID, input.DestinationAccountID, input.CategoryID = "transfer", editAccount, incomeAccount, ""
	_, _, err := validateTransactionEdit(input)
	if err != nil {
		t.Fatalf("valid two-account Transfer was rejected: %v", err)
	}
}

func TestEditMissingOldOnlyReferenceDoesNotBlameNewTarget(t *testing.T) {
	for _, fail := range []string{"missing-account:" + incomeAccount, "missing-category:" + incomeCategory} {
		s, input, now := newEditStub(t)
		s.fail = fail
		_, err := NewTransactionEditService(s, s, func() time.Time { return now }).UpdateTransaction(context.Background(), incomeOwner, incomeID, input)
		var validation *ValidationError
		if err == nil || errors.As(err, &validation) || s.saved.ID() != "" || s.committed {
			t.Fatalf("old-only lookup=%s err=%v saved=%#v", fail, err, s.saved)
		}
	}
}
