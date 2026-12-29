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

it.each([
    ["Update available: 1.7.0\ntwg version 1.5.0\n", "1.5.0"],
    ["Update available: 1.7.0\r\n\r\n1.5.0\r\n", "1.5.0"],
    ["Update available\n1.6.0 -> 1.7.0\ntwg version 1.6.2\n", "1.6.2"],
    ["twg 1.7.0 is available\ntwg version 1.5.0 (2026-01-01)\n", "1.5.0"],
    ["Update available: 1.7.0\ntwg-cli/1.6.2-beta.1+build.7\n", "1.6.2"],
    ["twg version 1.5.0\nUpdate available: 1.7.0\n", "1.5.0"],
    ["twg version 1.5.0, update available: 1.7.0\n", "1.5.0"],
])("takes the version of twg, not the one of an update notice, from %j", (stdout, version) => {
    expect(versionIn(stdout, TWG.version)).toBe(version);
});

const ESCAPE = "\u{1B}";

it.each([
    "twg/1.6.2 darwin-arm64",
    "Atlassian twg, release 1.6.2",
    `${ESCAPE}[32m1.6.2${ESCAPE}[0m`,
])("finds the version of twg in %j, which has no line of its own", (stdout) => {
    expect(versionIn(stdout, TWG.version)).toBe("1.6.2");
});
