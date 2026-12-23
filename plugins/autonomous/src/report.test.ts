import { describe, expect, it } from "vitest";

import { quotaGateStep } from "./quota-gate/step.ts";
import {
    ACCOUNT,
    ANA,
    context,
    fakeExec,
    limits,
    provider,
    session,
    weekly,
} from "./quota-gate/test-fixtures.ts";
import { buildReport, renderJson, renderText, runUpdate } from "./report.ts";
import type { RunResult } from "./runner.ts";
import { UPDATE_SCHEMA, type UpdateCheck, type UpdateOutcome } from "./update/types.ts";

const STARTED = new Date("2026-10-17T09:00:00Z");
const ARGS = { apply: false, noHandoff: false };
const RUN: RunResult = {
    results: [{ step: "quota-gate", tier: "code", outcome: "advance", reasons: [], data: null }],
    outcome: "advance",
    questions: [],
};

describe("run report configuration defaults", () => {
    it("prints a defaults line in the text header and carries the keys in the JSON", () => {
        const report = buildReport(STARTED, RUN, ARGS, ["sessions.tool", "naming.model"]);
        const header = renderText(report, []).split("\n\n", 1)[0]!.split("\n");

        expect(header).toEqual([
            "autonomous run — started 2026-10-17T09:00:00.000Z",
            "outcome: advance",
            "defaults: sessions.tool, naming.model",
        ]);
        expect(JSON.parse(renderJson(report))).toMatchObject({
            config: { defaulted: ["sessions.tool", "naming.model"] },
        });
    });

    it("prints neither the line nor a config key when nothing took a default", () => {
        const report = buildReport(STARTED, RUN, ARGS, []);

        expect(renderText(report, [])).not.toContain("defaults:");
        expect(JSON.parse(renderJson(report))).not.toHaveProperty("config");
    });

    it("defaults to no defaulted keys when the argument is left out", () => {
        const report = buildReport(STARTED, RUN, ARGS);

        expect(report).not.toHaveProperty("config");
        expect(renderText(report, [])).not.toContain("defaults:");
    });
});

describe("run report lock", () => {
    const LOCKED: RunResult = { results: [], outcome: "not-evaluable", questions: [] };
    const error = "another run holds /state/run.lock (pid 1234, started 2026-10-17T08:59:00.000Z)";

    it("prints the lock line after the header and carries the error in the JSON", () => {
        const report = { ...buildReport(STARTED, LOCKED, ARGS), lock: { error } };

        expect(renderText(report, [])).toBe(
            [
                "autonomous run — started 2026-10-17T09:00:00.000Z\noutcome: not-evaluable",
                `lock: ${error}`,
            ].join("\n\n"),
        );
        expect(JSON.parse(renderJson(report))).toEqual({
            schema: "autonomous.run.v2",
            startedAt: "2026-10-17T09:00:00.000Z",
            steps: [],
            outcome: "not-evaluable",
            lock: { error },
        });
    });

    it("prints no lock line when the lock was taken", () => {
        expect(renderText(buildReport(STARTED, RUN, ARGS), [])).not.toContain("lock:");
    });
});

describe("run report of the quota gate", () => {
    it("carries the email address of the evaluated account and keeps autonomous.run.v2", async () => {
        const gate = await quotaGateStep.run(
            context(
                fakeExec(
                    limits({ [ACCOUNT]: provider({ session: session(20), weekly: weekly(30) }) }),
                ),
            ),
        );
        const report = buildReport(
            STARTED,
            { results: [gate], outcome: gate.outcome, questions: [] },
            ARGS,
        );
        expect(JSON.parse(renderJson(report))).toMatchObject({
            schema: "autonomous.run.v2",
            outcome: "advance",
            steps: [{ step: "quota-gate", data: { account: { key: ACCOUNT, email: ANA } } }],
        });
    });
});

describe("run report update", () => {
    const COPY = "/cache/autonomous/2.7.0";
    const QA = { id: "qa-stage", reason: "the QA stage needs its labels created first" };

    function check(
        outcome: UpdateOutcome,
        line: string,
        overrides: Partial<UpdateCheck> = {},
    ): UpdateCheck {
        return {
            schema: UPDATE_SCHEMA,
            outcome,
            running: { version: "2.7.0", directory: COPY },
            installed: { version: "2.8.0", directory: "/cache/autonomous/2.8.0" },
            offered: null,
            holds: [],
            line,
            root: COPY,
            ...overrides,
        };
    }

    it("carries the versions, the holds and the line, and no question", () => {
        const held = check("held", `update 2.7.0 → 2.8.0 waits for you: ${QA.reason}`, {
            holds: [QA],
            question: {
                id: "update",
                step: "update",
                header: "Update",
                question: "Use 2.8.0?",
                options: [],
                multiSelect: false,
            },
        });

        expect(runUpdate(held)).toEqual({
            outcome: "held",
            running: "2.7.0",
            installed: "2.8.0",
            holds: [QA],
            line: held.line,
        });
    });

    it("carries null versions when none was read", () => {
        const failed = check("failed", "update check failed: boom", {
            running: { version: null, directory: COPY },
            installed: null,
        });

        expect(runUpdate(failed)).toMatchObject({ running: null, installed: null });
    });

    it("is null for a check turned off", () => {
        expect(runUpdate(check("off", "update check off", { installed: null }))).toBeNull();
    });

    it.each<[UpdateOutcome, string]>([
        [
            "installed",
            "autonomous 2.8.0 installed (this session runs 2.7.0) · /reload-plugins to load it here",
        ],
        ["available", "update available: 2.7.0 → 2.8.0"],
        ["held", `update 2.7.0 → 2.8.0 waits for you: ${QA.reason}`],
        ["failed", "update check failed: boom"],
        ["skipped", "update check skipped: no user-scope install"],
    ])("shows the %s line right after the header", (outcome, line) => {
        const report = {
            ...buildReport(STARTED, RUN, ARGS),
            update: runUpdate(check(outcome, line)),
        };

        expect(renderText(report, []).split("\n\n").slice(0, 2)).toEqual([
            "autonomous run — started 2026-10-17T09:00:00.000Z\noutcome: advance",
            line,
        ]);
        expect(JSON.parse(renderJson(report))).toMatchObject({ update: { outcome, line } });
    });

    it.each([
        ["current", runUpdate(check("current", "autonomous 2.7.0 is current"))],
        ["null", null],
        ["absent", undefined],
    ])("shows no update line when the update is %s", (_, update) => {
        const plain = buildReport(STARTED, RUN, ARGS);
        const report = update === undefined ? plain : { ...plain, update };

        expect(renderText(report, [])).toBe(renderText(plain, []));
    });

    it("keeps update null in the JSON", () => {
        const report = { ...buildReport(STARTED, RUN, ARGS), update: null };

        expect(JSON.parse(renderJson(report))).toHaveProperty("update", null);
    });
});
