import { mkdirSync, mkdtempSync } from "node:fs";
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
    fakeSessions,
    fakeWorkspace,
    resolverOf,
    tempState as temporaryState,
} from "./test-fixtures.ts";

const SESSION = "336c83018fca4d13";
const TASK = workTask("linear", "DOT-109", ["personal", "grill-me"], {
    title: "Stage session manager",
});

let state: string;
let root: string;
let worktree: string;

beforeEach(() => {
    state = temporaryState();
    root = mkdtempSync(join(tmpdir(), "launch-root-"));
    mkdirSync(join(root, "dotfiles", ".git"), { recursive: true });
    worktree = mkdtempSync(join(tmpdir(), "launch-worktree-"));
});

afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await Promise.all(
        [state, root, worktree].map(async (dir) => rm(dir, { recursive: true, force: true })),
    );
});

const ok =
    <T>(value: T) =>
    async () =>
        Promise.resolve({ ok: true as const, value });

const answer =
    (structured_output: object): Exec =>
    async () =>
        Promise.resolve({
            ok: true,
            stdout: JSON.stringify({
                type: "result",
                subtype: "success",
                is_error: false,
                structured_output,
            }),
        });

// `--apply --task linear:DOT-109 --stage verify`, with `defaultBranch` (gh repo view) as given.
function verifying(defaultBranch: PullRequests["defaultBranch"]): RunContext {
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
        read: async () => Promise.resolve({ ok: false, error: "unused" }),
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
            // The judgement itself answers at once.
            advice: answer({ model: "sonnet", effort: "medium", reason: "A small diff." }),
            context: () => ({ beads: context, github: context, linear: context }),
            pullRequests: () => pullRequests,
            openspec: async () => Promise.resolve({ ok: true, stdout: "" }),
            git: async () => Promise.resolve({ ok: true, stdout: "" }),
            state,
        },
    };
}

describe("launch: the advice's time limit covers its input reads", () => {
    it("Design D5: a stalled input read does not hold the launch past the advice's 60 s", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        let isAsked = false;
        // `gh repo view` stalled until its own CLI bound (120 s), as `execCommand` gives up.
        const stalled: PullRequests["defaultBranch"] = async () => {
            isAsked = true;
            return new Promise((done) => {
                setTimeout(() => {
                    done({ ok: false, error: "gh timed out after 120 s" });
                }, CLI_TIMEOUT_MS);
            });
        };
        let isSettled = false;
        void launchStep.run(verifying(stalled)).then(() => {
            isSettled = true;
        });
        for (let spins = 0; !isAsked && spins < 10_000; spins += 1) {
            await new Promise((next) => setImmediate(next));
        }
        expect(isAsked).toBe(true);

        // Design D5: "the launch waits at most 60 s for both" (the advice and the naming).
        await vi.advanceTimersByTimeAsync(ADVICE_TIMEOUT_MS + 1000);
        vi.useRealTimers();

        await vi.waitFor(
            () => {
                expect(isSettled).toBe(true);
            },
            { timeout: 3000 },
        );
    });
});
