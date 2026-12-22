import { execFileSync } from "node:child_process";
import { closeSync, constants, openSync } from "node:fs";
import { mkdir, rm, symlink, writeFile } from "node:fs/promises";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { StageId } from "../stages/stage.ts";
import { findRecommendation } from "./received.ts";
import { type AttemptRecord, attemptId, type AttemptState, type TaskRef } from "./record.ts";
import { attemptDir, receiptPath, recommendationPath } from "./state.ts";
import { record, tempState } from "./test-fixtures.ts";

const TASK: TaskRef = { source: "linear", id: "DOT-109" };
const NONE = { recommendation: null, fault: null };

let state: string;

beforeEach(() => {
    state = tempState();
});

afterEach(async () => {
    await rm(state, { recursive: true, force: true });
});

interface Left {
    minute: number; // of its first state
    recommends?: StageId; // writes a valid file for that stage, its reason naming the attempt
    text?: string; // writes this instead
    saved?: boolean; // holds the receipt; true by default
    task?: TaskRef;
    state?: AttemptState;
}

// An attempt of `stage`, with what its session left on disk.
async function attempt(stage: StageId, n: number, left: Left): Promise<AttemptRecord> {
    const task = left.task ?? TASK;
    const id = attemptId(task, stage, n);
    const dir = attemptDir(state, id);
    await mkdir(dir, { recursive: true });
    const text =
        left.text ??
        (left.recommends === undefined
            ? undefined
            : JSON.stringify({
                  schema: "autonomous.recommendation.v1",
                  stage: left.recommends,
                  model: "haiku",
                  effort: "low",
                  reason: `Left by ${id}.`,
              }));
    if (text !== undefined) {
        await writeFile(recommendationPath(dir), text);
    }
    if (left.saved ?? true) {
        await writeFile(receiptPath(dir), "{}");
    }
    const at = new Date(Date.UTC(2026, 9, 17, 12, left.minute)).toISOString();
    return record({
        id,
        task: { ...task, title: "Stage session manager" },
        stage,
        attempt: n,
        state: left.state ?? "completed",
        history: [{ state: "pending", at }],
    });
}

const find = (records: AttemptRecord[], stage: StageId) =>
    findRecommendation(state, records, TASK, stage);

const from = (id: string, leftBy: StageId) => ({
    recommendation: { from: id, leftBy, model: "haiku", effort: "low", reason: `Left by ${id}.` },
    fault: null,
});

