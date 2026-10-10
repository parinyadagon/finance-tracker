package diagnostics

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"net"

	"github.com/jackc/pgx/v5/pgconn"
)

const maxInspectionNodes = 64

type failure struct {
	operation Operation
	cause     error
}

func Failure(operation Operation, cause error) error {
	return &failure{operation: normalize(operation), cause: cause}
}
func (e *failure) Error() string                     { return operations[e.operation].message }
func (e *failure) Unwrap() error                     { return e.cause }
func (e *failure) Format(state fmt.State, verb rune) { _, _ = io.WriteString(state, e.Error()) }
func (e *failure) LogValue() slog.Value              { return Inspect(e, Unknown).LogValue() }

type Summary struct {
	operation Operation
	category  string
}

func (s Summary) LogValue() slog.Value {
	if s.category == "" {
		s.category = "internal"
	}
	return slog.GroupValue(slog.String("operation", operations[s.operation].name), slog.String("category", s.category))
}
func (s Summary) Format(state fmt.State, verb rune) {
	_, _ = fmt.Fprintf(state, "%s: %s", operations[s.operation].name, s.category)
}

func Inspect(err error, fallback Operation) Summary {
	operation := normalize(fallback)
	category := operations[operation].category
	selected := false
	// A fixed budget bounds cycles and wide joins without comparing arbitrary error values.
	pending := []error{err}
	for visited := 0; len(pending) > 0 && visited < maxInspectionNodes; visited++ {
		current := pending[0]
		pending = pending[1:]
		if current == nil {
			continue
		}
		if wrapped, ok := current.(*failure); ok {
			if !selected || boundary(operation) {
				operation = wrapped.operation
				selected = true
				if category == "internal" || category == "configuration" {
					category = operations[operation].category
				}
			}
			if wrapped.operation == HTTPPanic {
				category = "panic"
			}
		}
		switch current {
		case context.DeadlineExceeded:
			if category != "panic" {
				category = "timeout"
			}
		case context.Canceled:
			if category != "timeout" && category != "panic" {
				category = "canceled"
			}
		default:
			if category != "timeout" && category != "canceled" && category != "panic" {
				switch value := current.(type) {
				case *pgconn.PgError:
					if category != "database_connection" {
						category = "database"
					}
					switch value.Code {
					case "08000", "08001", "08003", "08004", "08006", "08007", "08P01", "57P01", "57P02", "57P03":
						category = "database_connection"
					}
				case *pgconn.ConnectError:
					category = "database_connection"
				case net.Error:
					if value.Timeout() {
						category = "timeout"
					} else if category == "database" || category == "database_connection" {
						category = "database_connection"
					}
				}
			}
		}
		remaining := maxInspectionNodes - visited - 1 - len(pending)
		if remaining <= 0 {
			continue
		}
		switch value := current.(type) {
		case interface{ Unwrap() []error }:
			children := value.Unwrap()
			if len(children) > remaining {
				children = children[:remaining]
			}
			pending = append(pending, children...)
		case interface{ Unwrap() error }:
			pending = append(pending, value.Unwrap())
		}
	}
	return Summary{operation: operation, category: category}
}

func boundary(operation Operation) bool {
	switch operation {
	case HealthReady, MigrateCommand, APIStopped, MigrationPrepareMigrationPrivileges, MigrationApplyRuntimeDatabaseGrants:
		return true
	}
	return false
}
