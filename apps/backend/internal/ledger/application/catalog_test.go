package application

import (
	"fmt"
	"testing"
)

func TestDefaultCategoryCatalogIsCanonical(t *testing.T) {
	t.Parallel()

	expected := []CategorySeed{
		{Type: "income", Name: "เงินเดือน", Color: "#16A34A", Icon: "badge-dollar-sign"},
		{Type: "income", Name: "โบนัส", Color: "#CA8A04", Icon: "sparkles"},
		{Type: "income", Name: "งานเสริม", Color: "#2563EB", Icon: "briefcase-business"},
		{Type: "income", Name: "ผลตอบแทนจากการลงทุน", Color: "#0D9488", Icon: "chart-no-axes-combined"},
		{Type: "income", Name: "ของขวัญ", Color: "#DB2777", Icon: "gift"},
		{Type: "income", Name: "เงินคืน", Color: "#0891B2", Icon: "rotate-ccw"},
		{Type: "income", Name: "อื่น ๆ", Color: "#737373", Icon: "circle-ellipsis", SystemDefault: true},
		{Type: "expense", Name: "อาหาร", Color: "#EA580C", Icon: "utensils"},
		{Type: "expense", Name: "เดินทาง", Color: "#2563EB", Icon: "bus"},
		{Type: "expense", Name: "ที่อยู่อาศัย", Color: "#7C3AED", Icon: "house"},
		{Type: "expense", Name: "ค่าสาธารณูปโภค", Color: "#CA8A04", Icon: "lightbulb"},
		{Type: "expense", Name: "ช้อปปิ้ง", Color: "#DB2777", Icon: "shopping-bag"},
		{Type: "expense", Name: "ความบันเทิง", Color: "#9333EA", Icon: "popcorn"},
		{Type: "expense", Name: "สุขภาพ", Color: "#DC2626", Icon: "heart-pulse"},
		{Type: "expense", Name: "การศึกษา", Color: "#4F46E5", Icon: "graduation-cap"},
		{Type: "expense", Name: "หนี้สิน", Color: "#B45309", Icon: "landmark"},
		{Type: "expense", Name: "ค่าธรรมเนียม", Color: "#475569", Icon: "receipt"},
		{Type: "expense", Name: "อื่น ๆ", Color: "#737373", Icon: "circle-ellipsis", SystemDefault: true},
	}

	got := DefaultCategoryCatalog()
	if len(got) != len(expected) {
		t.Fatalf("catalog length = %d; want %d", len(got), len(expected))
	}
	seen := make(map[string]struct{}, len(got))
	for index := range expected {
		expected[index].ComparisonKey = expected[index].Name
		if got[index] != expected[index] {
			t.Fatalf("catalog[%d] = %#v; want %#v", index, got[index], expected[index])
		}
		key := fmt.Sprintf("%s/%s", got[index].Type, got[index].ComparisonKey)
		if _, duplicate := seen[key]; duplicate {
			t.Fatalf("duplicate canonical category %q", key)
		}
		seen[key] = struct{}{}
	}

	got[0].Name = "mutated"
	if fresh := DefaultCategoryCatalog(); fresh[0].Name != expected[0].Name {
		t.Fatal("catalog caller mutated shared state")
	}
}
