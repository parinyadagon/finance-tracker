package application

import (
	"fmt"

	"finance-tracker/apps/api/internal/ledger/domain"
)

type CategorySeed struct {
	Type          string
	Name          string
	ComparisonKey string
	Color         string
	Icon          string
	SystemDefault bool
}

var supportedCategoryColors = map[string]struct{}{
	"#0891B2": {}, "#0D9488": {}, "#16A34A": {}, "#2563EB": {},
	"#475569": {}, "#4F46E5": {}, "#737373": {}, "#7C3AED": {},
	"#9333EA": {}, "#B45309": {}, "#CA8A04": {}, "#DB2777": {},
	"#DC2626": {}, "#EA580C": {},
}

var supportedCategoryIcons = map[string]struct{}{
	"badge-dollar-sign":      {},
	"briefcase-business":     {},
	"bus":                    {},
	"chart-no-axes-combined": {},
	"circle-ellipsis":        {},
	"gift":                   {},
	"graduation-cap":         {},
	"heart-pulse":            {},
	"house":                  {},
	"landmark":               {},
	"lightbulb":              {},
	"popcorn":                {},
	"receipt":                {},
	"rotate-ccw":             {},
	"shopping-bag":           {},
	"sparkles":               {},
	"utensils":               {},
}

var defaultCategoryCatalog = []CategorySeed{
	newCategorySeed("income", "เงินเดือน", "#16A34A", "badge-dollar-sign", false),
	newCategorySeed("income", "โบนัส", "#CA8A04", "sparkles", false),
	newCategorySeed("income", "งานเสริม", "#2563EB", "briefcase-business", false),
	newCategorySeed("income", "ผลตอบแทนจากการลงทุน", "#0D9488", "chart-no-axes-combined", false),
	newCategorySeed("income", "ของขวัญ", "#DB2777", "gift", false),
	newCategorySeed("income", "เงินคืน", "#0891B2", "rotate-ccw", false),
	newCategorySeed("income", "อื่น ๆ", "#737373", "circle-ellipsis", true),
	newCategorySeed("expense", "อาหาร", "#EA580C", "utensils", false),
	newCategorySeed("expense", "เดินทาง", "#2563EB", "bus", false),
	newCategorySeed("expense", "ที่อยู่อาศัย", "#7C3AED", "house", false),
	newCategorySeed("expense", "ค่าสาธารณูปโภค", "#CA8A04", "lightbulb", false),
	newCategorySeed("expense", "ช้อปปิ้ง", "#DB2777", "shopping-bag", false),
	newCategorySeed("expense", "ความบันเทิง", "#9333EA", "popcorn", false),
	newCategorySeed("expense", "สุขภาพ", "#DC2626", "heart-pulse", false),
	newCategorySeed("expense", "การศึกษา", "#4F46E5", "graduation-cap", false),
	newCategorySeed("expense", "หนี้สิน", "#B45309", "landmark", false),
	newCategorySeed("expense", "ค่าธรรมเนียม", "#475569", "receipt", false),
	newCategorySeed("expense", "อื่น ๆ", "#737373", "circle-ellipsis", true),
}

func DefaultCategoryCatalog() []CategorySeed {
	return append([]CategorySeed(nil), defaultCategoryCatalog...)
}

func newCategorySeed(categoryType, name, color, icon string, systemDefault bool) CategorySeed {
	parsedType, typeErr := domain.ParseCategoryType(categoryType)
	parsedName, nameErr := domain.NewCategoryName(name)
	_, colorAllowed := supportedCategoryColors[color]
	_, iconAllowed := supportedCategoryIcons[icon]
	if typeErr != nil || nameErr != nil || !colorAllowed || !iconAllowed {
		panic(fmt.Sprintf("invalid default category %q", name))
	}
	return CategorySeed{
		Type:          string(parsedType),
		Name:          parsedName.Value(),
		ComparisonKey: parsedName.ComparisonKey(),
		Color:         color,
		Icon:          icon,
		SystemDefault: systemDefault,
	}
}
