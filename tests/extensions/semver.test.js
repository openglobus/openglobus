import { compareVersions, parseVersion, satisfies } from "../../src/extensions/semver";

describe("semver", () => {
    test("parses full versions only", () => {
        expect(parseVersion("1.2.3")).toEqual([1, 2, 3, []]);
        expect(parseVersion("1.0.0-rc.49")).toEqual([1, 0, 0, ["rc", 49]]);
        expect(parseVersion("1.2")).toBe(null);
        expect(parseVersion("abc")).toBe(null);
    });

    test("compares prereleases", () => {
        expect(compareVersions("1.0.0-rc.9", "1.0.0-rc.48")).toBeLessThan(0);
        expect(compareVersions("1.0.0-rc.48", "1.0.0")).toBeLessThan(0);
        expect(compareVersions("1.0.0-alpha", "1.0.0-alpha.1")).toBeLessThan(0);
        expect(compareVersions("1.0.0-1", "1.0.0-alpha")).toBeLessThan(0);
    });

    test("rc48 is lower than rc9, identifiers without a dot are compared as strings", () => {
        // The package version 1.0.0-rc48 sorts wrong, 1.0.0-rc.48 is the correct format
        expect(compareVersions("1.0.0-rc9", "1.0.0-rc48")).toBeGreaterThan(0);
        expect(satisfies("1.0.0-rc48", ">=1.0.0-rc9")).toBe(false);
        expect(satisfies("1.0.0-rc.48", ">=1.0.0-rc.9")).toBe(true);
    });

    test("caret", () => {
        expect(satisfies("1.5.0", "^1.2.0")).toBe(true);
        expect(satisfies("2.0.0", "^1.2.0")).toBe(false);
        expect(satisfies("1.1.0", "^1.2.0")).toBe(false);
        expect(satisfies("0.2.5", "^0.2.3")).toBe(true);
        expect(satisfies("0.3.0", "^0.2.3")).toBe(false);
        expect(satisfies("0.0.4", "^0.0.3")).toBe(false);
        expect(satisfies("1.0.0", "^1")).toBe(true);
        expect(satisfies("1.9.9", "^1")).toBe(true);
    });

    test("tilde", () => {
        expect(satisfies("1.2.9", "~1.2.3")).toBe(true);
        expect(satisfies("1.3.0", "~1.2.3")).toBe(false);
        expect(satisfies("1.9.0", "~1")).toBe(true);
    });

    test("comparisons, AND and OR", () => {
        expect(satisfies("1.5.0", ">=1.2.0 <2.0.0")).toBe(true);
        expect(satisfies("2.0.0", ">=1.2.0 <2.0.0")).toBe(false);
        expect(satisfies("1.2.0", ">1.2.0")).toBe(false);
        expect(satisfies("1.2.0", "<=1.2.0")).toBe(true);
        expect(satisfies("1.2.0", "=1.2.0")).toBe(true);
        expect(satisfies("1.2.0", "1.2.0")).toBe(true);
        expect(satisfies("3.1.0", "^1.0.0 || ^3.0.0")).toBe(true);
        expect(satisfies("2.1.0", "^1.0.0 || ^3.0.0")).toBe(false);
        expect(satisfies("1.2.0", ">= 1.0.0")).toBe(true);
        expect(satisfies("5.0.0", "*")).toBe(true);
        expect(satisfies("1.2.7", "1.2.x")).toBe(true);
    });

    test("prerelease matches only a comparator with the same version", () => {
        expect(satisfies("1.0.0-rc.49", "^1.0.0-rc.40")).toBe(true);
        expect(satisfies("1.1.0-rc.1", "^1.0.0")).toBe(false);
        expect(satisfies("1.1.0-rc.1", "^1.0.0", true)).toBe(true);
        expect(satisfies("2.0.0-rc.1", "^1.0.0", true)).toBe(false);
    });

    test("invalid input", () => {
        expect(satisfies("abc", "^1")).toBe(false);
        expect(satisfies("1.0.0", "^abc")).toBe(false);
    });
});
