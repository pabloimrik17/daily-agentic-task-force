import { describe, expect, it } from "vitest";

import { answeredHead, isMergeAnswer } from "./value.ts";

const SHA1 = "4f2a9c1e0b7d3a5f6c8e9d1b2a3c4d5e6f708192";
const SHA256 = `${SHA1}${"0".repeat(24)}`;

describe("answeredHead", () => {
    it.each([
        ["a 7-digit abbreviation", SHA1.slice(0, 7)],
        ["a full sha-1", SHA1],
        ["a full sha-256", SHA256],
    ])("reads %s", (_, head) => {
        expect(answeredHead(`merge@${head}`)).toBe(head);
    });

    it.each([
        ["6 digits", SHA1.slice(0, 6)],
        ["65 digits", `${SHA256}0`],
        ["uppercase hex", SHA1.toUpperCase()],
        ["an empty sha", ""],
        ["a ref", "HEAD"],
    ])("refuses %s", (_, head) => {
        expect(answeredHead(`merge@${head}`)).toBeNull();
    });

    it("refuses a value without merge@", () => {
        expect(answeredHead(SHA1)).toBeNull();
    });
});

describe("isMergeAnswer", () => {
    it("accepts later and merge@<sha>", () => {
        expect(isMergeAnswer("later")).toBe(true);
        expect(isMergeAnswer(`merge@${SHA1}`)).toBe(true);
    });

    it("refuses any other value", () => {
        expect(isMergeAnswer("wrap-up")).toBe(false);
        expect(isMergeAnswer("merge@")).toBe(false);
    });
});
