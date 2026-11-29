import { it, expect } from "vitest";
import { examplesAvailable } from "../src/app/config";
it("defaults examples to development and honours explicit flags independently of transport", () => {
  expect(examplesAvailable(undefined, false)).toBe(false);
  expect(examplesAvailable(undefined, true)).toBe(true);
  expect(examplesAvailable("true", false)).toBe(true);
  expect(examplesAvailable("false", true)).toBe(false);
  expect(examplesAvailable("invalid", true)).toBe(false);
});
