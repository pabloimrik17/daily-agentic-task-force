import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { gitSync, isolatedGit, tipOf } from "../stages/test-fixtures.ts";
import { type AdviceInputsRequest, readAdviceInputs } from "./advice-inputs.ts";

let root: string;
let clone: string;

function run(cwd: string, ...args: string[]): void {
    gitSync(["-c", "commit.gpgsign=false", ...args], cwd);
}

function write(path: string, content: string): void {
    const full = join(clone, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
}

function commit(message: string): void {
    run(clone, "add", "-A");
    run(clone, "commit", "-m", message);
}

beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "advice-inputs-"));
    const origin = join(root, "origin.git");
    clone = join(root, "clone");
    run(root, "init", "--bare", "-b", "main", origin);
    run(root, "clone", origin, clone);
    run(clone, "checkout", "-b", "main");
    write("README.md", "base\n");
    commit("base");
    run(clone, "push", "origin", "main");
    run(clone, "checkout", "-b", "feature/work");
    write("openspec/changes/add-export/proposal.md", "proposal\n");
    write(
        "openspec/changes/add-export/tasks.md",
        "- [x] 1.1 Done\n- [ ] 1.2 Left\n- [ ] 1.3 Left\n",
    );
    write("src/a.ts", "one\ntwo\nthree\n");
    write("bun.lock", "lock\n".repeat(50));
    commit("work");
});

afterEach(() => {
    rmSync(root, { recursive: true, force: true });
});

function request(overrides: Partial<AdviceInputsRequest> = {}): AdviceInputsRequest {
    return {
        stage: "verify",
        repository: clone,
        branch: "feature/work",
        commit: tipOf(clone, "feature/work"),
        change: "add-export",
        defaultBranch: () => Promise.resolve({ ok: true, value: "main" }),
        git: isolatedGit,
        ...overrides,
    };
}

describe("readAdviceInputs", () => {
    it("Implement inputs: the task count of the change at the branch's commit, and no diff", async () => {
        expect(await readAdviceInputs(request({ stage: "implement" }))).toEqual({
            tasks: { total: 3, unchecked: 2 },
            diff: null,
            errors: [],
        });
    });

    it("Implement: the count is read from the branch, not the working tree", async () => {
        write("openspec/changes/add-export/tasks.md", "- [ ] edited, uncommitted\n");

        const inputs = await readAdviceInputs(request({ stage: "implement" }));

        expect(inputs.tasks).toEqual({ total: 3, unchecked: 2 });
    });

    it("Implement: a change with no tasks.md gives unknown tasks and records the error", async () => {
        run(clone, "rm", "-q", "openspec/changes/add-export/tasks.md");
        commit("drop the tasks");

        expect(await readAdviceInputs(request({ stage: "implement" }))).toEqual({
            tasks: null,
            diff: null,
            errors: [
                "reading the task count: no tasks.md in openspec/changes/add-export on feature/work",
            ],
        });
    });

    it.each([
        "verify",
        "code-review",
        "qa",
        "external-review",
        "wrap-up",
        "ready-to-merge",
    ] as const)(
        "Verify inputs, %s: the diff outside lockfiles and openspec/changes, and no task count",
        async (stage) => {
            expect(await readAdviceInputs(request({ stage }))).toEqual({
                tasks: null,
                diff: { lines: 3, files: 1 },
                errors: [],
            });
        },
    );

    it("Verify: the diff starts at the merge base, so a base that moved on adds nothing", async () => {
        run(clone, "checkout", "main");
        write("other.txt", "later\n");
        commit("main moved");
        run(clone, "push", "origin", "main");
        run(clone, "checkout", "feature/work");

        expect((await readAdviceInputs(request())).diff).toEqual({ lines: 3, files: 1 });
    });

    it("Verify: every git call runs in the repository", async () => {
        const calls: string[][] = [];
        const git = (args: string[], input?: string) => {
            calls.push(args);
            return isolatedGit(args, input);
        };

        await readAdviceInputs(request({ git }));

        expect(calls.length).toBeGreaterThan(0);
        expect(calls.every((args) => args[0] === "-C" && args[1] === clone)).toBe(true);
    });

    it("Unreadable diff: unknown, and the error names the branch", async () => {
        const inputs = await readAdviceInputs(request({ commit: "no-such-commit" }));

        expect(inputs.diff).toBeNull();
        expect(inputs.errors).toEqual([
            expect.stringContaining("finding the merge base of feature/work and origin/main: "),
        ]);
    });

    it.each([
        ["implement", "reading the task count: feature/work has no commit yet"],
        ["verify", "measuring the diff: feature/work has no commit yet"],
    ] as const)("Branch still to create, %s: unknown and the error", async (stage, error) => {
        const git = () => Promise.reject(new Error("unused"));

        expect(await readAdviceInputs(request({ stage, commit: null, git }))).toEqual({
            tasks: null,
            diff: null,
            errors: [error],
        });
    });

    it("Unreadable default branch: unknown and the error", async () => {
        const inputs = await readAdviceInputs(
            request({ defaultBranch: () => Promise.resolve({ ok: false, error: "gh failed" }) }),
        );

        expect(inputs).toEqual({
            tasks: null,
            diff: null,
            errors: ["reading the default branch: gh failed"],
        });
    });

    it("Unreadable task count: unknown and the error", async () => {
        const inputs = await readAdviceInputs(
            request({ stage: "implement", commit: "no-such-commit" }),
        );

        expect(inputs.tasks).toBeNull();
        expect(inputs.errors).toHaveLength(1);
        expect(inputs.errors[0]).toContain("reading the task count");
    });

    it("Implement without a change name: unknown and the error", async () => {
        const inputs = await readAdviceInputs(request({ stage: "implement", change: null }));

        expect(inputs).toEqual({
            tasks: null,
            diff: null,
            errors: ["reading the task count: the context holds no change name"],
        });
    });

    it.each(["grill-me", "proposal"] as const)("%s: no inputs, and no git call", async (stage) => {
        const git = () => Promise.reject(new Error("unused"));

        expect(await readAdviceInputs(request({ stage, git }))).toEqual({
            tasks: null,
            diff: null,
            errors: [],
        });
    });
});
