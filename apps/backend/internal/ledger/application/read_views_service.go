package application

type ReadService struct{ reader TransactionReader }

func NewReadService(reader TransactionReader) *ReadService { return &ReadService{reader: reader} }
