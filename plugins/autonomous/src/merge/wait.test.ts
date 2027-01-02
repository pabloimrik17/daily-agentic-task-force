import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { listRecords } from "../attempts/state.ts";
import type { Exec } from "../exec.ts";
import type { Tracker, TrackerResult } from "../label-triage/trackers/tracker.ts";
import type { PullRequestsFactory } from "../pull-request/port.ts";
import { NOW } from "../quota-gate/test-fixtures.ts";
import type { Wait } from "../read-back.ts";
import { linearWorkReader } from "../select/readers/linear.ts";
import {
    closingTrackers,
    fakePullRequests,
    readyToMergeState,
    type PullRequestFacts,
} from "../select/test-fixtures.ts";
import { fakeLabels } from "../transition/test-fixtures.ts";
import { mergeCheck, type MergeVerdict } from "./wait.ts";

const TASK = { source: "linear", id: "DOT-7" } as const;
const MINUTE_MS = 60_000;
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * MINUTE_MS);
const MERGED = {
    number: 12,
    url: "https://example.test/pull/12",
    title: "Build",
    state: "MERGED",
} as const;

const kept: string[] = [];

afterEach(() => {
    for (const directory of kept.splice(0)) {
        rmSync(directory, { recursive: true, force: true });
    }
});

interface Setup {
    laterAt?: Date;
    facts?: PullRequestFacts;
    apply?: boolean;
    interval?: number;
    git?: Exec;
    path?: string;
    records?: boolean; // false: the state holds no attempt of the task
    labels?: string[];
    tracker?: Partial<Tracker>; // methods that replace the fake's
    wait?: Wait; // one that does not sleep, for a read-back that does not settle
}

// The check over a state directory holding the task's ready-to-merge attempt, and the calls made.
async function setup(options: Setup = {}) {
    const calls: string[] = [];
    const state = await readyToMergeState(TASK, {
        ...(options.laterAt !== undefined && { laterAt: options.laterAt }),
        ...(options.path !== undefined && { path: options.path }),
    });
    kept.push(state);
    const records = options.records === false ? [] : await listRecords(state);
    const trackers = closingTrackers(
        calls,
        TASK.id,
        options.labels ?? ["personal", "ready-to-merge"],
    );
    const pullRequests = vi.fn(fakePullRequests(calls, options.facts ?? { any: MERGED }));
    const check = mergeCheck({
        state,
        records,
        now: NOW,
        askAgainIterations: 10,
        intervalMinutes: options.interval ?? 10,
        apply: options.apply ?? false,
        pullRequests,
        git:
            options.git ??
            (async (args) => {
                calls.push(`git ${args.join(" ")}`);
                return Promise.resolve({ ok: true, stdout: "" });
            }),
        aliases: () => undefined,
        tracker: () => ({ ...trackers.linear, ...options.tracker }),
        wait: options.wait,
    });
    return { check, calls, pullRequests };
}

async function verdictOf(
    options: Setup = {},
): Promise<{ verdict: MergeVerdict | null; calls: string[]; pullRequests: PullRequestsFactory }> {
    const { check, calls, pullRequests } = await setup(options);
    const checked = await check(TASK);
    if (!checked.ok) {
        throw new Error(checked.error);
    }
    return { verdict: checked.value, calls, pullRequests };
}

const detailOf = (verdict: MergeVerdict | null) =>
    verdict?.kind === "merged" ? verdict.detail : "";

describe("mergeCheck: a task asked later waits", () => {
    const open = { facts: { any: null } } as const;

    it("Within the wait: the task waits until 70 minutes from now", async () => {
        const { verdict } = await verdictOf({ ...open, laterAt: ago(30) });

        expect(verdict).toEqual({
            kind: "asked-later",
            until: new Date(NOW.getTime() + 70 * MINUTE_MS),
        });
    });

    it("Wait over: the task is a candidate", async () => {
        expect((await verdictOf({ ...open, laterAt: ago(100) })).verdict).toBeNull();
    });

    it("Interval changed: 5 minutes and an answer 50 minutes ago make the task a candidate", async () => {
        expect((await verdictOf({ ...open, laterAt: ago(50), interval: 5 })).verdict).toBeNull();
    });

    it("An answer other than later starts no wait", async () => {
        expect((await verdictOf(open)).verdict).toBeNull();
    });

    it("A task of no ready-to-merge attempt does not wait", async () => {
        const state = await readyToMergeState(TASK, { laterAt: ago(30), stage: "external-review" });
        kept.push(state);
        const check = mergeCheck({
            state,
            records: await listRecords(state),
            now: NOW,
            askAgainIterations: 10,
            intervalMinutes: 10,
            apply: false,
            pullRequests: fakePullRequests([], { any: null }),
            git: async () => Promise.reject(new Error("no git expected")),
            aliases: () => undefined,
            tracker: () => closingTrackers([], TASK.id, []).linear,
        });

        expect(await check(TASK)).toEqual({ ok: true, value: null });
    });
});

