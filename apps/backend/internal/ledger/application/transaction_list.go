package application

import (
	"context"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"finance-tracker/apps/api/internal/ledger/domain"
	"golang.org/x/text/unicode/norm"
)

const DefaultTransactionPageSize = 20
const MaxTransactionPageSize = 100

// TransactionListInput contains browsing fields, without an owner selector.
type TransactionListInput struct {
	Search, From, To, Type, AccountID, CategoryID, Sort string
	Page, PageSize                                      int
}

// TransactionListQuery is the normalized read-port query. Until is exclusive.
type TransactionListQuery struct {
	Search, Type, AccountID, CategoryID, Sort string
	From, Until                               *time.Time
	Page, PageSize                            int
}

type TransactionPageResult struct {
	Items          []TransactionResult
	Total          int64
	Page, PageSize int
}

type TransactionFilterOption struct {
	ID, Name, Type string
	Archived       bool
}

type TransactionFilterOptionsResult struct {
	Accounts, Categories []TransactionFilterOption
}

type TransactionListReader interface {
	ListTransactions(context.Context, domain.UserID, TransactionListQuery) (TransactionPageResult, error)
	ReadFilterOptions(context.Context, domain.UserID) (TransactionFilterOptionsResult, error)
}

type TransactionListService struct{ reader TransactionListReader }

func NewTransactionListService(reader TransactionListReader) *TransactionListService {
	return &TransactionListService{reader: reader}
}

func (s *TransactionListService) ListTransactions(ctx context.Context, rawOwner string, input TransactionListInput) (TransactionPageResult, error) {
	owner, err := validatedOwnerID(rawOwner)
	if err != nil {
		return TransactionPageResult{}, err
	}
	q, err := normalizeTransactionListInput(input)
	if err != nil {
		return TransactionPageResult{}, err
	}
	return s.reader.ListTransactions(ctx, owner, q)
}

func normalizeTransactionListInput(input TransactionListInput) (TransactionListQuery, error) {
	q := TransactionListQuery{Search: norm.NFC.String(input.Search), Type: input.Type, AccountID: input.AccountID, CategoryID: input.CategoryID, Sort: input.Sort, Page: input.Page, PageSize: input.PageSize}
	if q.Sort == "" {
		q.Sort = "newest"
	}
	if q.Page == 0 {
		q.Page = 1
	}
	if q.PageSize == 0 {
		q.PageSize = DefaultTransactionPageSize
	}
	fields := map[string][]string{}
	invalid := func(field string) { fields[field] = []string{"invalid"} }
	if !utf8.ValidString(input.Search) || strings.ContainsRune(q.Search, '\x00') || utf8.RuneCountInString(q.Search) > 500 {
		invalid("search")
	}
	switch q.Sort {
	case "newest", "oldest", "amount-desc", "amount-asc":
	default:
		invalid("sort")
	}
	switch q.Type {
	case "", "income", "expense", "transfer", "adjustment":
	default:
		invalid("type")
	}
	if q.AccountID != "" {
		if id, ok := canonicalTransactionUUID(q.AccountID); ok {
			q.AccountID = id
		} else {
			invalid("accountId")
		}
	}
	if q.CategoryID != "" {
		if id, ok := canonicalTransactionUUID(q.CategoryID); ok {
			q.CategoryID = id
		} else {
			invalid("categoryId")
		}
	}
	if q.Page < 1 || int64(q.Page) > 2147483647 {
		invalid("page")
	}
	if q.PageSize < 1 || q.PageSize > MaxTransactionPageSize {
		invalid("pageSize")
	}
	location, err := time.LoadLocation("Asia/Bangkok")
	if err != nil {
		return TransactionListQuery{}, errors.New("transaction list timezone unavailable")
	}
	parseDate := func(raw, field string) *time.Time {
		if raw == "" {
			return nil
		}
		d, err := time.ParseInLocation("2006-01-02", raw, location)
		if err != nil || len(raw) != 10 || d.Year() < 1 || d.Year() > 9999 {
			invalid(field)
			return nil
		}
		return &d
	}
	q.From = parseDate(input.From, "from")
	to := parseDate(input.To, "to")
	if to != nil {
		if q.From != nil && to.Before(*q.From) {
			invalid("to")
		}
		until := to.AddDate(0, 0, 1).UTC()
		q.Until = &until
	}
	if q.From != nil {
		from := q.From.UTC()
		q.From = &from
	}
	if len(fields) > 0 {
		return TransactionListQuery{}, &ValidationError{FieldErrors: fields}
	}
	return q, nil
}

func (s *TransactionListService) ReadFilterOptions(ctx context.Context, rawOwner string) (TransactionFilterOptionsResult, error) {
	owner, err := validatedOwnerID(rawOwner)
	if err != nil {
		return TransactionFilterOptionsResult{}, err
	}
	return s.reader.ReadFilterOptions(ctx, owner)
}
