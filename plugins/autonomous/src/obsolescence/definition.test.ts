import { describe, expect, it } from "vitest";

import { emptyContext } from "../context/shared.ts";
import type { TaskContext } from "../context/types.ts";
import type { AuthoredComment } from "../label-triage/trackers/cli-json.ts";
import { headerOf } from "../persist/persist.ts";
import type { StageEnv } from "../stages/stage.ts";
import { stageEnv } from "../stages/test-fixtures.ts";
import { TRANSITION_STAGES } from "../transition/table.ts";
import {
    LAST_DEFINITION_KEY,
    obsolescenceContext,
    readObsolescence,
    RETURN_REASON_KEY,
    summaryOf,
    type LastDefinition,
    type ReturnReason,
} from "./definition.ts";

const NOW = new Date("2026-12-04T12:00:00Z");

const GRILL = (n: number) => `linear:DOT-121:grill-me:${n}` as const;
const PROPOSAL = (n: number) => `linear:DOT-121:proposal:${n}` as const;

const summary = (
    attempt: ReturnType<typeof GRILL> | ReturnType<typeof PROPOSAL>,
    createdAt: string,
) =>
    ({
        author: "demo-user",
        createdAt,
        body: `${headerOf(attempt)}\n\nThe summary.`,
    }) satisfies AuthoredComment;

const remark = (createdAt: string): AuthoredComment => ({
    author: null,
    createdAt,
    body: "A remark.",
});

function task(createdAt: string, ...comments: AuthoredComment[]): TaskContext {
    return { ...emptyContext(), createdAt, comments };
}

function env(days = 30): StageEnv {
    return stageEnv({ obsolescence: { config: { fullJudgementAfterDays: days }, now: NOW } });
}

function definitionOf(
    context: TaskContext,
    stage: "grill-me" | "proposal" = "proposal",
    days = 30,
): LastDefinition {
    const found = obsolescenceContext(env(days), context, stage);
    if (!found.ok) {
        throw new Error(found.error);
    }
    return JSON.parse(found.value[LAST_DEFINITION_KEY] ?? "") as LastDefinition;
}

const DAYS_AGO = (days: number) =>
    new Date(NOW.getTime() - (days * 24 + 3) * 3_600_000).toISOString();

// The stages persist mode accepts.
const SUMMARY_STAGES = TRANSITION_STAGES.filter((stage) => stage !== "ready-to-merge");

describe("A stage summary comment", () => {
    it.each(SUMMARY_STAGES)("of %s is recognised for its own stage only", (stage) => {
        const attempt = `linear:DOT-121:${stage}:1` as const;
        const comment = {
            ...remark("2026-11-15T10:00:00Z"),
            body: `${headerOf(attempt)}\n\nDone.`,
        };

        expect(SUMMARY_STAGES.map((other) => summaryOf(comment, other))).toEqual(
            SUMMARY_STAGES.map((other) => (other === stage ? attempt : null)),
        );
    });

    it.each(SUMMARY_STAGES)("that only quotes a header of %s is not one", (stage) => {
        const header = headerOf(`linear:DOT-121:${stage}:1`);

        for (const body of [`> ${header}`, `It said:\n\n${header}`]) {
            expect(summaryOf({ ...remark("2026-11-15T10:00:00Z"), body }, stage)).toBeNull();
        }
    });
});

describe("The last definition", () => {
    it("Grilled task: is the last grill's comment, from the grill", () => {
        const found = definitionOf(
            task("2026-08-24T09:00:00Z", summary(GRILL(1), "2026-11-15T10:00:00Z")),
        );

        expect(found).toMatchObject({ at: "2026-11-15T10:00:00.000Z", from: "grill" });
    });

    it("Never grilled: is the task's creation, from its creation", () => {
        const found = definitionOf(task("2026-10-01T09:00:00Z", remark("2026-11-01T00:00:00Z")));

        expect(found).toMatchObject({ at: "2026-10-01T09:00:00.000Z", from: "creation" });
    });

    it("Two grills: is the newest, whatever the order of the comments", () => {
        const found = definitionOf(
            task(
                "2026-08-24T09:00:00Z",
                summary(GRILL(2), "2026-11-15T10:00:00Z"),
                summary(GRILL(1), "2026-10-02T10:00:00Z"),
            ),
        );

        expect(found).toMatchObject({ at: "2026-11-15T10:00:00.000Z", from: "grill" });
    });

    it("counts the age in whole days from the last definition to the launch", () => {
        expect(definitionOf(task("2026-11-20T12:00:00Z")).ageDays).toBe(14);
        expect(definitionOf(task("2026-11-20T12:00:01Z")).ageDays).toBe(13);
    });

    it("Comments cannot be read: the prerequisites are unreadable and name the command", async () => {
        const failing = stageEnv({
            readers: {
                ...stageEnv().readers,
                context: {
                    source: "linear",
                    read: async () =>
                        Promise.resolve({ ok: false, error: "linear failed: comments" }),
                },
            },
            obsolescence: { config: { fullJudgementAfterDays: 30 }, now: NOW },
        });

        expect(await readObsolescence(failing)).toEqual({
            ok: false,
            error: "cannot read the context of linear TEST-1: linear failed: comments",
            unreadable: true,
        });
    });

    it("Returned task: reads the return's reason for the grill, not the proposal's", async () => {
        const returned = summary(PROPOSAL(1), "2026-11-28T10:00:00Z");
        const read = task(
            "2026-08-24T00:00:00Z",
            summary(GRILL(1), "2026-11-15T10:00:00Z"),
            returned,
        );
        const reading = stageEnv({
            readers: {
                ...stageEnv().readers,
                context: {
                    source: "linear",
                    read: async () => Promise.resolve({ ok: true, value: read }),
                },
            },
            obsolescence: { config: { fullJudgementAfterDays: 30 }, now: NOW },
        });

        const found = await readObsolescence(reading);

        expect(found.ok ? Object.keys(found.value).sort() : found).toEqual([
            LAST_DEFINITION_KEY,
            RETURN_REASON_KEY,
        ]);
    });

    it("is unreadable when a stage summary or the task cannot be dated", () => {
        expect(
            obsolescenceContext(
                env(),
                task("2026-10-01T00:00:00Z", summary(GRILL(1), "?")),
                "proposal",
            ),
        ).toMatchObject({ ok: false, unreadable: true });
        expect(obsolescenceContext(env(), task(""), "proposal")).toMatchObject({
            ok: false,
            unreadable: true,
        });
    });
});

