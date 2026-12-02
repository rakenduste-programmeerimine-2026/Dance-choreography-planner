import { describe, expect, it } from "vitest";
import { isTransitionSeconds, isUuidList, parseTransitionSeconds, sceneNameError } from "./scenes";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("sceneNameError", () => {
  it("accepts 1 to 60 characters after trimming", () => {
    expect(sceneNameError("A")).toBeNull();
    expect(sceneNameError("  Stseen 1  ")).toBeNull();
    expect(sceneNameError("a".repeat(60))).toBeNull();
  });

  it("rejects empty, blank and too long names", () => {
    expect(sceneNameError("")).not.toBeNull();
    expect(sceneNameError("   ")).not.toBeNull();
    expect(sceneNameError("a".repeat(61))).not.toBeNull();
  });
});

describe("isUuidList", () => {
  it("accepts a list of distinct uuids", () => {
    expect(isUuidList([id(1), id(2)])).toBe(true);
  });

  it("rejects non-arrays, bad ids and duplicates", () => {
    for (const bad of [null, "x", { 0: id(1) }, [id(1), "nope"], [id(1), 2], [id(1), id(1)]]) {
      expect(isUuidList(bad)).toBe(false);
    }
  });
});

describe("transition seconds", () => {
  it("accepts numbers from 0.5 to 60", () => {
    for (const ok of [0.5, 4, 59.5, 60]) expect(isTransitionSeconds(ok)).toBe(true);
  });

  it("rejects out-of-range, non-finite and non-number values", () => {
    for (const bad of [0, 0.4, 60.5, -1, NaN, Infinity, "4", null, undefined]) {
      expect(isTransitionSeconds(bad)).toBe(false);
    }
  });

  it("parses input text into a value or an Estonian error", () => {
    expect(parseTransitionSeconds(" 2.5 ")).toEqual({ value: 2.5 });
    for (const bad of ["", "  ", "abc", "0", "61"]) expect(parseTransitionSeconds(bad)).toHaveProperty("error");
  });
});
