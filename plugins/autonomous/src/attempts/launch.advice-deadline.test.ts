import { execFileSync } from "node:child_process";
import {
    closeSync,
    constants,
    mkdirSync,
    mkdtempSync,
    openSync,
    readFileSync,
    writeFileSync,
} from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ContextReader } from "../context/types.ts";
import { CLI_TIMEOUT_MS, type Exec } from "../exec.ts";
import { config, trackers } from "../label-triage/test-fixtures.ts";
import type { PullRequests } from "../pull-request/port.ts";
import type { RunContext } from "../runner.ts";
import { fakeReader, selectContext, workTask } from "../select/test-fixtures.ts";
import { ADVICE_TIMEOUT_MS } from "../sessions/advice.ts";
import { verifyStage } from "../stages/verify/stage.ts";
import { launchStep } from "./launch.ts";
import {
    attemptDir,
    readRecord,
    receiptPath,
    receivedRecommendationPath,
    recommendationPath,
    recordPath,
    writeRecord,
} from "./state.ts";
import { fakeSessions, fakeWorkspace, record, resolverOf, tempState } from "./test-fixtures.ts";

// Settled lookups of the recommendation, so a test lets the faked time pass after a real file read.
const lookups = vi.hoisted(() => ({ settled: 0 }));

vi.mock("./received.ts", async (importOriginal) => {
    const actual = await importOriginal<typeof import("./received.ts")>();
    return {
        ...actual,
        findRecommendation: async (...args: Parameters<typeof actual.findRecommendation>) => {
            const found = await actual.findRecommendation(...args);
            lookups.settled += 1;
            return found;
        },
    };
});

const SESSION = "336c83018fca4d13";
const TASK = workTask("linear", "DOT-109", ["personal", "grill-me"], {
    title: "Stage session manager",
});

let state: string;
let root: string;
let worktree: string;

beforeEach(() => {
    lookups.settled = 0;
    state = tempState();
    root = mkdtempSync(join(tmpdir(), "launch-root-"));
    mkdirSync(join(root, "dotfiles", ".git"), { recursive: true });
    worktree = mkdtempSync(join(tmpdir(), "launch-worktree-"));
});

afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await Promise.all(
        [state, root, worktree].map((dir) => rm(dir, { recursive: true, force: true })),
    );
});

const ok =
    <T>(value: T) =>
    () =>
        Promise.resolve({ ok: true as const, value });

const answer =
    (structured_output: object): Exec =>
    () =>
        Promise.resolve({
            ok: true,
            stdout: JSON.stringify({
                type: "result",
                subtype: "success",
                is_error: false,
                structured_output,
            }),
        });

// The judgement itself answers at once.
const judging = answer({ model: "sonnet", effort: "medium", reason: "A small diff." });

// `--apply --task linear:DOT-109 --stage verify`, with `defaultBranch` (gh repo view) as given.
function verifying(
    defaultBranch: PullRequests["defaultBranch"],
    advice: Exec = judging,
): RunContext {
    vi.spyOn(verifyStage, "prerequisites").mockResolvedValue({
        ok: true,
        context: { change: "add-advice" },
    });
    vi.spyOn(verifyStage, "prompt").mockReturnValue("THE PROMPT");
    const calls: string[] = [];
    const sessions = fakeSessions({
        calls,
        placement: ok("Dotfiles"),
        create: ok({ id: SESSION, group: "Dotfiles" }),
        start: ok(undefined),
    });
    const resolve = resolverOf({ aoe: sessions, rex: fakeSessions({}) });
    const workspace = fakeWorkspace({ prepare: ok({ path: worktree, created: true }) });
    const tracked = trackers(calls, { linear: [TASK] });
    const base = selectContext({
        calls,
        readers: [
            fakeReader("linear", [TASK], calls, {
                details: { "DOT-109": { project: "Dotfiles" } },
            }),
        ],
        config: { ...config(), workspace: { root } },
        results: [],
        args: { apply: true, task: { source: "linear", id: "DOT-109" }, stage: "verify" },
    });
    const context: ContextReader = {
        source: "linear",
        read: () => Promise.resolve({ ok: false, error: "unused" }),
    };
    const pullRequests = { defaultBranch } as Partial<PullRequests> as PullRequests;
    return {
        ...base,
        io: {
            ...base.io,
            trackers: () => tracked,
            sessions: () => resolve,
            workspace: () => workspace,
            naming: answer({ title: "Stage manager" }),
            advice,
            context: () => ({ beads: context, github: context, linear: context }),
            pullRequests: () => pullRequests,
            openspec: () => Promise.resolve({ ok: true, stdout: "" }),
            git: () => Promise.resolve({ ok: true, stdout: "" }),
            state,
        },
    };
}