describe("The full judgement", () => {
    it("Clock behind the tracker: counts no time passed", () => {
        expect(definitionOf(task("2026-12-07T12:00:00Z"))).toMatchObject({
            ageDays: 0,
            fullJudgement: false,
        });
    });

    it("Old definition: applies at 45 days with a threshold of 30", () => {
        expect(definitionOf(task(DAYS_AGO(45)))).toMatchObject({
            ageDays: 45,
            fullJudgement: true,
            fullJudgementAfterDays: 30,
        });
    });

    it("Recent definition: does not apply at 10 days with a threshold of 30", () => {
        expect(definitionOf(task(DAYS_AGO(10)))).toMatchObject({
            ageDays: 10,
            fullJudgement: false,
        });
    });

    it("Exactly at the threshold: does not apply at 30 days with a threshold of 30", () => {
        expect(definitionOf(task(DAYS_AGO(30)))).toMatchObject({
            ageDays: 30,
            fullJudgement: false,
        });
    });

    it("Configured: does not apply at 45 days with a threshold of 60", () => {
        expect(definitionOf(task(DAYS_AGO(45)), "proposal", 60)).toMatchObject({
            fullJudgement: false,
            fullJudgementAfterDays: 60,
        });
    });

    it("fails for a stage environment given no obsolescence settings", () => {
        const found = obsolescenceContext(
            { ...env(), obsolescence: undefined },
            task("2026-10-01T00:00:00Z"),
            "proposal",
        );

        expect(found).toMatchObject({ ok: false });
    });
});

describe("The grill opens with a return's reason", () => {
    const grilled = summary(GRILL(1), "2026-11-15T10:00:00Z");

    function reasonOf(context: TaskContext): ReturnReason | null {
        const found = obsolescenceContext(env(), context, "grill-me");
        if (!found.ok) {
            throw new Error(found.error);
        }
        const json = found.value[RETURN_REASON_KEY];
        return json === undefined ? null : (JSON.parse(json) as ReturnReason);
    }

    it("Returned task: holds the proposal's stage summary newer than the last definition", () => {
        const returned = summary(PROPOSAL(1), "2026-11-28T10:00:00Z");

        expect(reasonOf(task("2026-08-24T00:00:00Z", grilled, returned))).toEqual({
            attempt: PROPOSAL(1),
            at: "2026-11-28T10:00:00.000Z",
            author: "demo-user",
            body: returned.body,
        });
    });

    it("is unreadable when a proposal stage summary cannot be dated", () => {
        expect(
            obsolescenceContext(
                env(),
                task("2026-08-24T00:00:00Z", grilled, summary(PROPOSAL(1), "?")),
                "grill-me",
            ),
        ).toMatchObject({ ok: false, unreadable: true });
    });

    it("Returned as obsolete: holds the body whole, so the grill can read the evidence", () => {
        const returned = {
            ...summary(PROPOSAL(1), "2026-11-28T10:00:00Z"),
            body: `${headerOf(PROPOSAL(1))}\n\nObsolete: done in https://example.com/pull/7`,
        };

        expect(reasonOf(task("2026-08-24T00:00:00Z", grilled, returned))?.body).toContain(
            "Obsolete: done in https://example.com/pull/7",
        );
    });

    it("Task never in proposal: has no return's reason", () => {
        expect(
            reasonOf(task("2026-08-24T00:00:00Z", grilled, remark("2026-11-20T00:00:00Z"))),
        ).toBeNull();
    });

    it("ignores a proposal stage summary older than the last grill, which that grill weighed", () => {
        const older = summary(PROPOSAL(1), "2026-11-01T10:00:00Z");

        expect(reasonOf(task("2026-08-24T00:00:00Z", older, grilled))).toBeNull();
    });

    it("holds the newest of two proposal stage summaries", () => {
        const first = summary(PROPOSAL(1), "2026-11-20T10:00:00Z");
        const second = summary(PROPOSAL(2), "2026-11-28T10:00:00Z");

        expect(reasonOf(task("2026-08-24T00:00:00Z", grilled, second, first))?.attempt).toBe(
            PROPOSAL(2),
        );
    });

    it("is not asked for by proposal", () => {
        const returned = summary(PROPOSAL(1), "2026-11-28T10:00:00Z");
        const found = obsolescenceContext(
            env(),
            task("2026-08-24T00:00:00Z", grilled, returned),
            "proposal",
        );

        expect(found.ok ? Object.keys(found.value) : []).toEqual([LAST_DEFINITION_KEY]);
    });
});
