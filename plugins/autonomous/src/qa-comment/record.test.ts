import { describe, expect, it } from "vitest";

import { parseQaRecord, QA_SCHEMA, type QaEvidence, type QaRecord } from "./record.ts";
import {
    BASE,
    COMMIT,
    FILE,
    FIX,
    flakyScenario,
    qaRecord as record,
    REPLAY_HEAD,
    replayRecord,
    replayScenario,
    scenario,
    screenshot,
} from "./test-fixtures.ts";

function parse(value: unknown) {
    return parseQaRecord(JSON.stringify(value), FILE);
}

function faultsOf(value: unknown): string[] {
    const parsed = parse(value);
    if (parsed.ok) {
        throw new Error("expected the record to be refused");
    }
    return parsed.faults;
}

describe("The record of a QA", () => {
    it("Record of a run: four scenarios on abc1234, each with steps, expected result, verdict and evidence", () => {
        const four = record({
            scenarios: ["a", "b", "c", "d"].map((id) =>
                scenario({
                    id,
                    evidence: [
                        screenshot({ path: `evidence/${id}.png`, commit: COMMIT, role: "after" }),
                    ],
                }),
            ),
        });
        const parsed = parse(four);
        expect(parsed).toEqual({ ok: true, value: four });
        if (!parsed.ok) {
            return;
        }
        expect(parsed.value.commit).toBe(COMMIT);
        expect(parsed.value.scenarios).toHaveLength(4);
        for (const item of parsed.value.scenarios) {
            expect(item.steps.length).toBeGreaterThan(0);
            expect(item.expected).not.toBe("");
            expect(item.evidence).toHaveLength(1);
        }
    });

    it("Record of a QA skip: no scenario that ran, the reason and the justification file by file", () => {
        const skipped: QaRecord = record({
            scenarios: [],
            skip: {
                reason: "no-end-user",
                justification: [{ file: "docs/README.md", why: "Prose no end user runs" }],
            },
        });
        expect(parse(skipped)).toEqual({ ok: true, value: skipped });
    });

    it("keeps every kind of evidence, a mock, a finding and a role on a commit", () => {
        const full = record({
            scenarios: [
                scenario({
                    ranOn: [BASE, COMMIT],
                    evidence: [
                        screenshot({ role: "before", commit: BASE }),
                        screenshot({
                            role: "after",
                            commit: COMMIT,
                            path: "evidence/b.gif",
                            kind: "gif",
                        }),
                        { kind: "video", path: "evidence/flow.mp4", caption: "The flow" },
                        {
                            kind: "text",
                            text: "GET /x 200",
                            missingTool: "playwright",
                            caption: "API",
                        },
                        {
                            kind: "withheld",
                            description: "An e-mail",
                            reason: "Personal data",
                            caption: "Profile",
                        },
                    ],
                    mocks: [
                        { name: "payment service", writtenByQa: true, followUp: "Add a sandbox" },
                    ],
                    finding: {
                        thread: "https://github.com/o/r/pull/9#discussion_r7",
                        fix: "def5678",
                    },
                }),
            ],
        });
        expect(parse(full)).toEqual({ ok: true, value: full });
    });
});

