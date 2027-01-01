import { chmodSync, mkdirSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { Exec, ExecResult } from "../exec.ts";
import { gitSync, isolatedGit, temporaryDirectories } from "../stages/test-fixtures.ts";
import { gitStatus, insideRepository, resolveSubject, treeFingerprint } from "./subject.ts";

const directories = temporaryDirectories("review-subject");
let clone: string;
let origin: string;
let calls: string[];

const git: Exec = async (args, input) => isolatedGit(["-C", clone, ...args], input);

function run(...args: string[]): void {
    gitSync(["-C", clone, ...args]);
}

function commitFile(name: string): void {
    writeFileSync(join(clone, name), `${name}\n`);
    run("add", name);
    run("commit", "-m", name);
}

async function revParse(ref: string, directory = clone): Promise<string> {
    const result = await isolatedGit(["-C", directory, "rev-parse", ref]);
    if (!result.ok) {
        throw new Error(result.error);
    }
    return result.stdout.trim();
}

// As `gh` 2.108.0 words it.
const NO_PULL_REQUEST = 'gh failed: no pull requests found for branch "feature/work"';

// A `gh` that answers `pr view` with `answer`, logging each call.
function fakeGh(answer: { baseRefName: string; state: string } | null): Exec {
    return async (args) => {
        calls.push(`gh ${args.join(" ")}`);
        return Promise.resolve(
            answer === null
                ? { ok: false, error: NO_PULL_REQUEST }
                : { ok: true, stdout: `${JSON.stringify(answer)}\n` },
        );
    };
}

const dependencies = (gh: Exec) => ({ git, gh, repoRoot: clone });

const ghAnswering =
    (answer: ExecResult): Exec =>
    async (args) => {
        calls.push(`gh ${args.join(" ")}`);
        return Promise.resolve(answer);
    };

const recordingGit: Exec = async (args, input) => {
    calls.push(`git ${args.join(" ")}`);
    return git(args, input);
};

// Commits to `develop` at the origin, so the clone's `origin/develop` is old.
const advanceDevelop = async (): Promise<string> => {
    gitSync(["-C", origin, "checkout", "-q", "develop"]);
    writeFileSync(join(origin, "later.md"), "later\n");
    gitSync(["-C", origin, "add", "later.md"]);
    gitSync(["-C", origin, "commit", "-q", "-m", "later"]);
    const head = await revParse("HEAD", origin);
    gitSync(["-C", origin, "checkout", "-q", "main"]);
    return head;
};

// An origin whose `main` and `develop` have diverged, cloned with `origin/HEAD` pointing at
// `main`, and checked out on `feature/work`, one commit ahead of `origin/develop`.
beforeEach(() => {
    calls = [];
    origin = directories.make("origin");
    gitSync(["-C", origin, "init", "-b", "main"]);
    writeFileSync(join(origin, "README.md"), "base\n");
    gitSync(["-C", origin, "add", "README.md"]);
    gitSync(["-C", origin, "commit", "-m", "base"]);
    gitSync(["-C", origin, "checkout", "-b", "develop"]);
    writeFileSync(join(origin, "develop.md"), "develop\n");
    gitSync(["-C", origin, "add", "develop.md"]);
    gitSync(["-C", origin, "commit", "-m", "develop"]);
    gitSync(["-C", origin, "checkout", "main"]);
    clone = join(directories.make("clone"), "my-repo");
    gitSync(["clone", "-q", origin, clone]);
    run("checkout", "-q", "-b", "feature/work", "origin/develop");
    commitFile("work.md");
});

afterEach(async () => {
    await directories.removeAll();
});

describe("resolveSubject", () => {
    it("Branch with an open pull request: the merge base with the pull request's base", async () => {
        const subject = await resolveSubject(
            dependencies(fakeGh({ baseRefName: "develop", state: "OPEN" })),
        );

        expect(subject).toEqual({
            ok: true,
            value: {
                repo: "my-repo",
                branch: "feature/work",
                base: "develop",
                baseSource: "pull-request",
                mergeBase: await revParse("origin/develop"),
                head: await revParse("HEAD"),
                dirty: false,
            },
        });
        expect(calls).toEqual(["gh pr view --json baseRefName,state"]);
    });

    it("Branch with no pull request: the merge base with the default branch", async () => {
        const subject = await resolveSubject(dependencies(fakeGh(null)));

        expect(subject.ok && subject.value).toMatchObject({
            base: "main",
            baseSource: "default-branch",
            mergeBase: await revParse("origin/main"),
        });
        expect(calls).toHaveLength(1);
    });

    it.each(["CLOSED", "MERGED"])("a %s pull request counts as none", async (state) => {
        const subject = await resolveSubject(
            dependencies(fakeGh({ baseRefName: "develop", state })),
        );

        expect(subject.ok && subject.value).toMatchObject({
            base: "main",
            baseSource: "default-branch",
        });
    });

    it("Base given while GitHub cannot be read: neither gh nor a fetch runs", async () => {
        const subject = await resolveSubject(
            { ...dependencies(ghAnswering({ ok: false, error: "gh failed" })), git: recordingGit },
            "develop",
        );

        expect(subject.ok && subject.value).toMatchObject({
            base: "develop",
            baseSource: "given",
            mergeBase: await revParse("origin/develop"),
        });
        expect(calls.filter((call) => !call.startsWith("git "))).toEqual([]);
        expect(calls.filter((call) => call.includes("fetch"))).toEqual([]);
    });

    it("fetches the pull request's base, so commits only an old copy lacks do not count", async () => {
        const advanced = await advanceDevelop();
        // Pulled by path, which leaves `origin/develop` where it was.
        run("pull", "-q", "--no-rebase", "--no-edit", origin, "develop");

        const subject = await resolveSubject(
            dependencies(fakeGh({ baseRefName: "develop", state: "OPEN" })),
        );

        expect(subject.ok && subject.value.mergeBase).toBe(advanced);
    });

    it("fetches a base the clone has no copy of", async () => {
        run("update-ref", "-d", "refs/remotes/origin/develop");

        const subject = await resolveSubject(
            dependencies(fakeGh({ baseRefName: "develop", state: "OPEN" })),
        );

        expect(subject.ok && subject.value.mergeBase).toBe(await revParse("origin/develop"));
    });

    it("stops when the base cannot be fetched, and does not use the local copy", async () => {
        run("remote", "set-url", "origin", join(clone, "missing.git"));

        const subject = await resolveSubject(
            dependencies(fakeGh({ baseRefName: "develop", state: "OPEN" })),
        );

        expect(!subject.ok && subject.error).toMatch(
            /^cannot fetch develop from origin: git failed: [\s\S]*; give a base with --base$/,
        );
    });

    it("fetches the default branch too, and stops when it cannot", async () => {
        run("remote", "set-url", "origin", join(clone, "missing.git"));

        const subject = await resolveSubject(dependencies(fakeGh(null)));

        expect(!subject.ok && subject.error).toMatch(
            /^cannot fetch main from origin: git failed: [\s\S]*; give a base with --base$/,
        );
    });

    it.each([
        [
            "a login error",
            "gh failed: HTTP 401: Bad credentials (https://api.github.com/graphql)",
            [1000, 2000],
        ],
        ["a network error", "gh failed: error connecting to api.github.com", [1000, 2000]],
        ["a timeout", "gh timed out after 120 s", []],
        ["a missing gh", "gh CLI not found on PATH", []],
    ])("Pull request cannot be read: %s stops the plan", async (_, error, delays) => {
        const waited: number[] = [];

        const subject = await resolveSubject({
            ...dependencies(ghAnswering({ ok: false, error })),
            wait: async (ms) => {
                waited.push(ms);
                return Promise.resolve();
            },
        });

        expect(subject).toEqual({
            ok: false,
            error: `cannot read the base branch of feature/work: gh pr view: ${error}; give a base with --base`,
        });
        expect(waited).toEqual(delays);
        expect(calls).toHaveLength(delays.length + 1);
    });

    it.each([
        "not JSON",
        "null",
        "{}",
        '{"state":"OPEN"}',
        '{"baseRefName":"","state":"OPEN"}',
        '{"baseRefName":"develop"}',
        '{"baseRefName":7,"state":"MERGED"}',
    ])("stops the plan on the output %s", async (stdout) => {
        const subject = await resolveSubject(dependencies(ghAnswering({ ok: true, stdout })));

        expect(subject).toEqual({
            ok: false,
            error: `cannot read the base branch of feature/work: gh pr view: unexpected output: ${stdout}; give a base with --base`,
        });
        expect(calls).toHaveLength(1);
    });

    it("No branch checked out: the default branch, and gh is not asked", async () => {
        run("checkout", "-q", "--detach");

        const subject = await resolveSubject(
            dependencies(fakeGh({ baseRefName: "develop", state: "OPEN" })),
        );

        expect(subject.ok && subject.value).toMatchObject({
            base: "main",
            baseSource: "default-branch",
            mergeBase: await revParse("origin/main"),
        });
        expect(calls).toEqual([]);
    });

    it("a given base wins over the pull request's, and gh is not asked", async () => {
        const subject = await resolveSubject(
            dependencies(fakeGh({ baseRefName: "develop", state: "OPEN" })),
            "main",
        );

        expect(subject.ok && subject.value).toMatchObject({
            base: "main",
            baseSource: "given",
            mergeBase: await revParse("origin/main"),
        });
        expect(calls).toEqual([]);
    });

    it("a given base with no remote-tracking ref is used as a local ref", async () => {
        run("branch", "local-base", "HEAD~1");
        commitFile("more.md");

        const subject = await resolveSubject(dependencies(fakeGh(null)), "local-base");

        expect(subject.ok && subject.value).toMatchObject({
            base: "local-base",
            mergeBase: await revParse("local-base"),
        });
    });

    it("records a dirty tree, whose changes stay out of the subject", async () => {
        writeFileSync(join(clone, "work.md"), "changed\n");

        const subject = await resolveSubject(dependencies(fakeGh(null)));

        expect(subject.ok && subject.value).toMatchObject({
            dirty: true,
            head: await revParse("HEAD"),
        });
    });

    it("records a new file as dirty when the configuration hides untracked files", async () => {
        run("config", "status.showUntrackedFiles", "no");
        writeFileSync(join(clone, "new.md"), "new\n");

        const subject = await resolveSubject(dependencies(fakeGh(null)));

        expect(subject.ok && subject.value.dirty).toBe(true);
    });

    it("reads HEAD once and takes the merge base from that commit", async () => {
        const heads = ["1".repeat(40), "2".repeat(40)];
        const asked: string[] = [];
        const moving: Exec = async (args) => {
            asked.push(args.join(" "));
            const answers: Record<string, () => string> = {
                "rev-parse --abbrev-ref HEAD": () => "feature/work",
                "rev-parse HEAD": () => heads.shift() ?? "", // HEAD moves after each read
                [`merge-base origin/main ${"1".repeat(40)}`]: () => "a".repeat(40),
                [`merge-base origin/main ${"2".repeat(40)}`]: () => "b".repeat(40),
            };
            const answer = answers[args.join(" ")]?.() ?? "";
            return Promise.resolve({ ok: true, stdout: `${answer}\n` });
        };

        const subject = await resolveSubject(
            { git: moving, gh: fakeGh(null), repoRoot: clone },
            "main",
        );

        expect(subject.ok && subject.value).toMatchObject({
            head: "1".repeat(40),
            mergeBase: "a".repeat(40),
        });
        expect(asked.filter((call) => call === "rev-parse HEAD")).toHaveLength(1);
        expect(asked.filter((call) => call.startsWith("merge-base"))).toEqual([
            `merge-base origin/main ${"1".repeat(40)}`,
        ]);
    });

    it("asks gh again when it fails once, and uses the base it then gives", async () => {
        const answers: ExecResult[] = [
            {
                ok: false,
                error: "gh failed: HTTP 502: Bad Gateway (https://api.github.com/graphql)",
            },
            { ok: true, stdout: '{"baseRefName":"develop","state":"OPEN"}' },
        ];
        const flaky: Exec = async (args) => {
            calls.push(`gh ${args.join(" ")}`);
            return Promise.resolve(answers.shift() ?? { ok: false, error: "gh asked too often" });
        };

        const subject = await resolveSubject({
            ...dependencies(flaky),
            wait: async () => Promise.resolve(),
        });

        expect(subject).toMatchObject({
            ok: true,
            value: {
                base: "develop",
                baseSource: "pull-request",
                mergeBase: await revParse("origin/develop"),
            },
        });
        expect(calls).toEqual([
            "gh pr view --json baseRefName,state",
            "gh pr view --json baseRefName,state",
        ]);
    });

    it("says that the given base is empty", async () => {
        const subject = await resolveSubject(dependencies(fakeGh(null)), "");

        expect(!subject.ok && subject.error).toMatch(/empty|blank|missing/i);
    });

    it("says that the given base and HEAD have no commit in common", async () => {
        run("checkout", "-q", "--orphan", "other-root");
        commitFile("other.md");
        run("checkout", "-q", "feature/work");

        const subject = await resolveSubject(dependencies(fakeGh(null)), "other-root");

        expect(!subject.ok && subject.error).toMatch(
            /unrelated|in common|common (?:ancestor|commit|history)|shares? no|not share|no merge base/i,
        );
    });

    it("fails, naming why, when no base can be resolved", async () => {
        run("remote", "set-head", "origin", "--delete");

        const subject = await resolveSubject(dependencies(fakeGh(null)));

        expect(subject.ok).toBe(false);
        expect(!subject.ok && subject.error).toMatch(
            /^no base given, no open pull request, and git failed[\s\S]*; give a base with --base$/,
        );
    });
});

describe("gitStatus", () => {
    it("is the porcelain status, empty on a clean tree", async () => {
        expect(await gitStatus(git)).toEqual({ ok: true, value: "" });

        writeFileSync(join(clone, "new.md"), "new\n");

        expect(await gitStatus(git)).toEqual({ ok: true, value: "?? new.md\n" });
    });

    it("lists a new file even when the configuration hides untracked files", async () => {
        run("config", "status.showUntrackedFiles", "no");
        writeFileSync(join(clone, "new.md"), "new\n");

        expect(await gitStatus(git)).toEqual({ ok: true, value: "?? new.md\n" });
    });

    it("leaves out the path it is given, and still reports any other change", async () => {
        mkdirSync(join(clone, "review-out"));
        writeFileSync(join(clone, "review-out", "plan.json"), "{}\n");

        expect(await gitStatus(git)).toEqual({ ok: true, value: "?? review-out/\n" });
        expect(await gitStatus(git, "review-out")).toEqual({ ok: true, value: "" });

        writeFileSync(join(clone, "new.md"), "new\n");

        expect(await gitStatus(git, "review-out")).toEqual({ ok: true, value: "?? new.md\n" });
    });
});

describe("treeFingerprint", () => {
    async function fingerprint(leaveOut?: string): Promise<string> {
        const result = await treeFingerprint(git, clone, leaveOut);
        if (!result.ok) {
            throw new Error(result.error);
        }
        return result.value;
    }

    async function objects(): Promise<string> {
        const counted = await git(["count-objects", "-v"]);
        return counted.ok ? counted.stdout : counted.error;
    }

    it("is a sha256 digest that stays the same while the tree does", async () => {
        const clean = await fingerprint();

        expect(clean).toMatch(/^[0-9a-f]{64}$/);
        expect(await fingerprint()).toBe(clean);
    });

    it("changes when a file already modified is edited again, though its status line does not", async () => {
        writeFileSync(join(clone, "work.md"), "changed\n");
        const [status, before] = [await gitStatus(git), await fingerprint()];

        writeFileSync(join(clone, "work.md"), "changed again\n");

        expect(await gitStatus(git)).toEqual(status);
        expect(await fingerprint()).not.toBe(before);
    });

    it("changes when an untracked file is edited again or made executable", async () => {
        writeFileSync(join(clone, "new.md"), "new\n");
        const before = await fingerprint();
        writeFileSync(join(clone, "new.md"), "newer\n");
        const edited = await fingerprint();
        chmodSync(join(clone, "new.md"), 0o755);

        expect(new Set([before, edited, await fingerprint()]).size).toBe(3);
    });

    it("writes nothing: it only reads git's diff and file list", async () => {
        writeFileSync(join(clone, "new.md"), "new\n");
        const asked: string[] = [];
        const recording: Exec = async (args, input) => {
            asked.push(args[0] ?? "");
            return git(args, input);
        };
        const before = await objects();

        expect((await treeFingerprint(recording, clone)).ok).toBe(true);
        expect(asked).toEqual(["diff", "ls-files"]);
        expect(await objects()).toBe(before);
    });

    it("reads an untracked name holding a newline as one file", async () => {
        writeFileSync(join(clone, "odd\nname.md"), "one\n");
        const before = await fingerprint();

        writeFileSync(join(clone, "odd\nname.md"), "two\n");

        expect(await fingerprint()).not.toBe(before);
    });

    it("counts an untracked link by its text: a dangling one reads, a retargeted one changes", async () => {
        symlinkSync("missing.md", join(clone, "dangling"));
        writeFileSync(join(clone, "a.md"), "same\n");
        writeFileSync(join(clone, "b.md"), "same\n");
        symlinkSync("a.md", join(clone, "link"));
        const before = await fingerprint();

        unlinkSync(join(clone, "link"));
        symlinkSync("b.md", join(clone, "link"));

        expect(await fingerprint()).not.toBe(before);
    });

    it("leaves out the path it is given, and still sees any other change", async () => {
        const before = await fingerprint("review-out");
        mkdirSync(join(clone, "review-out"));
        writeFileSync(join(clone, "review-out", "plan.json"), "{}\n");

        expect(await fingerprint("review-out")).toBe(before);
        expect(await fingerprint()).not.toBe(before);

        writeFileSync(join(clone, "work.md"), "changed\n");

        expect(await fingerprint("review-out")).not.toBe(before);
    });

    // root reads a mode-000 file anyway.
    it.skipIf(process.getuid?.() === 0)(
        "fails, naming the file, when an untracked file cannot be read",
        async () => {
            writeFileSync(join(clone, "secret.md"), "x\n");
            chmodSync(join(clone, "secret.md"), 0o000);

            const result = await treeFingerprint(git, clone);

            chmodSync(join(clone, "secret.md"), 0o644);
            expect(result.ok ? "" : result.error).toMatch(/^could not read secret\.md: EACCES/);
        },
    );

    it("fails when a git call fails", async () => {
        const failing: Exec = async () => Promise.resolve({ ok: false, error: "git failed: boom" });

        expect(await treeFingerprint(failing, clone)).toEqual({
            ok: false,
            error: "git failed: boom",
        });
    });
});

describe("insideRepository", () => {
    it("is the path from the root when the directory is inside the repository", () => {
        expect(insideRepository("/work/repo", "/work/repo/review-out")).toBe("review-out");
        expect(insideRepository("/work/repo", "/work/repo/a/b")).toBe(join("a", "b"));
    });

    it("is nothing for the root itself or a directory outside it", () => {
        expect(insideRepository("/work/repo", "/work/repo")).toBeUndefined();
        expect(insideRepository("/work/repo", "/work/other")).toBeUndefined();
        expect(insideRepository("/work/repo", "/tmp/review-team/x")).toBeUndefined();
    });

    it("keeps a directory whose name only starts with two dots", () => {
        expect(insideRepository("/work/repo", "/work/repo/..out")).toBe("..out");
    });
});

describe("resolveSubject: a report directory in the repository", () => {
    it("is not a change of the working tree", async () => {
        mkdirSync(join(clone, "review-out"));
        writeFileSync(join(clone, "review-out", "plan.json"), "{}\n");

        const left = await resolveSubject(
            { ...dependencies(fakeGh(null)), leaveOut: "review-out" },
            "main",
        );
        const counted = await resolveSubject(dependencies(fakeGh(null)), "main");

        expect(left.ok && left.value.dirty).toBe(false);
        expect(counted.ok && counted.value.dirty).toBe(true);
    });
});
