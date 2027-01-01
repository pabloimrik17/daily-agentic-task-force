import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
    developRepository,
    pullRequestInto,
    type DevelopRepository,
} from "../pull-request/base-fixtures.ts";
import { gitSync, isolatedGit } from "../stages/test-fixtures.ts";
import { readAdviceInputs, type AdviceInputsRequest } from "./advice-inputs.ts";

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
        change: "add-export",
        pullRequests: pullRequestInto("main"),
        git: isolatedGit,
        ...overrides,
    };
}

const failed = async (): Promise<{ ok: false; error: string }> =>
    Promise.resolve({ ok: false, error: "gh failed" });

// Local git that cannot reach origin.
const offlineFetch: AdviceInputsRequest["git"] = async (args, input) =>
    args.includes("fetch")
        ? Promise.resolve({ ok: false, error: "no network" })
        : isolatedGit(args, input);

// A branch cut from `develop`, with three lines of its own.
const onDevelop = (): DevelopRepository => {
    const repository = developRepository("feature/work");
    repository.commit({ "src/a.ts": "one\ntwo\nthree\n" });
    return repository;
};

const intoDevelop = ({ directory }: DevelopRepository): AdviceInputsRequest =>
    request({ repository: directory, pullRequests: pullRequestInto("develop") });

describe("readAdviceInputs", () => {
    it("Implement inputs: the task count of the change on the local branch, and no diff", async () => {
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
        const git = async (args: string[], input?: string) => {
            calls.push(args);
            return isolatedGit(args, input);
        };

        await readAdviceInputs(request({ git }));

        expect(calls.length).toBeGreaterThan(0);
        expect(calls.every((args) => args[0] === "-C" && args[1] === clone)).toBe(true);
    });

    it("Unreadable diff: unknown and the error", async () => {
        const inputs = await readAdviceInputs(request({ branch: "no-such-branch" }));

        expect(inputs.diff).toBeNull();
        expect(inputs.errors).toHaveLength(1);
        expect(inputs.errors[0]).toContain("no-such-branch");
    });

    it.each([
        ["find", { find: failed }],
        ["state", { state: failed }],
        ["defaultBranch", { ...pullRequestInto("main", "CLOSED"), defaultBranch: failed }],
    ])("Unreadable base branch, %s: unknown and the error", async (_, reads) => {
        const pullRequests = { ...pullRequestInto("main"), ...reads };

        expect(await readAdviceInputs(request({ pullRequests }))).toEqual({
            tasks: null,
            diff: null,
            errors: ["cannot read the base branch of feature/work: gh failed"],
        });
    });

    it("Failed fetch: unknown and the error, though a local copy of the base exists", async () => {
        expect(await readAdviceInputs(request({ git: offlineFetch }))).toEqual({
            tasks: null,
            diff: null,
            errors: ["cannot fetch main from origin: no network"],
        });
    });

    it("Unreadable task count: unknown and the error", async () => {
        const inputs = await readAdviceInputs(
            request({ stage: "implement", branch: "no-such-ref" }),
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

    it("Diff size of the advice: measured from develop, the pull request's base", async () => {
        const inputs = await readAdviceInputs(intoDevelop(onDevelop()));

        expect(inputs).toEqual({ tasks: null, diff: { lines: 3, files: 1 }, errors: [] });
    });

    it("Base outdated locally: develop is fetched, so its newer commits do not count", async () => {
        const repository = onDevelop();
        repository.advanceDevelop({ "src/later.ts": "later\n" });
        repository.git("pull", "--no-rebase", "--no-edit", repository.origin, "develop");

        const inputs = await readAdviceInputs(intoDevelop(repository));

        expect(inputs.diff).toEqual({ lines: 3, files: 1 });
    });

    it.each(["grill-me", "proposal"] as const)("%s: no inputs, and no git call", async (stage) => {
        const git = async () => Promise.reject(new Error("unused"));

        expect(await readAdviceInputs(request({ stage, git }))).toEqual({
            tasks: null,
            diff: null,
            errors: [],
        });
    });
});
