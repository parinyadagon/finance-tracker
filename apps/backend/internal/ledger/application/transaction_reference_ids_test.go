package application

import (
	"reflect"
	"testing"
)

func TestReferenceIDsPreserveOrderingWithoutNormalization(t *testing.T) {
	input := []string{"b", "", "a", "A", "b", "A", ""}
	before := append([]string(nil), input...)
	if got := sortedUniqueReferenceIDs(input...); !reflect.DeepEqual(got, []string{"A", "a", "b"}) {
		t.Fatalf("IDs=%q", got)
	}
	if !reflect.DeepEqual(input, before) || len(sortedUniqueReferenceIDs("", "")) != 0 || len(sortedUniqueReferenceIDs()) != 0 {
		t.Fatalf("input changed or empty IDs retained: %q", input)
	}
}
