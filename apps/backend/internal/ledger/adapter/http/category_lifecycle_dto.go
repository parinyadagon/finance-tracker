package ledgerhttp

type CreateCategoryRequest struct {
	Type  string `json:"type"`
	Name  string `json:"name"`
	Color string `json:"color"`
	Icon  string `json:"icon"`
}
type EditCategoryRequest struct {
	Version int32  `json:"version"`
	Name    string `json:"name"`
	Color   string `json:"color"`
	Icon    string `json:"icon"`
}
type CategoryVersionRequest struct {
	Version int32 `json:"version"`
}
type ManagedCategoryResponse struct {
	ID            string `json:"id"`
	Type          string `json:"type"`
	Name          string `json:"name"`
	Color         string `json:"color"`
	Icon          string `json:"icon"`
	Version       int32  `json:"version"`
	Archived      bool   `json:"archived"`
	SystemDefault bool   `json:"systemDefault"`
	HasBeenUsed   bool   `json:"hasBeenUsed"`
}
type ManagedCategorySnapshotResponse struct {
	Category ManagedCategoryResponse `json:"category"`
}
type ManagedCategoriesResponse struct {
	Categories []ManagedCategoryResponse `json:"categories"`
}
type ManagedCategoryConflictResponse struct {
	Code            string                  `json:"code"`
	Message         string                  `json:"message"`
	FieldErrors     map[string][]string     `json:"fieldErrors"`
	RequestID       string                  `json:"requestId"`
	CurrentVersion  int32                   `json:"currentVersion"`
	CurrentCategory ManagedCategoryResponse `json:"currentCategory"`
}
