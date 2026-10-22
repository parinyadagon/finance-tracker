package application

import (
	"sort"
)

func sortedUniqueReferenceIDs(values ...string) []string {
	set := map[string]bool{}
	for _, id := range values {
		if id != "" {
			set[id] = true
		}
	}
	out := make([]string, 0, len(set))
	for id := range set {
		out = append(out, id)
	}
	sort.Strings(out)
	return out
}
