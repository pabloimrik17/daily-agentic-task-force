import { describe, expect, it } from "vitest";

import type { AttemptId } from "../attempts/record.ts";
import { candidate, workTask } from "../select/test-fixtures.ts";
import {
    HOST_ANSWER_SCHEMA,
    HOST_REQUEST_SCHEMA,
    parseHostAnswer,
    parseHostRequest,
    type HostAnswer,
    type HostRequest,
} from "./request.ts";
import {
    ANSWER,
    answers,
    asks,
    AT,
    COMPARE,
    DISCARD,
    excluded,
    followed,
    LAUNCH,
    LEAVE,
    LEFT,
    PUSH,
    STATUS,
    status,
    TASK,
    waiting,
} from "./request-fixtures.ts";

const invalid = (error: string) => ({
    kind: "invalid",
    error: expect.stringContaining(error) as string,
});

describe("a schema the other side does not read", () => {
    it("Host updated before the loop restarts: an answer of another version is not malformed", () => {
        const text = JSON.stringify({
            schema: "autonomous.host-answer.v3",
            op: "report",
            extra: 1,
        });
        expect(parseHostAnswer(text, STATUS)).toStrictEqual({
            kind: "other-schema",
            schema: "autonomous.host-answer.v3",
        });
    });

    it("a request of another version is not malformed, whatever else it holds", () => {
        const schema = "autonomous.host-request.v1";
        expect(parseHostRequest(JSON.stringify({ schema, op: "report", extra: 1 }))).toStrictEqual({
            kind: "other-schema",
            schema,
            op: "report",
        });
        expect(parseHostRequest(JSON.stringify({ schema }))).toStrictEqual({
            kind: "other-schema",
            schema,
            op: null,
        });
    });

    it.each(["status", "report", null])(
        "the loop tells a request the host did not read from a failure (op %s)",
        (op) => {
            const unread: HostAnswer = {
                schema: HOST_ANSWER_SCHEMA,
                op,
                ok: false,
                reason: `does not read ${HOST_REQUEST_SCHEMA}`,
                unread: HOST_REQUEST_SCHEMA,
            };
            expect(parseHostAnswer(JSON.stringify(unread), STATUS)).toStrictEqual({
                kind: "other-schema",
                schema: HOST_REQUEST_SCHEMA,
            });
        },
    );
});

describe("a malformed request", () => {
    it.each<[string, unknown, string]>([
        ["no object", [], "$ must be an object"],
        ["no schema", { op: "status" }, "$.schema must be a string"],
        ["an unknown operation", { ...asks, op: "report" }, "$.op must be one of"],
        ["an unknown key", { ...STATUS, extra: 1 }, "$.extra is not a recognised field"],
        ["a push with a field", { ...PUSH, launch: "launch-1" }, "$.launch is not"],
        ["another operation's key", { ...DISCARD, stage: "qa" }, "$.stage is not a recognised"],
        ["a wrong type", { ...STATUS, askAgainMinutes: "100" }, "$.askAgainMinutes must be"],
        ["an empty identifier", { ...LAUNCH, launch: " " }, "$.launch is empty"],
        ["a stage that is no label", { ...LAUNCH, stage: "test" }, '$.stage "test" is not'],
        ["a task with more than its name", { ...LAUNCH, task: { ...TASK, title: "x" } }, "$.task."],
        ["a transition with both actions", { ...LEAVE, answer: {} }, "$.answer is not"],
        [
            "a candidate with an unknown key",
            { ...COMPARE, candidates: [{ ...candidate(), extra: 1 }] },
            "$.candidates[0].extra is not",
        ],
        [
            "a candidate's task with a missing field",
            {
                ...COMPARE,
                candidates: [candidate({ task: { ...workTask(), bug: undefined as never } })],
            },
            "$.candidates[0].task.bug must be",
        ],
    ])("%s", (_, request, error) => {
        expect(parseHostRequest(JSON.stringify(request))).toEqual(invalid(error));
    });

    it("text that is not JSON", () => {
        expect(parseHostRequest("{")).toEqual(invalid("not valid JSON"));
    });
});

