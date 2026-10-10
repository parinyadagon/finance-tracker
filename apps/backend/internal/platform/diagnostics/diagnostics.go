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
	evidence := causeEvidence{panic: operation == HTTPPanic, database: operations[operation].category == "database"}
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
			}
			evidence.panic = evidence.panic || wrapped.operation == HTTPPanic
			evidence.database = evidence.database || operations[wrapped.operation].category == "database"
		}
		switch current {
		case context.DeadlineExceeded:
			evidence.timeout = true
		case context.Canceled:
			evidence.canceled = true
		default:
			switch value := current.(type) {
			case *pgconn.PgError:
				evidence.database = true
				switch value.Code {
				case "08000", "08001", "08003", "08004", "08006", "08007", "08P01", "57P01", "57P02", "57P03":
					evidence.connection = true
				case "40P01":
					evidence.deadlock = true
				case "55P03":
					evidence.lockUnavailable = true
				case "57014":
					evidence.queryCanceled = true
				}
			case *pgconn.ConnectError:
				evidence.connection = true
			case net.Error:
				if value.Timeout() {
					evidence.timeout = true
				} else {
					evidence.network = true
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
	return Summary{operation: operation, category: evidence.category(operations[operation].category)}
}

type causeEvidence struct {
	panic, timeout, canceled                 bool
	database, connection, network            bool
	deadlock, lockUnavailable, queryCanceled bool
}

func (e causeEvidence) category(fallback string) string {
	switch {
	case e.panic:
		return "panic"
	case e.timeout:
		return "timeout"
	case e.canceled:
		return "canceled"
	case e.connection || e.network && e.database:
		return "database_connection"
	case e.deadlock:
		return "deadlock"
	case e.lockUnavailable:
		return "lock_unavailable"
	case e.queryCanceled:
		return "query_canceled"
	case e.database:
		return "database"
	default:
		return fallback
	}
}

func boundary(operation Operation) bool {
	switch operation {
	case HealthReady, MigrateCommand, APIStopped, MigrationPrepareMigrationPrivileges, MigrationApplyRuntimeDatabaseGrants:
		return true
	}
	return false
}
