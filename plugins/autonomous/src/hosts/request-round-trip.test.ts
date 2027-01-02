import { describe, expect, expectTypeOf, it, vi } from "vitest";

import type { Exec } from "../exec.ts";
import type { ExclusionVerdict } from "../select/excluded.ts";
import listing from "../select/readers/fixtures/linear-query.json";
import detail from "../select/readers/fixtures/linear-view.json";
import { linearWorkReader } from "../select/readers/linear.ts";
import { candidate } from "../select/test-fixtures.ts";
import {
    HOST_ANSWER_SCHEMA,
    parseHostAnswer,
    parseHostRequest,
    type AnswerTo,
    type CompareAnswer,
    type DiscardAnswer,
    type HostRequest,
    type LaunchAnswer,
    type PushAnswer,
    type StatusAnswer,
} from "./request.ts";
import type { HostExclusion } from "./request-host-task.ts";
import {
    ANSWER,
    answers,
    AT,
    ATTEMPT,
    ATTEMPT_VIEW,
    COMPARE,
    DISCARD,
    excluded,
    followed,
    LAUNCH,
    LEAVE,
    LEFT,
    NOTHING_UNPUSHED,
    PUSH,
    STATUS,
    status,
    TASK,
    waiting,
} from "./request-fixtures.ts";

function expectRequest(request: HostRequest): void {
    expect(parseHostRequest(JSON.stringify(request))).toStrictEqual({ kind: "request", request });
}

function expectAnswer<R extends HostRequest>(request: R, answer: AnswerTo<R>): void {
    expect(parseHostAnswer(JSON.stringify(answer), request)).toStrictEqual({
        kind: "answer",
        answer,
    });
}