describe("mergeCheck: a pull request merged by hand finishes the task", () => {
    it("Merged by hand: with --apply the task is closed, loses ready-to-merge and the report says so", async () => {
        const { verdict, calls } = await verdictOf({ apply: true });

        expect(verdict).toEqual({
            kind: "merged",
            detail: "pull request #12 is merged; the task is closed and no longer carries ready-to-merge",
        });
        expect(calls).toEqual([
            "pr findAny feature/DOT-109-stage-session-manager",
            "linear:closeTask:DOT-7",
            "linear:removeLabel:DOT-7:ready-to-merge",
        ]);
    });

    it("Dry run: the task is reported as merged and nothing is written", async () => {
        const { verdict, calls } = await verdictOf();

        expect(verdict?.kind).toBe("merged");
        expect(detailOf(verdict)).toContain("run with --apply to finish the task");
        expect(calls).toEqual(["pr findAny feature/DOT-109-stage-session-manager"]);
    });

    it("Merged during the wait: the task is merged, not asked later", async () => {
        const { verdict } = await verdictOf({ laterAt: ago(30) });

        expect(verdict).toMatchObject({ kind: "merged" });
    });

    it("No attempt record: the pull request is not looked for", async () => {
        const { verdict, calls } = await verdictOf({ records: false, apply: true });

        expect(verdict).toBeNull();
        expect(calls).toEqual([]);
    });

    it("An open or closed pull request is not a merged one", async () => {
        const closed = { ...MERGED, state: "CLOSED" } as const;

        expect((await verdictOf({ facts: { any: closed }, apply: true })).verdict).toBeNull();
        expect((await verdictOf({ apply: true, facts: {} })).verdict).toBeNull();
    });

    it("The branch of the latest attempt of any stage names the pull request", async () => {
        const state = await readyToMergeState(TASK, { stage: "external-review" });
        kept.push(state);
        const calls: string[] = [];
        const check = mergeCheck({
            state,
            records: await listRecords(state),
            now: NOW,
            askAgainIterations: 10,
            intervalMinutes: 10,
            apply: false,
            pullRequests: fakePullRequests(calls, { any: MERGED }),
            git: async () => Promise.reject(new Error("no git expected")),
            aliases: () => undefined,
            tracker: () => closingTrackers([], TASK.id, []).linear,
        });

        expect(await check(TASK)).toMatchObject({ ok: true, value: { kind: "merged" } });
    });

    it("A lookup that fails is an error naming the branch", async () => {
        const { check } = await setup({ facts: { any: "gh: rate limited" } });

        expect(await check(TASK)).toEqual({
            ok: false,
            error: "cannot find the pull request of the branch feature/DOT-109-stage-session-manager: gh: rate limited",
        });
    });

    it("A failure to finish is reported with its reason and the workspace is kept", async () => {
        const calls: string[] = [];
        const gitCalls: string[] = [];
        const path = mkdtempSync(join(tmpdir(), "merge-wait-workspace-"));
        kept.push(path);
        const state = await readyToMergeState(TASK, { path });
        kept.push(state);
        const failing = closingTrackers(calls, TASK.id, ["ready-to-merge"]);
        const check = mergeCheck({
            state,
            records: await listRecords(state),
            now: NOW,
            askAgainIterations: 10,
            intervalMinutes: 10,
            apply: true,
            pullRequests: fakePullRequests(calls, { any: MERGED }),
            git: async (args) => {
                gitCalls.push(args.join(" "));
                return Promise.reject(new Error("no git expected"));
            },
            aliases: () => undefined,
            tracker: () => ({
                ...failing.linear,
                closeTask: async () =>
                    Promise.resolve({ ok: false, error: "linear issue update: offline" }),
            }),
        });
        const checked = await check(TASK);

        expect(checked).toMatchObject({
            ok: true,
            value: {
                kind: "merged",
                detail: "pull request #12 is merged; cannot finish the task: closing DOT-7: linear issue update: offline; the next run tries again",
            },
        });
        expect(gitCalls).toEqual([]);
        expect(existsSync(path)).toBe(true);
    });

    it("The clean workspace is removed, never by force", async () => {
        const path = mkdtempSync(join(tmpdir(), "merge-wait-workspace-"));
        kept.push(path);
        const { verdict, calls } = await verdictOf({ apply: true, path });

        expect(detailOf(verdict)).toContain(`; workspace ${path} removed`);
        expect(calls.filter((call) => call.startsWith("git"))).toEqual([
            `git -c status.showUntrackedFiles=all -C ${path} status --porcelain`,
            `git -c status.showUntrackedFiles=all -C /w/dotfiles worktree remove ${path}`,
        ]);
    });

    it("A workspace with changes is kept and reported", async () => {
        const path = mkdtempSync(join(tmpdir(), "merge-wait-workspace-"));
        kept.push(path);
        const git: Exec = async (args) =>
            Promise.resolve({ ok: true, stdout: args.includes("status") ? " M file.ts\n" : "" });
        const { verdict } = await verdictOf({ apply: true, path, git });

        expect(detailOf(verdict)).toContain(
            `; workspace ${path} kept: it has uncommitted or untracked changes`,
        );
    });

    // Its parent is unreadable during the check, so access() fails with EACCES, not ENOENT.
    it("A workspace access() cannot read is kept and reported as a note, not passed over in silence", async () => {
        const root = mkdtempSync(join(tmpdir(), "merge-wait-locked-"));
        kept.push(root);
        const parent = join(root, "locked");
        const path = join(parent, "workspace");
        mkdirSync(path, { recursive: true });
        const git: Exec = async () =>
            Promise.resolve({
                ok: false,
                error: `git: cannot change to '${path}': Permission denied`,
            });
        const { check } = await setup({ apply: true, path, git });
        chmodSync(parent, 0o000);
        const checked = await check(TASK).finally(() => {
            chmodSync(parent, 0o755);
        });

        expect(existsSync(path)).toBe(true);
        expect(checked).toMatchObject({ ok: true, value: { kind: "merged" } });
        const detail = checked.ok && checked.value?.kind === "merged" ? checked.value.detail : "";
        expect(detail).toContain(`workspace ${path} kept`);
    });
});

