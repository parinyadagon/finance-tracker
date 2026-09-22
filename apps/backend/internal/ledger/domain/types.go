package domain

type AccountType string

const (
	AccountTypeCash    AccountType = "cash"
	AccountTypeBank    AccountType = "bank"
	AccountTypeEWallet AccountType = "e_wallet"
)

func ParseAccountType(raw string) (AccountType, error) {
	value := AccountType(raw)
	if !value.Valid() {
		return "", ErrInvalidAccountType
	}
	return value, nil
}

func (t AccountType) Valid() bool {
	switch t {
	case AccountTypeCash, AccountTypeBank, AccountTypeEWallet:
		return true
	default:
		return false
	}
}

type CategoryType string

const (
	CategoryTypeIncome  CategoryType = "income"
	CategoryTypeExpense CategoryType = "expense"
)

func ParseCategoryType(raw string) (CategoryType, error) {
	value := CategoryType(raw)
	if !value.Valid() {
		return "", ErrInvalidCategoryType
	}
	return value, nil
}

func (t CategoryType) Valid() bool {
	switch t {
	case CategoryTypeIncome, CategoryTypeExpense:
		return true
	default:
		return false
	}
}

type OpeningBalanceMinor int64

func NewOpeningBalanceMinor(value int64) OpeningBalanceMinor {
	return OpeningBalanceMinor(value)
}
