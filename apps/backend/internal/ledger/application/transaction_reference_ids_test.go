package application

import (
	"reflect"
	"testing"
)

func TestReferenceIDsPreserveOrderingWithoutNormalization(t *testing.T) {
	input := []string{"b", "", "a", "A", "b", "A", ""}
	before := append([]string(nil), input...)
	if got := sortedEditIDs(input...); !reflect.DeepEqual(got, []string{"A", "a", "b"}) {
		t.Fatalf("IDs=%q", got)
	}
	if !reflect.DeepEqual(input, before) || len(sortedEditIDs("", "")) != 0 || len(sortedEditIDs()) != 0 {
		t.Fatalf("input changed or empty IDs retained: %q", input)
	}
}