describe("An invalid record publishes nothing", () => {
    it("Verdict without evidence: names the scenario and says it counts as not run", () => {
        const faults = faultsOf(
            record({ scenarios: [scenario({ verdict: "passed", evidence: [] })] }),
        );
        expect(faults).toEqual([
            expect.stringContaining("$.scenarios[login].verdict is passed with no QA evidence"),
        ]);
        expect(faults[0]).toContain("counts as not run");
    });

    it.each(["failed", "pre-existing"] as const)("also refuses %s with no evidence", (verdict) => {
        const faults = faultsOf(
            record({
                scenarios: [scenario({ verdict, evidence: [], finding: { followUp: "A task" } })],
            }),
        );
        expect(faults).toHaveLength(1);
        expect(faults[0]).toContain("counts as not run");
    });

    it.each([
        "/workspace/repo/shot.png",
        "src/shot.png",
        "evidence/../shot.png",
        "evidence//shot.png",
        "evidence\\shot.png",
        "evidence/",
    ])("File outside the evidence directory: %s names the field and the rule", (path) => {
        const faults = faultsOf(
            record({ scenarios: [scenario({ evidence: [screenshot({ path })] })] }),
        );
        expect(faults).toHaveLength(1);
        expect(faults[0]).toContain("$.scenarios[login].evidence[0].path");
        expect(faults[0]).toContain("is outside the evidence directory");
    });

    it("Withheld capture with no description: names the field", () => {
        const faults = faultsOf(
            record({
                scenarios: [
                    scenario({
                        evidence: [
                            {
                                kind: "withheld",
                                reason: "Personal data",
                                caption: "Profile",
                            } as QaEvidence,
                        ],
                    }),
                ],
            }),
        );
        expect(faults).toEqual(["$.scenarios[login].evidence[0].description must be a string"]);
    });

    it("Withheld capture with no reason: names the field", () => {
        const faults = faultsOf(
            record({
                scenarios: [
                    scenario({
                        evidence: [
                            {
                                kind: "withheld",
                                description: "An e-mail",
                                reason: " ",
                                caption: "Profile",
                            },
                        ],
                    }),
                ],
            }),
        );
        expect(faults).toEqual(["$.scenarios[login].evidence[0].reason must not be empty"]);
    });

    it("reports every fault of the record at once, with the file", () => {
        const parsed = parse({
            schema: "autonomous.qa.v0",
            commit: "xyz",
            base: BASE,
            scenarios: [
                scenario({ id: "a", evidence: [screenshot({ path: "/etc/passwd" })] }),
                scenario({ id: "b", verdict: "passed", evidence: [] }),
            ],
        });
        expect(parsed.ok).toBe(false);
        if (parsed.ok) {
            return;
        }
        expect(parsed.faults).toHaveLength(4);
        expect(parsed.error.startsWith(`${FILE} is invalid: `)).toBe(true);
        expect(parsed.error).toContain(
            "$.schema must be one of ${QA_SCHEMA}".replace("${QA_SCHEMA}", QA_SCHEMA),
        );
        expect(parsed.error).toContain("$.commit must be a commit id");
        expect(parsed.error).toContain("$.scenarios[a].evidence[0].path");
        expect(parsed.error).toContain("$.scenarios[b].verdict");
    });

    it("refuses text that is not JSON, naming the file", () => {
        const parsed = parseQaRecord("{not json", FILE);
        expect(parsed.ok).toBe(false);
        expect(!parsed.ok && parsed.error).toContain(`${FILE} is not valid JSON`);
    });

    it("refuses an unknown field, a missing required field and a duplicate id", () => {
        expect(faultsOf({ ...record(), extra: true })).toEqual([
            "$.extra is not a recognised field",
        ]);
        expect(faultsOf(record({ scenarios: [scenario(), scenario()] }))).toEqual([
            '$.scenarios holds the id "login" more than once',
        ]);
        const missing = faultsOf(
            record({ scenarios: [{ ...scenario(), expected: undefined } as never] }),
        );
        expect(missing).toEqual(["$.scenarios[login].expected must be a string"]);
    });

    it("needs a commit for a role, a tool for text evidence and a follow-up for a pre-existing finding", () => {
        const faults = faultsOf(
            record({
                scenarios: [
                    scenario({
                        id: "a",
                        evidence: [screenshot({ role: "before" })],
                    }),
                    scenario({
                        id: "b",
                        evidence: [{ kind: "text", text: "GET /x 200", caption: "API" } as never],
                    }),
                    scenario({
                        id: "c",
                        verdict: "pre-existing",
                        ranOn: [BASE, COMMIT],
                        evidence: [
                            screenshot({ role: "before", commit: BASE }),
                            screenshot({ role: "after", commit: COMMIT }),
                        ],
                    }),
                ],
            }),
        );
        expect(faults).toEqual([
            "$.scenarios[a].evidence[0].commit is required when $.scenarios[a].evidence[0].role is set",
            "$.scenarios[b].evidence[0].missingTool must be a string",
            expect.stringContaining("$.scenarios[c].finding.followUp is required"),
        ]);
    });

    it("refuses scenarios in a QA skip, and a run with none", () => {
        const skip = { reason: "no-end-user", justification: [{ file: "a.md", why: "Prose" }] };
        expect(faultsOf({ ...record(), skip })).toEqual([
            "$.scenarios must be empty for a QA skip",
        ]);
        expect(faultsOf(record({ scenarios: [] }))).toEqual([
            "$.scenarios must hold at least one scenario unless $.skip is set",
        ]);
        expect(
            faultsOf(record({ scenarios: [], skip: { reason: "no-end-user", justification: [] } })),
        ).toHaveLength(1);
        expect(
            faultsOf(
                record({ scenarios: [], skip: { reason: "not-runnable-here", justification: [] } }),
            ),
        ).toEqual(["$.skip.missing is required when what the change reaches cannot be run here"]);
    });
});

