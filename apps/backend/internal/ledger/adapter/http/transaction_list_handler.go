package ledgerhttp

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"strconv"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/webcookie"
	"github.com/labstack/echo/v5"
)

type TransactionListUseCase interface {
	ListTransactions(context.Context, string, application.TransactionListInput) (application.TransactionPageResult, error)
	ReadFilterOptions(context.Context, string) (application.TransactionFilterOptionsResult, error)
}

func RegisterTransactionList(server *echo.Echo, list TransactionListUseCase, sessions CurrentSessionLookup, cookies webcookie.Policy) {
	server.GET("/api/transactions", func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		input, err := parseTransactionListQuery(c.Request().URL.RawQuery)
		if err != nil {
			return publicTransactionListError(err)
		}
		page, err := list.ListTransactions(c.Request().Context(), owner, input)
		if err != nil {
			return publicTransactionListError(err)
		}
		items := make([]TransactionSummaryResponse, len(page.Items))
		for i, t := range page.Items {
			items[i] = transactionSummary(t)
		}
		end := (int64(page.Page)-1)*int64(page.PageSize) + int64(len(items))
		return c.JSON(http.StatusOK, TransactionPageResponse{Items: items, Total: strconv.FormatInt(page.Total, 10), Page: int32(page.Page), PageSize: int32(page.PageSize), HasNextPage: end < page.Total})
	})
	server.GET("/api/transactions/filter-options", func(c *echo.Context) error {
		owner, err := authenticatedOwner(c, sessions, cookies)
		if err != nil {
			return err
		}
		if c.Request().URL.RawQuery != "" {
			return publicTransactionListError(&application.ValidationError{FieldErrors: map[string][]string{"query": {"invalid"}}})
		}
		result, err := list.ReadFilterOptions(c.Request().Context(), owner)
		if err != nil {
			return publicTransactionListError(err)
		}
		return c.JSON(http.StatusOK, TransactionFilterOptionsResponse{Accounts: filterOptions(result.Accounts), Categories: filterOptions(result.Categories)})
	})
}

func filterOptions(options []application.TransactionFilterOption) []TransactionFilterOptionResponse {
	result := make([]TransactionFilterOptionResponse, len(options))
	for i, o := range options {
		result[i] = TransactionFilterOptionResponse{ID: o.ID, Name: o.Name, Type: o.Type, Archived: o.Archived}
	}
	return result
}

func parseTransactionListQuery(raw string) (application.TransactionListInput, error) {
	values, err := url.ParseQuery(raw)
	fields := map[string][]string{}
	if err != nil {
		fields["query"] = []string{"invalid"}
	}
	for key, v := range values {
		switch key {
		case "search", "from", "to", "type", "accountId", "categoryId", "sort", "page", "pageSize":
			if len(v) != 1 {
				fields[key] = []string{"invalid"}
			}
		default:
			fields["query"] = []string{"invalid"}
		}
	}
	input := application.TransactionListInput{Search: values.Get("search"), From: values.Get("from"), To: values.Get("to"), Type: values.Get("type"), AccountID: values.Get("accountId"), CategoryID: values.Get("categoryId"), Sort: values.Get("sort")}
	parseNumber := func(key string) int {
		if !values.Has(key) {
			return 0
		}
		raw := values.Get(key)
		n, e := strconv.ParseUint(raw, 10, 31)
		if e != nil || !transactionMoney.MatchString(raw) || n == 0 {
			fields[key] = []string{"invalid"}
			return 0
		}
		return int(n)
	}
	input.Page = parseNumber("page")
	input.PageSize = parseNumber("pageSize")
	if len(fields) > 0 {
		return application.TransactionListInput{}, &application.ValidationError{FieldErrors: fields}
	}
	return input, nil
}

func publicTransactionListError(err error) error {
	var validation *application.ValidationError
	if errors.As(err, &validation) {
		fields := map[string][]string{}
		for name, codes := range validation.FieldErrors {
			switch name {
			case "search", "from", "to", "type", "accountId", "categoryId", "sort", "page", "pageSize", "query":
				fields[name] = append([]string(nil), codes...)
			}
		}
		return httpapi.NewPublicError(http.StatusUnprocessableEntity, "VALIDATION_ERROR", fields)
	}
	return err
}