describe("a malformed answer", () => {
    const launched = { ...answers, op: "launch", outcome: "busy" };

    it.each<[string, unknown, string]>([
        ["an operation that is not the request's", launched, "$.op is launch, but the request was"],
        ["a failure of another operation", { ...launched, ok: false, reason: "x" }, "$.op is"],
        [
            "an answer that is no failure with no operation",
            { ...status(), op: null },
            "$.op must be",
        ],
        ["no ok", { schema: HOST_ANSWER_SCHEMA, op: "status" }, "$.ok must be a boolean"],
        ["an unknown key", { ...status(), extra: 1 }, "$.extra is not a recognised field"],
        [
            "a failure with more than its reason",
            { ...status(), ok: false, reason: "x" },
            "$.version",
        ],
        ["an empty version", status({ version: "" }), "$.version is empty"],
        ["no word of Beads", { ...status(), beads: undefined }, "$.beads must be an object"],
        [
            "an unknown key inside beads",
            status({ beads: { state: "in step", unpushed: false, at: AT } as never }),
            "$.beads.at is not a recognised field",
        ],
        [
            "an unknown state of Beads",
            status({ beads: { state: "behind", unpushed: false } as never }),
            "$.beads.state must be one of",
        ],
        [
            "a Beads failure with no reason",
            status({ beads: { state: "failed", unpushed: false } as never }),
            "$.beads.reason must be",
        ],
        [
            "a reason for Beads in step",
            status({ beads: { state: "in step", reason: "x", unpushed: false } as never }),
            "$.beads.reason is not a recognised field",
        ],
        ["a launch left out", status({ launches: [] }), "does not answer the launches"],
        [
            "a launch answered twice",
            status({
                launches: [
                    { launch: "launch-1", kind: "none" },
                    { launch: "launch-1", kind: "unknown" },
                ],
            }),
            "does not answer the launches",
        ],
        [
            "an attempt id that is none",
            status({ launches: [followed({ id: "DOT-9" as AttemptId })] }),
            "$.launches[0].attempt.id is not an attempt id",
        ],
        [
            "an unknown action",
            status({ launches: [followed({ action: "vanished" as never })] }),
            "$.launches[0].attempt.action must be one of",
        ],
        [
            "no attempt with a key of one",
            status({ launches: [{ launch: "launch-1", kind: "none", error: null } as never] }),
            "$.launches[0].error is not",
        ],
        [
            "an exclusion with another one's field",
            status({
                tasks: [excluded({ reason: "repository", detail: "x", until: AT } as never)],
            }),
            "$.tasks[0].check.exclusion.until is not",
        ],
        [
            "a task checked for no stage",
            status({ tasks: [waiting({ kind: "clear" }, { stage: null })] }),
            "$.tasks[0].stage is null, but the check is clear",
        ],
        [
            "a wait with no valid end",
            status({ tasks: [excluded({ reason: "asked-later", until: "soon" })] }),
            "$.tasks[0].check.exclusion.until is not a time",
        ],
    ])("%s", (_, answer, error) => {
        expect(parseHostAnswer(JSON.stringify(answer), STATUS)).toEqual(invalid(error));
    });

    it("a launch that waits for a repository, which is a failure of the host", () => {
        const answer = { ...launched, outcome: "waits", waited: "repository", reason: "none" };
        expect(parseHostAnswer(JSON.stringify(answer), LAUNCH)).toEqual(
            invalid("$.waited must be one of"),
        );
    });

    it.each<[string, HostRequest, object]>([
        ["launch", LAUNCH, { op: "launch", outcome: "busy" }],
        ["discard", DISCARD, { op: "discard", outcome: "busy" }],
        ["transition", LEAVE, LEFT],
    ])("a %s that does not say whether there is something to push", (_, request, answer) => {
        const read = (beads: unknown): unknown =>
            parseHostAnswer(JSON.stringify({ ...answers, ...answer, beads }), request);

        expect(read(undefined)).toEqual(invalid("$.beads must be an object"));
        expect(read({ unpushed: true, state: "in step" })).toEqual(
            invalid("$.beads.state is not a recognised field"),
        );
    });

    it.each([
        ["pushed with a reason", { outcome: "pushed", reason: "x" }, "$.reason is not"],
        ["failed with none", { outcome: "failed" }, "$.reason must be"],
        ["an unknown outcome", { outcome: "no remote" }, "$.outcome must be one of"],
    ])("a push: %s", (_, report, error) => {
        const answer = { ...answers, op: "push", ...report };
        expect(parseHostAnswer(JSON.stringify(answer), PUSH)).toEqual(invalid(error));
    });

    it("a transition of the other action", () => {
        expect(parseHostAnswer(JSON.stringify(LEFT), ANSWER)).toEqual(
            invalid("$.action is leave, but the request was answer"),
        );
    });
});