describe("A partial QA skip says what was left out", () => {
    it("Skipped scenario needs no evidence: the record is valid", () => {
        const left = scenario({
            id: "recorder",
            verdict: "skipped",
            ranOn: [],
            evidence: [],
            missing: "A terminal recorder",
            reason: "None is configured",
        });
        expect(parse(record({ scenarios: [scenario(), left] })).ok).toBe(true);
    });

    it("names the field when a skipped scenario says nothing is missing, and when a not run says no reason", () => {
        const faults = faultsOf(
            record({
                scenarios: [
                    scenario({ id: "a", verdict: "skipped", ranOn: [], evidence: [] }),
                    scenario({ id: "b", verdict: "not run", ranOn: [], evidence: [] }),
                ],
            }),
        );
        expect(faults).toEqual([
            expect.stringContaining("$.scenarios[a].missing is required"),
            expect.stringContaining("$.scenarios[b].reason is required"),
        ]);
    });
});

describe("A scenario's captures match the commits it ran on", () => {
    const before = screenshot({ path: "evidence/b.png", role: "before", commit: BASE });
    const after = screenshot({ path: "evidence/a.png", role: "after", commit: COMMIT });

    it("Base and head run: a before on the base and an after on the head are valid", () => {
        const both = record({
            scenarios: [scenario({ ranOn: [BASE, COMMIT], evidence: [before, after] })],
        });
        expect(parse(both)).toEqual({ ok: true, value: both });
    });

    it("Base run without a before: one composed capture recorded as the head's after names the scenario", () => {
        const composed = screenshot({
            path: "evidence/compare.png",
            role: "after",
            commit: COMMIT,
        });
        expect(
            faultsOf(
                record({ scenarios: [scenario({ ranOn: [BASE, COMMIT], evidence: [composed] })] }),
            ),
        ).toEqual([
            `$.scenarios[login].ranOn names the base ${BASE}, but no capture with the role "before" was taken on it: one capture shows one commit, and the base run is the before`,
        ]);
    });

    it("Head run without an after: names the scenario and the commit", () => {
        const failing = screenshot({ role: "before", commit: COMMIT });
        expect(faultsOf(record({ scenarios: [scenario({ evidence: [failing] })] }))).toEqual([
            `$.scenarios[login].ranOn names the head-side commit ${COMMIT}, but no capture with the role "after" was taken on it`,
        ]);
    });

    it("Capture on an undeclared commit: names the capture and the commit", () => {
        expect(faultsOf(record({ scenarios: [scenario({ evidence: [before, after] })] }))).toEqual([
            `$.scenarios[login].evidence[0].commit ${BASE} is not among the commits $.scenarios[login].ranOn names`,
        ]);
    });

    it("Commit a fix superseded: the failing capture on it and the after on the fix are valid", () => {
        const fixed = scenario({
            ranOn: [COMMIT, FIX],
            evidence: [
                screenshot({ path: "evidence/f.png", role: "before", commit: COMMIT }),
                screenshot({ path: "evidence/p.png", role: "after", commit: FIX }),
            ],
            finding: { fix: FIX },
        });
        expect(parse(record({ scenarios: [fixed] })).ok).toBe(true);
        const uncaptured = { ...fixed, evidence: fixed.evidence.slice(1) };
        expect(faultsOf(record({ scenarios: [uncaptured] }))).toEqual([
            `$.scenarios[login].ranOn names ${COMMIT}, which its fix superseded, but no capture was taken on it`,
        ]);
    });

    it("Scenario that ran declares no commit: names the field, and a scenario not run declares none", () => {
        const faults = faultsOf(
            record({
                scenarios: [
                    scenario({ id: "a", ranOn: [] }),
                    scenario({ id: "b", verdict: "not run", reason: "No server", evidence: [] }),
                ],
            }),
        );
        expect(faults).toEqual([
            "$.scenarios[a].ranOn must name each commit a scenario that is passed ran on",
            "$.scenarios[b].ranOn must be empty: a scenario that is not run ran on no commit",
        ]);
    });

    it("Pre-existing scenario without the base: names the field", () => {
        const faults = faultsOf(
            record({
                scenarios: [scenario({ verdict: "pre-existing", finding: { followUp: "A task" } })],
            }),
        );
        expect(faults).toEqual([
            `$.scenarios[login].ranOn must name the base ${BASE}: a pre-existing scenario fails the same on it`,
        ]);
    });

    it("Flaky scenario declares its commits: names the field", () => {
        expect(faultsOf(record({ scenarios: [flakyScenario({ ranOn: [] })] }))).toEqual([
            "$.scenarios[greet-long].ranOn must name each commit a scenario that is flaky ran on",
        ]);
    });

    it("refuses a ranOn entry that is not a commit id", () => {
        expect(faultsOf(record({ scenarios: [scenario({ ranOn: ["head"] })] }))).toEqual([
            '$.scenarios[login].ranOn[0] must be a commit id (got "head")',
        ]);
    });
});

