import { describe, expect, it } from "vitest";

import { branchesIn, rejectedRefs } from "./fetched-branches.ts";

const COMMIT = "a1".repeat(20);
const OTHER = "b2".repeat(20);
const NONE = "0".repeat(40);

const ORIGIN = "refs/remotes/origin";

describe("The branches that a fetch printed", () => {
    it("have GitHub's names and commits, whether the fetch changed their ref or not", () => {
        const printed = [
            `= ${COMMIT} ${COMMIT} ${ORIGIN}/main`,
            `* ${NONE} ${OTHER} ${ORIGIN}/feature/it's-of'x'`,
            `  ${COMMIT} ${OTHER} ${ORIGIN}/feature/Spelt`,
            `+ ${OTHER} ${COMMIT} ${ORIGIN}/feature/spelt`,
            "",
        ].join("\n");

        expect(branchesIn(printed)).toEqual(
            new Map([
                ["main", COMMIT],
                ["feature/it's-of'x'", OTHER],
                ["feature/Spelt", OTHER],
                ["feature/spelt", COMMIT],
            ]),
        );
    });

    it("do not hide a ref that the fetch could not update", () => {
        const printed = `= ${COMMIT} ${COMMIT} ${ORIGIN}/main\n! ${COMMIT} ${OTHER} ${ORIGIN}/feature/x\n`;

        expect(rejectedRefs(printed)).toEqual([`${ORIGIN}/feature/x`]);
    });

    it("leave out a ref that the fetch removed, a tag, and what is no such line", () => {
        const printed = [
            `- ${COMMIT} ${NONE} ${ORIGIN}/feature/gone`,
            `* ${NONE} ${COMMIT} refs/tags/v1`,
            `'HEAD' at 'origin' is 'main', but we have 'other' locally.`,
        ].join("\n");

        expect(branchesIn(printed)).toEqual(new Map());
    });
});
