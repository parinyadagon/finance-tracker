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