describe("A flaky scenario's record holds its failing run and its repeats", () => {
    const flaky = flakyScenario();

    it("Valid flaky scenario: a failing capture on the head, three repeats with none failed and a follow-up", () => {
        const valid = record({ scenarios: [scenario(), flaky] });
        expect(parse(valid)).toEqual({ ok: true, value: valid });
    });

    it("Flaky scenario without its failing run: names the scenario and the failing run", () => {
        const unmarked = flaky.evidence.map(({ failing: _failing, ...rest }) => rest as QaEvidence);
        expect(faultsOf(record({ scenarios: [{ ...flaky, evidence: unmarked }] }))).toEqual([
            '$.scenarios[greet-long].evidence holds no capture of the failing run: a flaky scenario keeps at least one, marked "failing": true',
        ]);
    });

    it("Flaky scenario without its repeats: names the scenario's repeats, absent or with no run", () => {
        const { repeats: _repeats, ...unrepeated } = flaky;
        expect(faultsOf(record({ scenarios: [unrepeated] }))).toEqual([
            "$.scenarios[greet-long].repeats is required for a flaky scenario: name how many repeats ran and how many of them failed",
        ]);
        expect(
            faultsOf(record({ scenarios: [{ ...flaky, repeats: { runs: 0, failed: 0 } }] })),
        ).toEqual([
            "$.scenarios[greet-long].repeats.runs must be a whole number of at least 1 (got 0)",
        ]);
    });

    it("Repeat that failed: says a repeat that fails makes the scenario failed", () => {
        expect(
            faultsOf(record({ scenarios: [{ ...flaky, repeats: { runs: 3, failed: 1 } }] })),
        ).toEqual([
            "$.scenarios[greet-long].repeats.failed is 1: a repeat that fails makes the scenario failed, never flaky",
        ]);
    });

    it("Flaky scenario without a follow-up: names the field", () => {
        expect(faultsOf(record({ scenarios: [{ ...flaky, finding: {} }] }))).toEqual([
            "$.scenarios[greet-long].finding.followUp is required for a flaky scenario: name the proposed follow-up task",
        ]);
    });

    it("Repeats on another verdict: names the field, and a capture marked failing outside a flaky scenario", () => {
        expect(
            faultsOf(record({ scenarios: [scenario({ repeats: { runs: 3, failed: 0 } })] })),
        ).toEqual([
            "$.scenarios[login].repeats is only for a flaky scenario, and this one is passed",
        ]);
        const marked = scenario({
            verdict: "failed",
            evidence: [screenshot({ commit: COMMIT, role: "after", failing: true })],
        });
        expect(faultsOf(record({ scenarios: [marked] }))).toEqual([
            "$.scenarios[login].evidence[0].failing is only for a flaky scenario's failing run, and this one is failed",
        ]);
    });
});

