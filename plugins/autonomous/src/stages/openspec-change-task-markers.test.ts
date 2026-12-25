import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { readBranchChange } from "./openspec-change.ts";
import { gitSync, isolatedGit as git } from "./test-fixtures.ts";

let root: string;
let clone: string;

function run(cwd: string, ...args: string[]): void {
    gitSync(
        [
            "-c",
            "user.name=t",
            "-c",
            "user.email=t@example.com",
            "-c",
            "commit.gpgsign=false",
            ...args,
        ],
        cwd,
    );
}

function write(path: string, content: string): void {
    const full = join(clone, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
}

beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "openspec-markers-"));
    const origin = join(root, "origin.git");
    clone = join(root, "clone");
    run(root, "init", "--bare", "-b", "main", origin);
    run(root, "clone", origin, clone);
    run(clone, "checkout", "-b", "main");
    write("README.md", "x\n");
    run(clone, "add", "-A");
    run(clone, "commit", "-m", "base");
    run(clone, "push", "origin", "main");
    run(clone, "checkout", "-b", "feature/work");
});

afterEach(() => {
    rmSync(root, { recursive: true, force: true });
});

// OpenSpec counts a task under any CommonMark list marker (`-`, `*`, `+`, `1.`, `1)`), so the
// reader must list the same unchecked tasks or the HITL question and the archive guard miss them.
describe("An unchecked task does not refuse an HITL task", () => {
    it("lists an unchecked task written under any list marker OpenSpec counts", async () => {
        write("openspec/changes/add-export/proposal.md", "x\n");
        write(
            "openspec/changes/add-export/tasks.md",
            [
                "- [ ] dash",
                "* [ ] star",
                "+ [ ] plus",
                "1. [ ] ordered dot",
                "2) [ ] ordered paren",
                "",
            ].join("\n"),
        );
        run(clone, "add", "-A");
        run(clone, "commit", "-m", "propose");
        run(clone, "push", "origin", "feature/work");

        const read = await readBranchChange(git, {
            directory: clone,
            base: "main",
            ref: "feature/work",
        });

        expect(read.ok && read.value?.unchecked).toEqual([
            "dash",
            "star",
            "plus",
            "ordered dot",
            "ordered paren",
        ]);
    });
});
