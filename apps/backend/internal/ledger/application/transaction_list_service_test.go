package application

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"finance-tracker/apps/api/internal/ledger/domain"
)

type transactionListReaderStub struct {
	owner   domain.UserID
	query   TransactionListQuery
	calls   int
	page    TransactionPageResult
	options TransactionFilterOptionsResult
	err     error
}

func TestTransactionListNormalizesCalendarDatesAndSearch(t *testing.T) {
	reader := &transactionListReaderStub{}
	_, err := NewTransactionListService(reader).ListTransactions(context.Background(), "owner-1", TransactionListInput{
		Search: "Cafe\u0301%_", From: "2026-09-28", To: "2026-09-28", Type: "transfer",
		AccountID: "AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA", CategoryID: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", Sort: "amount-asc", Page: 3, PageSize: 5,
	})
	q := reader.query
	if err != nil || q.Search != "Café%_" || q.AccountID != "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa" || q.From == nil || q.Until == nil || !q.From.Equal(time.Date(2026, 9, 27, 17, 0, 0, 0, time.UTC)) || !q.Until.Equal(time.Date(2026, 9, 28, 17, 0, 0, 0, time.UTC)) || q.Page != 3 || q.PageSize != 5 {
		t.Fatalf("query=%#v err=%v", q, err)
	}
}

func TestTransactionListInvalidInputsNeverReachReader(t *testing.T) {
	for _, tc := range []struct {
		name, field string
		input       TransactionListInput
	}{
		{"sort", "sort", TransactionListInput{Sort: "amount;DROP"}},
		{"type", "type", TransactionListInput{Type: "all"}},
		{"account", "accountId", TransactionListInput{AccountID: "bad"}},
		{"category", "categoryId", TransactionListInput{CategoryID: "bad"}},
		{"page", "page", TransactionListInput{Page: -1}},
		{"huge page", "page", TransactionListInput{Page: 2147483648}},
		{"size", "pageSize", TransactionListInput{PageSize: 101}},
		{"negative size", "pageSize", TransactionListInput{PageSize: -1}},
		{"invalid date", "from", TransactionListInput{From: "2026-02-30"}},
		{"date shape", "to", TransactionListInput{To: "2026-9-28"}},
		{"zero year", "from", TransactionListInput{From: "0000-01-01"}},
		{"reversed dates", "to", TransactionListInput{From: "2026-09-29", To: "2026-09-28"}},
		{"search length", "search", TransactionListInput{Search: strings.Repeat("ก", 501)}},
		{"invalid utf8", "search", TransactionListInput{Search: string([]byte{0xff})}},
		{"nul", "search", TransactionListInput{Search: "x\x00"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := &transactionListReaderStub{}
			_, err := NewTransactionListService(r).ListTransactions(context.Background(), "owner-1", tc.input)
			var validation *ValidationError
			if !errors.As(err, &validation) || len(validation.FieldErrors[tc.field]) == 0 || r.calls != 0 {
				t.Fatalf("err=%v reader=%#v", err, r)
			}
		})
	}
}

func TestTransactionListAndOptionsPreserveReadFailuresAndRejectMissingOwner(t *testing.T) {
	r := &transactionListReaderStub{err: errors.New("unavailable")}
	s := NewTransactionListService(r)
	if _, err := s.ListTransactions(context.Background(), "", TransactionListInput{}); err == nil || r.calls != 0 {
		t.Fatalf("missing owner err=%v calls=%d", err, r.calls)
	}
	if _, err := s.ReadFilterOptions(context.Background(), ""); err == nil || r.calls != 0 {
		t.Fatalf("missing owner err=%v calls=%d", err, r.calls)
	}
	if _, err := s.ListTransactions(context.Background(), "owner-1", TransactionListInput{}); !errors.Is(err, r.err) {
		t.Fatalf("error=%v", err)
	}
	if _, err := s.ReadFilterOptions(context.Background(), "owner-2"); !errors.Is(err, r.err) || r.owner != "owner-2" {
		t.Fatalf("err=%v owner=%s", err, r.owner)
	}
}

func (s *transactionListReaderStub) ListTransactions(_ context.Context, owner domain.UserID, q TransactionListQuery) (TransactionPageResult, error) {
	s.owner, s.query = owner, q
	s.calls++
	return s.page, s.err
}
func (s *transactionListReaderStub) ReadFilterOptions(_ context.Context, owner domain.UserID) (TransactionFilterOptionsResult, error) {
	s.owner = owner
	s.calls++
	return s.options, s.err
}

func TestTransactionListDefaultsAndOwner(t *testing.T) {
	reader := &transactionListReaderStub{page: TransactionPageResult{Items: []TransactionResult{{ID: "tx-1"}}, Total: 1}}
	result, err := NewTransactionListService(reader).ListTransactions(context.Background(), "owner-1", TransactionListInput{})
	if err != nil || len(result.Items) != 1 || result.Total != 1 || reader.owner != "owner-1" || reader.query.Sort != "newest" || reader.query.Page != 1 || reader.query.PageSize != 20 {
		t.Fatalf("result=%#v query=%#v owner=%s err=%v", result, reader.query, reader.owner, err)
	}
}