// Spec qa-evidence, "The record of a replay": the rules of a wrap-up attempt's record.
describe("The record of a replay", () => {
    const replay = (value: unknown) => parseQaRecord(JSON.stringify(value), FILE, true);

    function replayFaultsOf(value: unknown): string[] {
        const parsed = replay(value);
        if (parsed.ok) {
            throw new Error("expected the replay to be refused");
        }
        return parsed.faults;
    }

    it("Record of a replay: s2 and s5 only, naming the QA comment, the commit it tested and the later commit of each", () => {
        const parsed = replay(replayRecord());
        expect(parsed).toEqual({ ok: true, value: replayRecord() });
        if (!parsed.ok) {
            return;
        }
        expect(parsed.value.scenarios.map(({ id }) => id)).toEqual(["s2", "s5"]);
        expect(parsed.value.replays).toEqual(replayRecord().replays);
        expect(parsed.value.commit).toBe(REPLAY_HEAD);
        expect(parsed.value.scenarios.map(({ changedBy }) => changedBy)).toEqual([[FIX], [FIX]]);
    });

    it("Replayed scenario with no later commit: the fault names the scenario and the field", () => {
        const faults = replayFaultsOf(
            replayRecord({
                scenarios: [replayScenario("s2", { changedBy: [] }), replayScenario("s5")],
            }),
        );
        expect(faults).toHaveLength(1);
        expect(faults[0]).toContain("$.scenarios[s2].changedBy");
        const absent = replayScenario("s2");
        delete absent.changedBy;
        expect(replayFaultsOf(replayRecord({ scenarios: [absent] }))).toEqual([
            expect.stringContaining("$.scenarios[s2].changedBy"),
        ]);
    });

    it("Replay that names no QA comment: refused", () => {
        const { replays: _replays, ...bare } = replayRecord();
        expect(replayFaultsOf(bare)).toEqual([expect.stringContaining("$.replays is required")]);
        expect(
            replayFaultsOf({ ...bare, replays: { comment: "not a url", commit: COMMIT } }),
        ).toEqual([expect.stringContaining("$.replays.comment must be a URL")]);
    });

    it("Replay with no scenario: the fault says a skipped replay publishes no QA comment", () => {
        expect(replayFaultsOf(replayRecord({ scenarios: [] }))).toEqual([
            expect.stringContaining("a skipped replay publishes no QA comment"),
        ]);
    });

    it("Replay that is a QA skip: the same fault", () => {
        const skipped = replayRecord({
            scenarios: [],
            skip: { reason: "not-runnable-here", justification: [], missing: "a browser" },
        });
        expect(replayFaultsOf(skipped)).toEqual([
            expect.stringContaining("a skipped replay publishes no QA comment"),
        ]);
    });

    it("A guard reading any attempt's record accepts the replay's fields", () => {
        expect(parse(replayRecord()).ok).toBe(true);
    });
});
