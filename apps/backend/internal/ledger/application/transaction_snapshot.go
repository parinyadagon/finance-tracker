package application

func stringValueOrEmpty(value *string) string {
	if value == nil {
		return ""
	}
	return *value
}

func sameTransactionReferenceSnapshot(a, b TransactionDetailResult) bool {
	return a.Type == b.Type && a.Version == b.Version && stringValueOrEmpty(a.SourceAccountID) == stringValueOrEmpty(b.SourceAccountID) && stringValueOrEmpty(a.DestinationAccountID) == stringValueOrEmpty(b.DestinationAccountID) && stringValueOrEmpty(a.CategoryID) == stringValueOrEmpty(b.CategoryID)
}
