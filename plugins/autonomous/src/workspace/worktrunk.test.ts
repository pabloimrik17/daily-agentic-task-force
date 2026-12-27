import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import type { Exec, ExecResult } from "../exec.ts";
import type { BranchPlan } from "./branch.ts";
import { worktrunkManager } from "./worktrunk.ts";

const dirs: string[] = [];

afterEach(() => {
    for (const dir of dirs.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

function worktree(): string {
    const dir = mkdtempSync(join(tmpdir(), "wt-"));
    dirs.push(dir);
    return dir;
}

function recorder(result: ExecResult, calls: string[][]): Exec {
    return (args) => {
        calls.push(args);
        return Promise.resolve(result);
    };
}

const BRANCH = "feature/X-2-demo";
// The answer to the check of the worktree, which ends on the branch at the plan's commit.
const HEAD: ExecResult = { ok: true, stdout: `0123abc\nrefs/heads/${BRANCH}\n` };
const USE: BranchPlan = { action: "use", commit: "0123abc" };

describe("worktrunk prepare", () => {
    it("accepts already_at when wt runs inside the branch's worktree", async () => {
        const path = worktree();
        const wtCalls: string[][] = [];
        const manager = worktrunkManager(
            recorder(
                {
                    ok: true,
                    stdout: JSON.stringify({ action: "already_at", branch: BRANCH, path }),
                },
                wtCalls,
            ),
            recorder(HEAD, []),
        );

        expect(await manager.prepare("/r/repo", BRANCH, USE)).toEqual({
            ok: true,
            value: { path, created: false },
        });
        expect(wtCalls).toEqual([["-C", "/r/repo", "switch", BRANCH, "--no-cd", "--format=json"]]);
    });

    it("switches to an existing branch without --create", async () => {
        const path = worktree();
        const wtCalls: string[][] = [];
        const gitCalls: string[][] = [];
        const manager = worktrunkManager(
            recorder(
                {
                    ok: true,
                    stdout: JSON.stringify({ action: "existing", branch: BRANCH, path }),
                },
                wtCalls,
            ),
            recorder(HEAD, gitCalls),
        );

        expect(await manager.prepare("/r/repo", BRANCH, USE)).toEqual({
            ok: true,
            value: { path, created: false },
        });
        expect(gitCalls).toEqual([
            ["-C", path, "rev-parse", "HEAD", "--symbolic-full-name", "HEAD"],
        ]);
        expect(wtCalls).toEqual([["-C", "/r/repo", "switch", BRANCH, "--no-cd", "--format=json"]]);
    });

    it("creates a new branch with --create", async () => {
        const path = worktree();
        const wtCalls: string[][] = [];
        const manager = worktrunkManager(
            recorder(
                {
                    ok: true,
                    stdout: JSON.stringify({
                        action: "created",
                        branch: BRANCH,
                        path,
                        created_branch: true,
                        base_branch: "main",
                    }),
                },
                wtCalls,
            ),
            recorder(HEAD, []),
        );

        expect(await manager.prepare("/r/repo", BRANCH, { action: "create" })).toEqual({
            ok: true,
            value: { path, created: true },
        });
        expect(wtCalls).toEqual([
            ["-C", "/r/repo", "switch", "--create", BRANCH, "--no-cd", "--format=json"],
        ]);
    });

    it("fails when the reported path does not exist", async () => {
        const manager = worktrunkManager(
            recorder(
                {
                    ok: true,
                    stdout: JSON.stringify({ action: "created", path: "/nowhere/at/all" }),
                },
                [],
            ),
            recorder(HEAD, []),
        );

        expect(await manager.prepare("/r/repo", BRANCH, USE)).toEqual({
            ok: false,
            error: `wt switch: the branch ${BRANCH}, expected at 0123abc: path /nowhere/at/all does not exist`,
            applied: true,
        });
    });

    it.each<[string, BranchPlan, string]>([
        ["the branch and its commit", USE, `${BRANCH}, expected at 0123abc`],
        ["only the branch when it has no commit yet", { action: "create" }, BRANCH],
    ])("fails naming wt switch and %s when wt times out", async (_name, plan, named) => {
        const manager = worktrunkManager(
            recorder({ ok: false, error: "wt timed out after 120 s" }, []),
            recorder(HEAD, []),
        );

        expect(await manager.prepare("/r/repo", BRANCH, plan)).toEqual({
            ok: false,
            error: `wt switch: the branch ${named}: wt timed out after 120 s`,
            applied: true,
        });
    });

    it.each([
        ["output that is not JSON", "Switched to branch"],
        ["a path that is not a string", JSON.stringify({ action: "created", path: 3 })],
        ["an action it does not know", JSON.stringify({ action: "moved", path: "/x" })],
    ])("rejects %s", async (_name, stdout) => {
        const manager = worktrunkManager(recorder({ ok: true, stdout }, []), recorder(HEAD, []));

        const result = await manager.prepare("/r/repo", BRANCH, USE);

        expect(result.ok).toBe(false);
        expect(!result.ok && result.error).toMatch(/^wt switch: /);
    });
});

describe("worktrunk release", () => {
    it("removes the worktree and keeps the branch", async () => {
        const wtCalls: string[][] = [];
        const manager = worktrunkManager(
            recorder({ ok: true, stdout: "[]" }, wtCalls),
            recorder(HEAD, []),
        );

        expect(await manager.release("/r/repo", BRANCH)).toEqual({
            ok: true,
            value: undefined,
        });
        expect(wtCalls).toEqual([
            [
                "-C",
                "/r/repo",
                "remove",
                BRANCH,
                "--no-delete-branch",
                "--foreground",
                "--format=json",
            ],
        ]);
    });

    it("fails naming wt remove", async () => {
        const manager = worktrunkManager(
            recorder({ ok: false, error: "wt failed: ✗ No branch named feature/nope" }, []),
            recorder(HEAD, []),
        );

        expect(await manager.release("/r/repo", "feature/nope")).toEqual({
            ok: false,
            error: "wt remove: wt failed: ✗ No branch named feature/nope",
        });
    });
});
