import { chmodSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeEach, describe, expect, it } from "vitest";

import type { TrackerResult } from "./trackers/tracker.ts";
import {
    RETRY_PULL_TIMEOUT_MS,
    type BeadsSync,
    type PullResult,
    type PushResult,
} from "./trackers/beads-sync.ts";
import {
    renderTriagePushJson,
    renderTriagePushText,
    runTriagePush,
    type TriagePushDeps as TriagePushDependencies,
    type TriagePushReport,
} from "./triage-push.ts";
import { readUnpushed, setUnpushed } from "./unpushed.ts";

const AT = new Date("2026-10-17T09:00:00Z");

const root = mkdtempSync(join(tmpdir(), "autonomous-triage-push-"));
afterAll(() => {
    rmSync(root, { recursive: true, force: true });
});

let state = "";
let counter = 0;
beforeEach(() => {
    counter += 1;
    state = join(root, `state-${counter}`);
});

interface Script {
    remotes?: TrackerResult<boolean>;
    pushes?: PushResult[];
    pulls?: PullResult[];
}

// A fake Beads sync that answers from a script and records each call, in order.
function fakeSync(script: Script = {}) {
    const calls: string[] = [];
    const pushes = [...(script.pushes ?? [])];
    const pulls = [...(script.pulls ?? [])];
    const sync: BeadsSync = {
        async remotes() {
            calls.push("remotes");
            return Promise.resolve(script.remotes ?? { ok: true, value: true });
        },
        async pull(timeoutMs) {
            calls.push(`pull:${String(timeoutMs)}`);
            return Promise.resolve(pulls.shift() ?? { ok: true });
        },
        async push() {
            calls.push("push");
            return Promise.resolve(pushes.shift() ?? { ok: true });
        },
    };
    return { sync, calls };
}

const behind: PushResult = { ok: false, behind: true, error: "bd dolt push: rejected" };
const refused: PushResult = { ok: false, behind: false, error: "bd dolt push: unreachable" };

function dependenciesFor(sync: BeadsSync | null): TriagePushDependencies {
    return { state, beads: () => ({ ok: true, sync }) };
}

async function run(script: Script = {}, recorded = true) {
    if (recorded) {
        await setUnpushed(state, AT);
    }
    const { sync, calls } = fakeSync(script);
    const report = await runTriagePush(dependenciesFor(sync), AT);
    return { report, calls };
}

