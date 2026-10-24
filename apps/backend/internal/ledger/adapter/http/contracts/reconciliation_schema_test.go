package contracts

import (
	"math"
	"regexp"
	"strconv"
	"testing"
)

func TestReconciliationBalancePatternMatchesExactSignedInt64(t *testing.T) {
	pattern := regexp.MustCompile(signedBalancePattern())
	for _, value := range []int64{math.MinInt64, math.MinInt64 + 1, -1000000000000000000, -1, 0, 1, 1000000000000000000, math.MaxInt64 - 1, math.MaxInt64} {
		if !pattern.MatchString(strconv.FormatInt(value, 10)) {
			t.Fatalf("valid int64 rejected %d", value)
		}
	}
	for _, value := range []string{"9223372036854775808", "-9223372036854775809", "9999999999999999999", "-9999999999999999999", "10000000000000000000", "-10000000000000000000", "+1", "-0", "01", "1.0", "1e3"} {
		if pattern.MatchString(value) {
			t.Fatalf("invalid int64 accepted %s", value)
		}
	}
}
