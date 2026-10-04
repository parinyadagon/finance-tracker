import { expect, it } from "vitest";
import { prepareFormOptions } from "./form-preferences";
import { account, category } from "./fixtures.test-support";

it("preselects the active last account and uses the server frequency order without auto-selecting a category", () => {
  const frequent = { ...category, id: "frequent", name: "อาหาร" };
  const other = { ...account, id: "other", name: "ธนาคาร" };
  const options = prepareFormOptions({ accounts: [account, other], categories: [category, frequent], preferences: { lastAccountId: other.id, categoryIds: [frequent.id, category.id] } });
  expect(options.lastAccountId).toBe(other.id);
  expect(options.categories.map(({ id }) => id)).toEqual([frequent.id, category.id]);
});

it("handles missing history and stale hints without selecting inactive references or mutating API data", () => {
  const categories = [category];
  const options = prepareFormOptions({ accounts: [account], categories, preferences: { lastAccountId: "archived", categoryIds: ["archived-category"] } });
  expect(options.lastAccountId).toBe("");
  expect(options.categories).toEqual(categories);
  expect(options.categories).not.toBe(categories);
  expect(prepareFormOptions({ accounts: [], categories: [] })).toEqual({ accounts: [], categories: [], lastAccountId: "" });
});
