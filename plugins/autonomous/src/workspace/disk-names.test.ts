// How the disk spells a path that Git spells another way.

import {
    chmodSync,
    existsSync,
    linkSync,
    mkdirSync,
    readdirSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { temporaryDirectories } from "../stages/test-fixtures.ts";
import { namesUnder } from "./disk-names.ts";

const LOWER = "caf\u{e9}";
const UPPER = "CAF\u{c9}";
const DECOMPOSED = "cafe\u{301}"; // LOWER for a reader, with the accent as a character of its own

const dirs = temporaryDirectories("disk-names");

afterEach(() => dirs.removeAll());

function holding(...files: string[]): string {
    const root = dirs.make("root");
    for (const file of files) {
        mkdirSync(dirname(join(root, file)), { recursive: true });
        writeFileSync(join(root, file), "x\n");
    }
    return root;
}

describe("The disk spells", () => {
    it.each([
        ["a file with another accented letter", `${LOWER}.log`, `${UPPER}.log`],
        ["a file with a decomposed accent", `v/${DECOMPOSED}.log`, `v/${UPPER}.log`],
        ["a directory above the file", `v/${LOWER}/a.log`, `V/${UPPER}/A.log`],
        ["one letter for two", "stra\u{df}e/a.log", "strasse/a.log"],
        ["a letter that ends a word", "\u{3c3}", "\u{3c2}"],
    ])("%s", async (_what, here, asked) => {
        const root = holding(here);
        const isThere = existsSync(join(root, asked)); // not on a disk that tells them apart

        expect(await namesUnder(root).onDisk(asked)).toEqual([isThere ? here : asked]);
    });

    it("the very name that was asked, beside one that reads the same", async () => {
        const root = holding("a/notes.md", "a/Notes.md");

        for (const name of readdirSync(join(root, "a"))) {
            expect(await namesUnder(root).onDisk(`a/${name}`)).toEqual([`a/${name}`]);
        }
    });

    it("a link, and not what it points to", async () => {
        const root = holding("target.log");
        symlinkSync("target.log", join(root, "link.log"));
        const asked = existsSync(join(root, "LINK.log")) ? "LINK.log" : "link.log";

        expect(await namesUnder(root).onDisk(asked)).toEqual(["link.log"]);
    });

    it("the hard link that reads like the name, not another one of the same file", async () => {
        const root = holding(`${LOWER}.log`);
        for (const other of ["0.log", "z.log"]) {
            linkSync(join(root, `${LOWER}.log`), join(root, other));
        }
        const asked = existsSync(join(root, `${UPPER}.log`)) ? UPPER : LOWER;

        expect(await namesUnder(root).onDisk(`${asked}.log`)).toEqual([`${LOWER}.log`]);
    });
});

describe("A name keeps its spelling", () => {
    it("when it is not there", async () => {
        expect(await namesUnder(holding("a/b")).onDisk("a/c/d")).toEqual(["a/c/d"]);
    });

    it("when its directory cannot be listed", async () => {
        const root = holding("shut/notes.md");
        chmodSync(join(root, "shut"), 0o300);

        const found = await namesUnder(root).onDisk("shut/NOTES.md");

        chmodSync(join(root, "shut"), 0o700);
        expect(["shut/NOTES.md", "shut/notes.md"]).toContain(found[0]); // root lists it all the same
    });
});