describe("findRecommendation", () => {
    it("Next stage: gives the one the previous stage left, and the attempt it is from", async () => {
        const records = [await attempt("implement", 1, { minute: 1, recommends: "verify" })];

        expect(await find(records, "verify")).toEqual(
            from("linear:DOT-109:implement:1", "implement"),
        );
    });

    it("Next round: gives the newest by first state, whatever the order of the records", async () => {
        const first = await attempt("external-review", 1, {
            minute: 1,
            recommends: "external-review",
        });
        const second = await attempt("external-review", 2, {
            minute: 2,
            recommends: "external-review",
        });
        const expected = from("linear:DOT-109:external-review:2", "external-review");

        expect(await find([first, second], "external-review")).toEqual(expected);
        expect(await find([second, first], "external-review")).toEqual(expected);
    });

    it("orders by the time of the first state, not by the attempt number or the stage", async () => {
        const records = [
            await attempt("implement", 3, { minute: 1, recommends: "verify" }),
            await attempt("verify", 1, { minute: 2, recommends: "verify" }),
        ];

        expect(await find(records, "verify")).toEqual(from("linear:DOT-109:verify:1", "verify"));
    });

    it("settles a tie by the attempt number", async () => {
        const one = await attempt("verify", 1, { minute: 1, recommends: "verify" });
        const two = await attempt("verify", 2, { minute: 1, recommends: "verify" });
        const expected = from("linear:DOT-109:verify:2", "verify");

        expect(await find([one, two], "verify")).toEqual(expected);
        expect(await find([two, one], "verify")).toEqual(expected);
    });

    it.each([
        ["no first state", []],
        ["a first state without a readable time", [{ state: "pending", at: "not a time" }]],
    ] as const)("a record with %s counts as the oldest", async (_, history) => {
        const dated = await attempt("verify", 1, { minute: 1, recommends: "verify" });
        const undated = await attempt("verify", 2, { minute: 2, recommends: "verify" });
        const records = [{ ...undated, history: [...history] }, dated];

        expect(await find(records, "verify")).toEqual(from("linear:DOT-109:verify:1", "verify"));
    });

    it("Made for another stage: is ignored, and an earlier one for the stage is found", async () => {
        const made = await attempt("proposal", 1, { minute: 1, recommends: "implement" });
        const other = await attempt("implement", 1, { minute: 2, recommends: "verify" });

        expect(await find([made], "proposal")).toEqual(NONE);
        expect(await find([made, other], "implement")).toEqual(
            from("linear:DOT-109:proposal:1", "proposal"),
        );
    });

    it("ignores another task's, one with the same id in another source included", async () => {
        const records = [
            await attempt("implement", 1, {
                minute: 1,
                recommends: "verify",
                task: { source: "linear", id: "DOT-110" },
            }),
            await attempt("implement", 1, {
                minute: 2,
                recommends: "verify",
                task: { source: "beads", id: "DOT-109" },
            }),
        ];

        expect(await find(records, "verify")).toEqual(NONE);
    });

    it.each(["discarded", "retained"] as const)(
        "Blocked attempt %s: its recommendation is used",
        async (attemptState) => {
            const records = [
                await attempt("implement", 1, {
                    minute: 1,
                    recommends: "implement",
                    state: attemptState,
                }),
            ];

            expect(await find(records, "implement")).toEqual(
                from("linear:DOT-109:implement:1", "implement"),
            );
        },
    );

    it.each([
        ["valid", { recommends: "verify" }],
        ["damaged", { text: "{ not json" }],
    ] as const)(
        "Attempt cut short, no receipt and a %s file: an earlier saved one is used",
        async (_, left) => {
            const records = [
                await attempt("implement", 1, { minute: 1, recommends: "verify" }),
                await attempt("verify", 1, { minute: 2, saved: false, ...left }),
            ];

            expect(await find(records, "verify")).toEqual(
                from("linear:DOT-109:implement:1", "implement"),
            );
        },
    );

    it("passes over an attempt that left no file", async () => {
        const records = [
            await attempt("implement", 1, { minute: 1, recommends: "verify" }),
            await attempt("verify", 1, { minute: 2 }),
        ];

        expect(await find(records, "verify")).toEqual(
            from("linear:DOT-109:implement:1", "implement"),
        );
    });

    it("none at all: no recommendation and no fault", async () => {
        expect(await find([], "verify")).toEqual(NONE);
        expect(await find([await attempt("implement", 1, { minute: 1 })], "verify")).toEqual(NONE);
    });
});