describe("mergeCheck: a merged pull request keeps no stage label", () => {
    const carries = ["AFK", "ready-to-merge"];
    const labels = ["personal", "AFK", "ready-to-merge"];

    it("Merged by hand: no stage label, and the task's autonomy label and by-autonomous", async () => {
        const shows = fakeLabels({ carries });
        const { verdict, pullRequests } = await verdictOf({
            apply: true,
            labels,
            facts: { any: MERGED, labels: shows },
        });

        // The repository, not the worktree: that one is removed before the labels are set.
        expect(pullRequests).toHaveBeenCalledExactlyOnceWith("/w/dotfiles");
        expect(detailOf(verdict)).not.toContain("warning");
        expect(shows.carries).toEqual(["AFK", "by-autonomous"]);
        expect(shows.calls.at(-1)).toBe("changeLabels 12 +[by-autonomous] -[ready-to-merge]");
    });

    it("Dry run: the pull request's labels are neither read nor changed", async () => {
        const shows = fakeLabels({ carries });
        await verdictOf({ labels, facts: { any: MERGED, labels: shows } });

        expect(shows.calls).toEqual([]);
    });

    it("Merge: a removal that fails joins the detail, with no retry, and the task stays finished", async () => {
        const failures = { changeLabels: "gh pr edit: HTTP 502" };
        const shows = fakeLabels({ carries, failures });
        const { verdict, calls } = await verdictOf({
            apply: true,
            labels,
            facts: { any: MERGED, labels: shows },
        });

        expect(verdict).toEqual({
            kind: "merged",
            detail: "pull request #12 is merged; the task is closed and no longer carries ready-to-merge; warning: pull request labels: changing the labels of #12: gh pr edit: HTTP 502",
        });
        expect(calls).toContain("linear:closeTask:DOT-7");
    });

    it("a task that could not be finished leaves the labels as they are", async () => {
        const shows = fakeLabels({ carries });
        const { check } = await setup({
            apply: true,
            labels,
            facts: { any: MERGED, labels: shows },
            tracker: {
                closeTask: async (): Promise<TrackerResult<void>> =>
                    Promise.resolve({ ok: false, error: "linear: offline" }),
            },
        });

        expect(await check(TASK)).toMatchObject({ ok: true, value: { retry: true } });
        expect(shows.calls).toEqual([]);
    });

    it("the read-back fails once the task lost its label: retry, and the pull request still loses its stage label", async () => {
        const shows = fakeLabels({ carries });
        const closing: string[] = [];
        const { linear } = closingTrackers(closing, TASK.id, labels);
        const readTask: Tracker["readTask"] = async (id) =>
            closing.includes("linear:removeLabel:DOT-7:ready-to-merge")
                ? Promise.resolve({ ok: false, error: "linear: offline" })
                : linear.readTask(id);
        const { verdict } = await verdictOf({
            apply: true,
            facts: { any: MERGED, labels: shows },
            tracker: { ...linear, readTask },
        });

        expect(verdict).toEqual({
            kind: "merged",
            detail: "pull request #12 is merged; cannot finish the task: reading DOT-7 back: linear: offline; the next run tries again",
            retry: true,
        });
        expect(shows.carries).toEqual(["AFK", "by-autonomous"]);
    });

    it("the read-back never shows the removal: retry, and the pull request still loses its stage label", async () => {
        const shows = fakeLabels({ carries });
        const { linear } = closingTrackers([], TASK.id, labels);
        const readTask: Tracker["readTask"] = async (id) => {
            const read = await linear.readTask(id);
            return read.ok ? { ok: true, value: { ...read.value, labels } } : read;
        };
        const { check } = await setup({
            apply: true,
            facts: { any: MERGED, labels: shows },
            tracker: { ...linear, readTask },
            wait: async () => Promise.resolve(),
        });

        expect(await check(TASK)).toMatchObject({
            ok: true,
            value: {
                detail: expect.stringContaining("expected closed without ready-to-merge") as string,
                retry: true,
            },
        });
        expect(shows.carries).toEqual(["AFK", "by-autonomous"]);
    });

    it("the task's own label cannot be removed: retry, and the pull request's labels are not touched", async () => {
        const shows = fakeLabels({ carries });
        const { verdict } = await verdictOf({
            apply: true,
            labels,
            facts: { any: MERGED, labels: shows },
            tracker: {
                removeLabel: async (): Promise<TrackerResult<void>> =>
                    Promise.resolve({ ok: false, error: "linear: offline" }),
            },
        });

        expect(verdict).toMatchObject({ retry: true });
        expect(shows.calls).toEqual([]);
    });
});

