import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import type { Exec } from "../exec.ts";
import { temporaryDirectories } from "../stages/test-fixtures.ts";
import { lastFetched } from "./fetch-head.ts";

const COMMIT = "a1".repeat(20);
const OTHER = "b2".repeat(20);
const ORIGIN = "git@github.com:owner/name.git";
const RECORDED = "github.com:owner/name"; // how Git writes ORIGIN in FETCH_HEAD

const dirs = temporaryDirectories("fetch-head");

afterEach(() => dirs.removeAll());

function gitWith(path: string, origin = ORIGIN): Exec {
    return ([, , command]) =>
        Promise.resolve({ ok: true, stdout: `${command === "remote" ? origin : path}\n` });
}

function fetchedFrom(lines: readonly string[], origin?: string) {
    const path = join(dirs.make("git"), "FETCH_HEAD");
    writeFileSync(path, lines.map((line) => `${line}\n`).join(""));
    return lastFetched(gitWith(path, origin), "/r");
}

describe("The branches of the last fetch", () => {
    it("are read with their exact names, quotes included", async () => {
        const lines = [
            `${COMMIT}\t\tbranch 'main' of ${RECORDED}`,
            `${OTHER}\tnot-for-merge\tbranch 'feature/it's-of'x' of ${RECORDED}`,
        ];

        expect(await fetchedFrom(lines)).toEqual(
            new Map([
                ["main", COMMIT],
                ["feature/it's-of'x", OTHER],
            ]),
        );
    });

    it("leave out another remote's branch of the same name", async () => {
        const lines = [
            `${COMMIT}\t\tbranch 'main' of ${RECORDED}`,
            `${OTHER}\t\tbranch 'main' of github.com:fork/name`,
        ];

        expect(await fetchedFrom(lines)).toEqual(new Map([["main", COMMIT]]));
    });

    it("leave out a tag and a line that is cut", async () => {
        const lines = [
            `${COMMIT}\t\ttag 'v1' of ${RECORDED}`,
            `${COMMIT}\t\tbranch 'main' of github.com:own`,
            `${COMMIT.slice(1)}\t\tbranch 'main' of ${RECORDED}`,
        ];

        expect(await fetchedFrom(lines)).toEqual(new Map());
    });

    it.each([
        ["https://github.com/owner/name.git", "https://github.com/owner/name"],
        ["https://github.com/owner/name/", "https://github.com/owner/name"],
        ["https://user@github.com/owner/name.git", "https://github.com/owner/name"],
        ["ssh://git@github.com/owner/name.git", "ssh://github.com/owner/name"],
        ["/disk/me@home/name.git/", "/disk/me@home/name"],
    ])("are origin's when its URL is %s", async (origin, recorded) => {
        const lines = [`${COMMIT}\t\tbranch 'main' of ${recorded}`];

        expect(await fetchedFrom(lines, origin)).toEqual(new Map([["main", COMMIT]]));
    });

    it.each<[string, Exec]>([
        ["there is no FETCH_HEAD", gitWith("/missing/FETCH_HEAD")],
        ["Git fails", () => Promise.resolve({ ok: false, error: "git failed: broken" })],
        ["Git cannot be called", () => Promise.reject(new Error("unexpected"))],
    ])("are none when %s", async (_, git) => {
        expect(await lastFetched(git, "/r")).toEqual(new Map());
    });
});