describe("findRecommendation: one that cannot be read", () => {
    const earlier = () => attempt("implement", 1, { minute: 1, recommends: "verify" });
    const PREFIX = "the recommendation of linear:DOT-109:verify:1 is not used: ";

    it("Damaged file: ends the lookup with its fault, although an earlier one matches", async () => {
        const records = [await earlier(), await attempt("verify", 1, { minute: 2, text: "{ no" })];

        const { recommendation, fault } = await find(records, "verify");

        expect(recommendation).toBeNull();
        expect(fault).toContain(`${PREFIX}recommendation.json is invalid: $ is not valid JSON`);
    });

    it("Unreadable file: ends the lookup, naming the attempt and the file without its path", async () => {
        const newest = await attempt("verify", 1, { minute: 2 });
        await mkdir(recommendationPath(attemptDir(state, newest.id)));

        expect(await find([await earlier(), newest], "verify")).toEqual({
            recommendation: null,
            fault: `${PREFIX}recommendation.json cannot be read (EISDIR)`,
        });
    });

    it("a pipe nobody writes to: ends the lookup at once, without a read left waiting", async () => {
        const newest = await attempt("verify", 1, { minute: 2 });
        const file = recommendationPath(attemptDir(state, newest.id));
        execFileSync("mkfifo", [file]); // reading it waits for a writer that never comes
        const waiting = new Promise<"still waiting">((done) => {
            setTimeout(done, 1_000, "still waiting");
        });

        try {
            const found = await Promise.race([find([await earlier(), newest], "verify"), waiting]);

            expect(found).toEqual({
                recommendation: null,
                fault: expect.stringContaining(`${PREFIX}recommendation.json `) as string,
            });
        } finally {
            // Frees a read that still waits. Unlike O_WRONLY, it does not fail when none does.
            closeSync(openSync(file, constants.O_RDWR | constants.O_NONBLOCK));
        }
    });

    it("Unreadable receipt: ends the lookup, as nobody can tell whether it was saved", async () => {
        const newest = await attempt("verify", 1, {
            minute: 2,
            recommends: "verify",
            saved: false,
        });
        const receipt = receiptPath(attemptDir(state, newest.id));
        await symlink(receipt, receipt); // a loop, which stat refuses

        expect(await find([await earlier(), newest], "verify")).toEqual({
            recommendation: null,
            fault: `${PREFIX}persisted.json cannot be read (ELOOP)`,
        });
    });

    it.each([
        ["a recommendation for another stage", { recommends: "code-review" }],
        ["no recommendation", {}],
    ] as const)("Unreadable receipt beside %s: an earlier one is used", async (_, left) => {
        const newest = await attempt("verify", 1, { minute: 2, saved: false, ...left });
        const receipt = receiptPath(attemptDir(state, newest.id));
        await symlink(receipt, receipt); // a loop, which stat refuses

        expect(await find([await earlier(), newest], "verify")).toEqual(
            from("linear:DOT-109:implement:1", "implement"),
        );
    });

    it("Unreadable receipt, one that stat accepts: ends the lookup too", async () => {
        const newest = await attempt("verify", 1, {
            minute: 2,
            recommends: "verify",
            saved: false,
        });
        await mkdir(receiptPath(attemptDir(state, newest.id)));

        expect(await find([await earlier(), newest], "verify")).toEqual({
            recommendation: null,
            fault: `${PREFIX}persisted.json cannot be read (EISDIR)`,
        });
    });

    it("the fault is one line of 300 characters at most, without control characters", async () => {
        const text = JSON.stringify({ model: `\u009b2J\n${"x".repeat(1_000)}` });
        const records = [await attempt("verify", 1, { minute: 1, text })];

        const { fault } = await find(records, "verify");

        expect(fault?.startsWith(PREFIX)).toBe(true);
        expect(fault).toHaveLength(300);
        expect(fault).not.toMatch(/\p{Cc}/u);
    });

    // Too deep to be quoted by recursion. The numeric key is on purpose: Node 26 writes plain nested
    // arrays without recursion, while Bun, which runs the plugin, and earlier Nodes do not.
    it.each([
        ["shallow", 10],
        ["deep", 50_000],
    ])("a %s nested value: ends the lookup, naming the attempt and the file", async (_, depth) => {
        const nested = `${'{"0":'.repeat(depth)}1${"}".repeat(depth)}`;
        const newest = await attempt("verify", 1, { minute: 2, text: `{"model":${nested}}` });

        const { recommendation, fault } = await find([await earlier(), newest], "verify");

        expect(recommendation).toBeNull();
        expect(fault).toContain(`${PREFIX}recommendation.json is invalid: `);
    });

    it("a damaged one of a stage that cannot recommend for this one does not end the lookup", async () => {
        const records = [
            await earlier(),
            await attempt("code-review", 1, { minute: 2, text: "{ not json" }),
        ];

        expect(await find(records, "verify")).toEqual(
            from("linear:DOT-109:implement:1", "implement"),
        );
    });
});