describe("launch: the advice's time limit covers its input reads", () => {
    it("Design D5: a stalled input read does not hold the launch past the advice's 60 s", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        let asked = false;
        // `gh repo view` stalled until its own CLI bound (120 s), as `execCommand` gives up.
        const stalled: PullRequests["defaultBranch"] = () => {
            asked = true;
            return new Promise((done) => {
                setTimeout(() => {
                    done({ ok: false, error: "gh timed out after 120 s" });
                }, CLI_TIMEOUT_MS);
            });
        };
        let settled = false;
        void launchStep.run(verifying(stalled)).then(() => {
            settled = true;
        });
        for (let spins = 0; !asked && spins < 10_000; spins += 1) {
            await new Promise((next) => setImmediate(next));
        }
        expect(asked).toBe(true);

        // Design D5: "the launch waits at most 60 s for both" (the advice and the naming).
        await vi.advanceTimersByTimeAsync(ADVICE_TIMEOUT_MS + 1_000);
        vi.useRealTimers();

        await vi.waitFor(
            () => {
                expect(settled).toBe(true);
            },
            { timeout: 3_000 },
        );
    });
});

describe("launch: a stalled read or judgement and the session recommendation", () => {
    const LEFT_BY = "linear:DOT-109:implement:1";
    const VERIFY = "linear:DOT-109:verify:1";
    const RECOMMENDED = {
        from: LEFT_BY,
        model: "haiku",
        effort: "low",
        reason: "The next session only checks.",
    };
    // The share of the advice's limit that each of its reads gets.
    const READ_LIMIT_MS = 15_000;

    // A closed, saved `implement` attempt; the path its recommendation goes to.
    async function saved(): Promise<string> {
        await writeRecord(state, record({ id: LEFT_BY, stage: "implement", state: "completed" }));
        const dir = attemptDir(state, LEFT_BY);
        writeFileSync(receiptPath(dir), "{}");
        return recommendationPath(dir);
    }

    async function recommended(): Promise<void> {
        const { from: _, ...pair } = RECOMMENDED;
        const file = { schema: "autonomous.recommendation.v1", stage: "verify", ...pair };
        writeFileSync(await saved(), JSON.stringify(file));
    }

    // Launches with the timers faked, and lets `ms` pass once `asked` holds.
    async function launchedAfter(ctx: RunContext, asked: () => boolean, ms: number) {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        const running = launchStep.run(ctx);
        for (let spins = 0; !asked() && spins < 10_000; spins += 1) {
            await new Promise((next) => setImmediate(next));
        }
        expect(asked()).toBe(true);
        await vi.advanceTimersByTimeAsync(ms);
        vi.useRealTimers();
        return running;
    }

    const kept = (): unknown =>
        JSON.parse(readFileSync(receivedRecommendationPath(attemptDir(state, VERIFY)), "utf8"));

    const inputErrors = async () =>
        (await readRecord(recordPath(attemptDir(state, VERIFY)))).advice?.inputs.errors;

    it("a recommendation whose read hangs is given up after its own limit, and the judgement made", async () => {
        const file = await saved();
        execFileSync("mkfifo", [file]); // opening it waits for a writer that never comes
        const defaultBranch = vi.fn(ok("main"));
        const advice = vi.fn(judging);

        try {
            const result = await launchedAfter(
                verifying(defaultBranch, advice),
                () => defaultBranch.mock.calls.length > 0,
                READ_LIMIT_MS,
            );

            expect(result.data).toMatchObject({
                recommendation: null,
                advice: { origin: "advised" },
                attempt: { state: "started" },
            });
            expect(advice).toHaveBeenCalledTimes(1);
            expect(await inputErrors()).toContain(
                "reading the session recommendation timed out after 15 s",
            );
        } finally {
            closeSync(openSync(file, constants.O_WRONLY | constants.O_NONBLOCK)); // frees the read
        }
    });

    it("a stalled diff does not lose the recommendation", async () => {
        await recommended();
        const defaultBranch = vi.fn(() => new Promise<never>(() => undefined));
        const advice = vi.fn(judging);

        const result = await launchedAfter(
            verifying(defaultBranch, advice),
            () => defaultBranch.mock.calls.length > 0 && lookups.settled > 0,
            READ_LIMIT_MS,
        );

        expect(advice.mock.calls[0]?.[1]).toContain('"diff": "unknown"');
        expect(advice.mock.calls[0]?.[1]).toContain('"leftBy": "implement"');
        expect(result.data).toMatchObject({
            recommendation: RECOMMENDED,
            advice: { origin: "advised" },
        });
        expect(kept()).toMatchObject(RECOMMENDED);
    });

    it("the advice's own timeout keeps the recommendation already read", async () => {
        await recommended();
        const advice = vi.fn(() => new Promise<never>(() => undefined));

        const result = await launchedAfter(
            verifying(ok("main"), advice),
            () => advice.mock.calls.length > 0,
            ADVICE_TIMEOUT_MS,
        );

        expect(result.data).toMatchObject({
            recommendation: RECOMMENDED,
            advice: { origin: "fallback", error: "the advice timed out after 60 s" },
            attempt: { state: "started" },
        });
        expect(kept()).toMatchObject(RECOMMENDED);
    });
});