describe("round trip of each operation", () => {
    it.each<[string, HostRequest]>([
        ["status", STATUS],
        ["status with no open launch", { ...STATUS, launches: [] }],
        ["launch", LAUNCH],
        ["discard", DISCARD],
        ["transition", LEAVE],
        ["transition from any stage", { ...LEAVE, from: null }],
        ["transition's answer", ANSWER],
        ["compare", COMPARE],
        ["push", PUSH],
    ])("request: %s", (_, request) => {
        expectRequest(request);
    });

    it.each<[string, Partial<StatusAnswer>]>([
        ["a launch the host has no attempt for", {}],
        ["a launch it cannot tell yet", { launches: [{ launch: "launch-1", kind: "unknown" }] }],
        ["no task checked under a held run lock", { tasks: null }],
        [
            "what it cannot read of itself",
            {
                scope: { ok: false, reason: "chezmoi data: not found" },
                quota: { outcome: "not-evaluable", reason: "the data is stale" },
                repositories: { ok: false, reason: "workspace root cannot be read" },
            },
        ],
        ["Beads in step with writes to push", { beads: { state: "in step", unpushed: true } }],
        ["Beads not enabled", { beads: { state: "not enabled", unpushed: false } }],
        ["Beads with no remote", { beads: { state: "no remote", unpushed: true } }],
        ["Beads not checked", { beads: { state: "not checked", unpushed: true } }],
        [
            "a Beads pull that failed",
            { beads: { state: "failed", reason: "the pull failed: no route", unpushed: false } },
        ],
        ["a running attempt that needs a person", { launches: [followed({})] }],
        [
            "a finalised attempt with its next stage and its QA announcement",
            {
                launches: [
                    followed({
                        state: "completed",
                        marker: { ok: true },
                        action: "finalised",
                        stageNow: "verify",
                        qa: "QA skipped",
                    }),
                ],
            },
        ],
        [
            "a retained attempt that was not observed",
            {
                launches: [
                    followed({
                        before: "retained",
                        state: "retained",
                        session: null,
                        marker: null,
                        action: "none",
                        detail: "session exited",
                    }),
                ],
            },
        ],
        [
            "a cleanup still owed though the action is none, with its error",
            {
                launches: [
                    {
                        launch: "launch-1",
                        kind: "attempt",
                        attempt: {
                            ...ATTEMPT_VIEW,
                            before: "completed",
                            state: "completed",
                            action: "none",
                            detail: "rex failed",
                        },
                        cleanupPending: true,
                        error: `${ATTEMPT}: rex failed`,
                        session: true,
                    },
                ],
            },
        ],
    ])("status answer: %s", (_, changes) => {
        expectAnswer(STATUS, status(changes));
    });

    it("status answer: an attempt whose record names no session manager", () => {
        const { manager: _, ...attempt } = ATTEMPT_VIEW;
        const launch = { launch: "launch-1", kind: "attempt", attempt } as const;
        expectAnswer(
            STATUS,
            status({
                launches: [{ ...launch, cleanupPending: false, error: null, session: false }],
            }),
        );
    });

    it("status answer: a held run lock is an answer, not a failure", () => {
        const asRecorded = followed({ session: null, marker: null, action: "none" });
        expectAnswer(
            { ...STATUS, launches: ["launch-1", "launch-2"] },
            status({
                launches: [asRecorded, { launch: "launch-2", kind: "unknown" }],
                tasks: null,
            }),
        );
    });

    it("status answer: every wait select and the merge wait report", () => {
        expectAnswer(
            STATUS,
            status({
                tasks: [
                    waiting({ kind: "clear" }, { stage: "verify" }),
                    waiting({ kind: "unreadable", error: "gh failed" }, { scope: null }),
                    waiting(
                        { kind: "unreadable", error: "no login" },
                        { scope: null, stage: null },
                    ),
                    excluded({ reason: "repository", detail: "no repository matches" }),
                    excluded({ reason: "repository-prerequisites", detail: "no openspec" }),
                    excluded({ reason: "waiting-for-replies", detail: "1 decision thread" }),
                    excluded({ reason: "waiting-for-review", detail: "a new review from ana" }),
                    excluded({
                        reason: "waiting-for-review-bots",
                        wait: {
                            pullRequest: { number: 7, url: "https://example.com/7" },
                            draft: "marked-ready",
                            bots: [
                                { bot: "a", state: { kind: "reported" } },
                                { bot: "b", state: { kind: "reviewing", minutesLeft: 3 } },
                                { bot: "c", state: { kind: "waiting", minutesLeft: 5 } },
                                { bot: "d", state: { kind: "not-reviewing", reason: "off" } },
                            ],
                            running: ["build"],
                            reasons: ["b is reviewing"],
                        },
                    }),
                    excluded({
                        reason: "waiting-for-review-bots",
                        wait: {
                            pullRequest: null,
                            draft: null,
                            bots: [],
                            running: [],
                            reasons: [],
                        },
                    }),
                    excluded({ reason: "merged", detail: "pull request #7 is merged" }),
                    excluded({ reason: "merged", detail: "cannot finish", retry: true }),
                    excluded({ reason: "asked-later", until: AT }),
                ],
            }),
        );
    });

    it("request: compare, with the tasks a tracker reader gives", async () => {
        const exec = vi
            .fn<Exec>()
            .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(listing) })
            .mockResolvedValueOnce({ ok: true, stdout: JSON.stringify(detail) });
        const reader = linearWorkReader(exec, { enabled: true });
        const listed = await reader.list();
        if (!listed.ok) throw new Error(listed.error);
        const detailed = await reader.details([listed.value[2]!]);
        if (!detailed.ok) throw new Error(detailed.error);
        const tasks = [...listed.value, ...detailed.value];
        expectRequest({ ...COMPARE, candidates: tasks.map((task) => candidate({ task })) });
    });

    it("a host's exclusion is a verdict of select as it is", () => {
        expectTypeOf<HostExclusion>().toExtend<ExclusionVerdict>();
    });

    it.each<[string, LaunchAnswer]>([
        [
            "launched",
            {
                ...answers,
                ...NOTHING_UNPUSHED,
                op: "launch",
                outcome: "launched",
                attempt: { id: ATTEMPT, state: "started", session: "session-1" },
                warnings: ["warning: by-autonomous: 503"],
            },
        ],
        [
            "waits",
            {
                ...answers,
                ...NOTHING_UNPUSHED,
                op: "launch",
                outcome: "waits",
                waited: "prerequisites",
                reason: "no approved proposal",
            },
        ],
        [
            "waits because the task's stage moved",
            {
                ...answers,
                ...NOTHING_UNPUSHED,
                op: "launch",
                outcome: "waits",
                waited: "stage-moved",
                reason: "linear:DOT-9 is in verify, not implement",
            },
        ],
        [
            "waits because Beads could not be pulled",
            {
                ...answers,
                ...NOTHING_UNPUSHED,
                op: "launch",
                outcome: "waits",
                waited: "beads-pull",
                reason: "the pull failed: no route",
            },
        ],
        ["busy", { ...answers, ...NOTHING_UNPUSHED, op: "launch", outcome: "busy" }],
        [
            "busy, with Beads writes to push",
            { ...answers, beads: { unpushed: true }, op: "launch", outcome: "busy" },
        ],
    ])("launch answer: %s", (_, answer) => {
        expectAnswer(LAUNCH, answer);
    });

    it.each([
        ["reported", undefined],
        ["reported with defaults", { defaulted: ["runner"] }],
        ["reported with a configuration that failed", { path: "config.json", error: "bad" }],
    ])("discard answer: %s", (_, config) => {
        const answer: DiscardAnswer = {
            ...answers,
            ...NOTHING_UNPUSHED,
            op: "discard",
            outcome: "reported",
            session: true,
            report: {
                schema: "autonomous.discard.v1",
                startedAt: AT,
                outcome: "advance",
                attempt: ATTEMPT,
                task: TASK,
                found: [ATTEMPT],
                removed: { session: true, taken: true, workspace: false },
                reasons: ["session removed"],
                notes: ["discard entry not published"],
                ...(config !== undefined && { config }),
            },
        };
        expectAnswer(DISCARD, answer);
    });

    it("discard answer: busy", () => {
        expectAnswer(DISCARD, { ...answers, ...NOTHING_UNPUSHED, op: "discard", outcome: "busy" });
    });

    it("transition answer: the report with its question", () => {
        expectAnswer(LEAVE, LEFT);
    });

    it("transition answer: a report with no task and a configuration that failed", () => {
        const { handoff: _, ...report } = LEFT.report;
        const config = { path: "config.json", error: "bad" };
        expectAnswer(LEAVE, {
            ...LEFT,
            report: { ...report, outcome: "not-evaluable", task: null, config },
        });
    });

    it("transition answer: the report of the answer to its question", () => {
        expectAnswer(ANSWER, {
            ...answers,
            ...NOTHING_UNPUSHED,
            op: "transition",
            action: "answer",
            report: {
                schema: "autonomous.answers.v1",
                startedAt: AT,
                outcome: "advance",
                answers: [
                    {
                        id: "transition:linear:DOT-9",
                        labels: ["external-review"],
                        status: "applied",
                        detail: "moved to external-review",
                    },
                ],
            },
        });
    });

    it("compare answer: the raw answer, a choice that is no candidate included", () => {
        const answer: CompareAnswer = {
            ...answers,
            op: "compare",
            answer: { source: "beads", id: "X-12", explanation: "" },
        };
        expectAnswer(COMPARE, answer);
    });

    it.each<PushAnswer>([
        { ...answers, op: "push", outcome: "pushed" },
        { ...answers, op: "push", outcome: "nothing to push" },
        { ...answers, op: "push", outcome: "failed", reason: "no route to the remote" },
    ])("push answer: $outcome", (answer) => {
        expectAnswer(PUSH, answer);
    });

    it.each<[string, HostRequest]>([
        ["status", STATUS],
        ["launch", LAUNCH],
        ["discard", DISCARD],
        ["transition", LEAVE],
        ["compare", COMPARE],
        ["push", PUSH],
    ])("failed answer: %s", (_, request) => {
        const failed = { schema: HOST_ANSWER_SCHEMA, ok: false, reason: "no config" } as const;
        expectAnswer(request, { ...failed, op: request.op });
        expectAnswer(request, { ...failed, op: null });
    });
});
