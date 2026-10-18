// @vitest-environment node
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { originals, generated } from "@/test/fixtures/auth-platform-validation";
import { directCases, jsonCases } from "@/tools/auth-platform-fixtures.mjs";

type ObjectState = { value: object; prototype: unknown; descriptors: PropertyDescriptorMap; extensible: boolean };

function graphState(root: unknown): ObjectState[] {
  const seen = new WeakSet<object>();
  const states: ObjectState[] = [];
  function visit(value: unknown) {
    if (value === null || typeof value !== "object" || seen.has(value)) return;
    seen.add(value);
    const prototype: unknown = Object.getPrototypeOf(value);
    const descriptors = Object.getOwnPropertyDescriptors(value);
    states.push({ value, prototype, descriptors, extensible: Object.isExtensible(value) });
    for (const descriptor of Object.values(descriptors)) {
      if ("value" in descriptor) visit(descriptor.value);
    }
    if (prototype !== Object.prototype && prototype !== Array.prototype) visit(prototype);
  }
  visit(root);
  return states;
}

describe("Auth and Platform baseline acceptance", () => {
  it("pins the captured pre-migration guards from main ab0272f", () => {
    const source = readFileSync("test/fixtures/auth-platform-baseline.ts", "utf8").replaceAll("\r\n", "\n");
    expect(createHash("sha256").update(source).digest("hex")).toBe("6b816f286c4e98718b665fe958bc86eaf92e43bf0224a23cbb62bdbe1b4030df");
  });

  it.each([...jsonCases, ...directCases()])("$guard retains $name", ({ guard, value, accepted }) => {
    const states = graphState(value);
    expect(originals[guard](value)).toBe(accepted);
    expect(generated[guard](value)).toBe(accepted);
    for (const state of states) {
      expect(Object.getOwnPropertyDescriptors(state.value)).toEqual(state.descriptors);
      expect(Object.getPrototypeOf(state.value)).toBe(state.prototype);
      expect(Object.isExtensible(state.value)).toBe(state.extensible);
    }
  });
});