describe("runTriagePush, the rows of the outcome table", () => {
    it("nothing to push: no record means no bd call and no resolution of the Beads source", async () => {
        const { sync, calls } = fakeSync();
        let resolved = 0;
        const report = await runTriagePush(
            {
                state,
                beads: () => {
                    resolved += 1;
                    return { ok: true, sync };
                },
            },
            AT,
        );
        expect(report).toMatchObject({ outcome: "nothing to push", retried: false });
        expect(calls).toEqual([]);
        expect(resolved).toBe(0);
    });

    it("no remote: clears the record, makes no push and gives no reason", async () => {
        const { report, calls } = await run({ remotes: { ok: true, value: false } });
        expect(report).toMatchObject({ outcome: "no remote", retried: false });
        expect(report.reason).toBeUndefined();
        expect(report.warning).toBeUndefined();
        expect(calls).toEqual(["remotes"]);
        expect(await readUnpushed(state)).toBe(false);
    });

    it("no remote: Beads not enabled, or no sync wired, is treated as no remote and clears the record", async () => {
        await setUnpushed(state, AT);
        const report = await runTriagePush(dependenciesFor(null), AT);
        expect(report).toMatchObject({ outcome: "no remote", retried: false });
        expect(await readUnpushed(state)).toBe(false);
    });

    it("pushed at the first try: one push, not retried, record cleared", async () => {
        const { report, calls } = await run();
        expect(report).toMatchObject({ outcome: "pushed", retried: false });
        expect(report.warning).toBeUndefined();
        expect(calls).toEqual(["remotes", "push"]);
        expect(await readUnpushed(state)).toBe(false);
    });

    it("failed: another push error fails at once, with no pull and no retry", async () => {
        const { report, calls } = await run({ pushes: [refused] });
        expect(report).toMatchObject({
            outcome: "failed",
            retried: false,
            reason: "bd dolt push: unreachable",
        });
        expect(calls).toEqual(["remotes", "push"]);
        expect(await readUnpushed(state)).toBe(false);
    });

    it("failed: a remote list that fails is a failed push, with no push", async () => {
        const { report, calls } = await run({
            remotes: { ok: false, error: "bd dolt remote list --json: exit 1" },
        });
        expect(report).toMatchObject({
            outcome: "failed",
            retried: false,
            reason: "bd dolt remote list --json: exit 1",
        });
        expect(calls).toEqual(["remotes"]);
        expect(await readUnpushed(state)).toBe(false);
    });

    it("failed: a configuration that cannot be loaded is a failed push and clears the record", async () => {
        await setUnpushed(state, AT);
        const report = await runTriagePush(
            { state, beads: () => ({ ok: false, error: "/x/config.json: unreadable" }) },
            AT,
        );
        expect(report).toMatchObject({ outcome: "failed", reason: "/x/config.json: unreadable" });
        expect(await readUnpushed(state)).toBe(false);
    });

    it("f5: a record that exists but cannot be checked is not reported as nothing to push", async () => {
        await setUnpushed(state, AT);
        chmodSync(state, 0o000);
        try {
            const { sync } = fakeSync();
            const report = await runTriagePush(dependenciesFor(sync), AT);
            expect(report.outcome).not.toBe("nothing to push");
        } finally {
            chmodSync(state, 0o755);
        }
    });

    it("a record that cannot be removed does not replace the push outcome and its warning", async () => {
        await setUnpushed(state, AT);
        chmodSync(state, 0o555);
        try {
            const { sync } = fakeSync({ pushes: [refused] });
            const report = await runTriagePush(dependenciesFor(sync), AT);
            expect(report).toMatchObject({ outcome: "failed", reason: refused.error });
            expect(report.warning).toBeDefined();
        } finally {
            chmodSync(state, 0o755);
        }
    });

    it("a record that cannot be removed does not turn a pushed outcome into a rejection", async () => {
        await setUnpushed(state, AT);
        chmodSync(state, 0o555);
        try {
            const { sync } = fakeSync();
            const report = await runTriagePush(dependenciesFor(sync), AT);
            expect(report.outcome).toBe("pushed");
        } finally {
            chmodSync(state, 0o755);
        }
    });

    it("a record that cannot be removed is named on stderr, whatever the outcome", async () => {
        await setUnpushed(state, AT);
        chmodSync(state, 0o555);
        try {
            const lines: string[] = [];
            const stderr = (text: string) => lines.push(text);
            await runTriagePush({ ...dependenciesFor(fakeSync().sync), stderr }, AT);
            await runTriagePush(
                { ...dependenciesFor(fakeSync({ pushes: [refused] }).sync), stderr },
                AT,
            );
            expect(lines).toEqual([
                expect.stringContaining("the record of unpushed answers could not be cleared: "),
                expect.stringContaining("the record of unpushed answers could not be cleared: "),
            ]);
        } finally {
            chmodSync(state, 0o755);
        }
    });
});

