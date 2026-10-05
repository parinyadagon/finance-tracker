export function transactionReturnTo(value: unknown): string {
  if (typeof value !== "string" || !(value === "/transactions" || value.startsWith("/transactions?")) || value.includes("#") || value.includes("\\")) return "/transactions";
  return value;
}

export function transactionEditHref(id: string, query: string): string {
  const back = `/transactions${query ? `?${query}` : ""}`;
  return `/transactions/${encodeURIComponent(id)}/edit?returnTo=${encodeURIComponent(back)}`;
}
