import { expect, it } from "vitest";

import { isOlder, versionIn } from "./cli-version.ts";
import { GH, TWG } from "./failures.ts";

it.each([
    ["1.5.0", "1.6.2", true],
    ["1.6.1", "1.6.2", true],
    ["1.6.2", "1.6.2", false],
    ["1.10.0", "1.6.2", false],
    ["2.0.0", "1.6.2", false],
])("compares %s with %s by number", (found, needed, older) => {
    expect(isOlder(found, needed)).toBe(older);
});

it("finds the version in what each CLI prints", () => {
    expect(versionIn("gh version 2.99.0 (2026-12-01)\nhttps://x/v2.99.0\n", GH.version)).toBe(
        "2.99.0",
    );
    expect(versionIn("twg version 1.6.2\n", TWG.version)).toBe("1.6.2");
    expect(versionIn("unknown", TWG.version)).toBeNull();
});