describe("runTriagePush, the retry", () => {
    it("a push behind the remote pulls with the retry limit, pushes once more and reports pushed, retried", async () => {
        const { report, calls } = await run({ pushes: [behind, { ok: true }] });
        expect(report).toMatchObject({ outcome: "pushed", retried: true });
        expect(calls).toEqual(["remotes", "push", `pull:${RETRY_PULL_TIMEOUT_MS}`, "push"]);
        expect(await readUnpushed(state)).toBe(false);
    });

    it("a retry rejected again fails with exactly two pushes and the second error as the reason", async () => {
        const { report, calls } = await run({
            pushes: [behind, { ok: false, behind: true, error: "bd dolt push: rejected twice" }],
        });
        expect(report).toMatchObject({
            outcome: "failed",
            retried: true,
            reason: "bd dolt push: rejected twice",
        });
        expect(calls.filter((call) => call === "push")).toHaveLength(2);
        expect(calls).toEqual(["remotes", "push", `pull:${RETRY_PULL_TIMEOUT_MS}`, "push"]);
        expect(await readUnpushed(state)).toBe(false);
    });

    it("a retry pull that leaves a conflict fails with that reason and makes no second push", async () => {
        const { report, calls } = await run({
            pushes: [behind],
            pulls: [{ ok: false, kind: "conflict", error: "a conflict is unresolved: 1" }],
        });
        expect(report).toMatchObject({
            outcome: "failed",
            retried: false,
            reason: "a conflict is unresolved: 1",
        });
        expect(calls).toEqual(["remotes", "push", `pull:${RETRY_PULL_TIMEOUT_MS}`]);
        expect(await readUnpushed(state)).toBe(false);
    });

    it("a failed retry pull fails with the pull's reason and makes no second push", async () => {
        const { report, calls } = await run({
            pushes: [behind],
            pulls: [{ ok: false, kind: "pull", error: "bd dolt pull: timed out" }],
        });
        expect(report).toMatchObject({ outcome: "failed", reason: "bd dolt pull: timed out" });
        expect(calls.filter((call) => call === "push")).toHaveLength(1);
    });
});

describe("runTriagePush, the warning of a failure", () => {
    it("says the answers are on this machine only and another machine may ask again", async () => {
        const { report } = await run({ pushes: [refused] });
        expect(report.warning).toBe(
            "the answers are saved on this machine only; another machine may ask the same questions",
        );
    });
});

describe("the renderers", () => {
    const base = { schema: "autonomous.triage-push.v1", startedAt: AT.toISOString() } as const;
    const reports: Record<string, TriagePushReport> = {
        nothing: { ...base, outcome: "nothing to push", retried: false },
        noRemote: { ...base, outcome: "no remote", retried: false },
        pushed: { ...base, outcome: "pushed", retried: false },
        retried: { ...base, outcome: "pushed", retried: true },
        failed: {
            ...base,
            outcome: "failed",
            retried: true,
            reason: "bd dolt push: rejected twice",
            warning:
                "the answers are saved on this machine only; another machine may ask the same questions",
        },
    };

    it("prints one autonomous.triage-push.v1 document with --json", () => {
        expect(JSON.parse(renderTriagePushJson(reports.nothing!))).toEqual({
            schema: "autonomous.triage-push.v1",
            startedAt: "2026-10-17T09:00:00.000Z",
            outcome: "nothing to push",
            retried: false,
        });
        expect(JSON.parse(renderTriagePushJson(reports.failed!))).toEqual(reports.failed);
    });

    it("prints the outcome line first, and no retried line when nothing was pushed", () => {
        expect(renderTriagePushText(reports.nothing!)).toBe(
            ["triage push — started 2026-10-17T09:00:00.000Z", "outcome: nothing to push"].join(
                "\n",
            ),
        );
        expect(renderTriagePushText(reports.noRemote!)).toBe(
            ["triage push — started 2026-10-17T09:00:00.000Z", "outcome: no remote"].join("\n"),
        );
    });

    it("says whether a push was retried", () => {
        expect(renderTriagePushText(reports.pushed!)).toContain("retried: no");
        expect(renderTriagePushText(reports.retried!)).toContain("retried: yes");
    });

    it("gives the reason and the warning of a failure", () => {
        expect(renderTriagePushText(reports.failed!)).toBe(
            [
                "triage push — started 2026-10-17T09:00:00.000Z",
                "outcome: failed",
                "retried: yes",
                "reason: bd dolt push: rejected twice",
                "warning: the answers are saved on this machine only; another machine may ask the same questions",
            ].join("\n"),
        );
    });
});
