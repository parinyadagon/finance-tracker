package health

import "context"

type schemaSet struct {
	checkers []SchemaChecker
}

// CombineSchemaCheckers preserves module ownership while exposing one readiness boundary.
func CombineSchemaCheckers(checkers ...SchemaChecker) SchemaChecker {
	copy := append([]SchemaChecker(nil), checkers...)
	return schemaSet{checkers: copy}
}

func (s schemaSet) CheckSchema(ctx context.Context) error {
	for _, checker := range s.checkers {
		if err := checker.CheckSchema(ctx); err != nil {
			return err
		}
	}
	return nil
}
