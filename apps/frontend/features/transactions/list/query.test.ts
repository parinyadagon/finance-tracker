import { describe, expect, it } from "vitest";
import { parseTransactionQuery, queryFromSearchParams, transactionQueryKey, transactionFilterQuery, transactionPageQuery } from "./query";

describe("Transaction URL query", () => {
  it("restores combined filters and page from a deep link without rounding values", () => {
    const url = new URLSearchParams("search=+%25+coffee+&from=2026-09-01&to=2026-09-30&type=expense&accountId=AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA&categoryId=bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb&sort=amount-desc&page=3&pageSize=50");
    const parsed = parseTransactionQuery(url);
    expect(parsed.valid).toBe(true);
    expect(parsed.values).toMatchObject({ search: " % coffee ", from: "2026-09-01", to: "2026-09-30", type: "expense", sort: "amount-desc", page: "3", pageSize: "50" });
    expect(new URLSearchParams(parsed.query).get("accountId")).toBe("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    expect(transactionQueryKey(url)).toBe(transactionQueryKey(new URLSearchParams(queryFromSearchParams(Object.fromEntries(url)))));
    expect(new URLSearchParams(transactionPageQuery(url, 4)).get("search")).toBe(" % coffee ");
    expect(new URLSearchParams(transactionFilterQuery({ ...parsed.values, search: "ใหม่" })).get("page")).toBeNull();
  });
  it("restores a canonical UUID selection so an uppercase deep link selects the owner's option", () => {
    const parsed = parseTransactionQuery(new URLSearchParams("accountId=AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA&categoryId=BBBBBBBB-BBBB-4BBB-8BBB-BBBBBBBBBBBB"));
    expect(parsed.values.accountId).toBe("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    expect(parsed.values.categoryId).toBe("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
  });
  it("rejects ambiguous and invalid URLs while retaining the values for correction", () => {
    for (const query of ["page=0", "page=", "page=-1", "page=2147483648", "page=1.5", "pageSize=101", "pageSize=0", "sort=random", "type=budget", "from=2026-02-30", "from=0000-01-01", "from=2026-10-02&to=2026-10-01", "accountId=someone", "categoryId=someone", "search=a&search=b", "page=2&page=3", "private=value", `search=${"ก".repeat(501)}`, "search=%00"]) {
      expect(parseTransactionQuery(new URLSearchParams(query)).valid, query).toBe(false);
    }
    expect(parseTransactionQuery(new URLSearchParams("page=0")).values.page).toBe("0");
    expect(parseTransactionQuery(new URLSearchParams("private=value")).invalidFields).toEqual(["query"]);
    expect(parseTransactionQuery(new URLSearchParams()).values).toMatchObject({ sort: "newest", page: "1", pageSize: "20" });
    expect(parseTransactionQuery(new URLSearchParams("from=2024-02-29&to=9999-12-31&type=adjustment&page=2147483647&pageSize=100")).valid).toBe(true);
    expect(parseTransactionQuery(new URLSearchParams("search=e%CC%81")).query).toBe("search=%C3%A9");
    expect(queryFromSearchParams({ search: ["a", "b"], omitted: undefined })).toBe("search=a&search=b");
  });
});