// The task as linear lists it on the next run: closed (state type completed), still labelled.
function listingOf(labels: readonly string[]) {
    return [
        {
            id: "synthetic-DOT-7",
            identifier: TASK.id,
            title: "Task",
            priority: 2,
            priorityLabel: "High",
            updatedAt: "2026-01-01T00:00:00Z",
            state: { name: "Done", type: "completed", color: "#000000" },
            labels: labels.map((name) => ({ name })),
            inverseRelations: [],
        },
    ];
}

describe("a label removal that fails after the close", () => {
    it("is tried again by the next run, as the detail and the spec promise", async () => {
        const calls: string[] = [];
        const state = await readyToMergeState(TASK);
        kept.push(state);
        const closing = closingTrackers(calls, TASK.id, ["personal", "ready-to-merge"]);
        const tracker = {
            ...closing.linear,
            removeLabel: async () =>
                Promise.resolve({ ok: false as const, error: "linear: offline" }),
        };
        const check = mergeCheck({
            state,
            records: await listRecords(state),
            now: NOW,
            askAgainIterations: 10,
            intervalMinutes: 10,
            apply: true,
            pullRequests: fakePullRequests(calls, { any: MERGED }),
            git: async () => Promise.reject(new Error("no git expected")),
            aliases: () => undefined,
            tracker: () => tracker,
        });

        const first = await check(TASK);
        expect(first).toMatchObject({
            ok: true,
            value: {
                kind: "merged",
                detail: "pull request #12 is merged; cannot finish the task: removing ready-to-merge from DOT-7: linear: offline; the next run tries again",
            },
        });
        const after = await tracker.readTask(TASK.id);
        expect(after.ok && after.value).toMatchObject({
            closed: true,
            labels: ["personal", "ready-to-merge"],
        });

        // The next run's select step lists the work through the reader; only a listed task
        // reaches the merge check again.
        const exec = vi.fn<Exec>().mockResolvedValueOnce({
            ok: true,
            stdout: JSON.stringify(listingOf(["personal", "ready-to-merge"])),
        });
        const listed = await linearWorkReader(exec, { enabled: true }).list();
        expect(listed.ok && listed.value.map((task) => task.id)).toContain(TASK.id);
    });
});
