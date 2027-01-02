import { describe, expect, it } from "vitest";

import type { Verdict } from "../qa-comment/record.ts";
import { parseFindingsRecord } from "./record.ts";
import {
    ATTEMPT,
    carried,
    decided,
    DECISION,
    doubt,
    finding,
    findingsRecord,
    recordText,
    ROUND_ONE,
} from "./test-fixtures.ts";

const FILE = "/state/attempts/x/findings.json";

function errorOf(text: string): string {
    const parsed = parseFindingsRecord(text, FILE);
    if (parsed.ok) {
        throw new Error("expected the record to be refused");
    }
    return parsed.error;
}

function without(entry: object, key: string): object {
    return Object.fromEntries(Object.entries(entry).filter(([name]) => name !== key));
}

const followingUp = (followUp: string): ReturnType<typeof finding> =>
    finding({ destination: "defer", publication: { state: "deferred", followUp } });

describe("The record of the findings", () => {
    it("Record of a round: five findings and one doubt, each with its round, reporters and destination", () => {
        const parsed = parseFindingsRecord(recordText(), FILE);
        expect(parsed).toEqual({ ok: true, value: findingsRecord() });
        if (!parsed.ok) {
            return;
        }
        expect(parsed.value.attempt).toBe(ATTEMPT);
        expect(parsed.value.entries).toHaveLength(6);
        expect(parsed.value.entries.filter(({ kind }) => kind === "doubt")).toHaveLength(1);
        for (const entry of parsed.value.entries) {
            expect(entry.round).toBe(1);
            expect(entry.reporters.length).toBeGreaterThan(0);
            expect(entry.destination).toBeTruthy();
        }
    });

    it("keeps a human round's entry linked to its thread", () => {
        const human = finding({
            id: "h1",
            round: 2,
            reporters: [{ reviewer: "human", ids: [] }],
            thread: "PRRT_kwDO123",
        });
        const parsed = parseFindingsRecord(recordText([human]), FILE);
        expect(parsed.ok && parsed.value.entries[0]).toEqual(human);
    });
});

describe("The record may mark a quiet round", () => {
    const EXTERNAL = "linear:DOT-121:external-review:2";
    const refuted = finding({
        refutation: { outcome: "refuted", reproduction: null },
        publication: { state: "none" },
    });

    it("reads quiet: true on an external review record whose refuted findings send nothing to fix", () => {
        const parsed = parseFindingsRecord(
            recordText([refuted], { attempt: EXTERNAL, quiet: true }),
            FILE,
        );
        expect(parsed.ok && parsed.value.quiet).toBe(true);
    });

    it("reads a record without the field as before, with no quiet key", () => {
        const parsed = parseFindingsRecord(recordText([], { attempt: EXTERNAL }), FILE);
        expect(parsed.ok && "quiet" in parsed.value).toBe(false);
    });

    it("refuses the mark on a code review record, naming the field", () => {
        expect(errorOf(recordText([], { quiet: true }))).toContain(
            "$.quiet marks an external review's quiet round",
        );
    });

    it("refuses the mark on an external review record that sends an entry to fix", () => {
        const error = errorOf(
            recordText([finding({ id: "f7" })], { attempt: EXTERNAL, quiet: true }),
        );
        expect(error).toContain("$.entries[f7] is sent to fix");
    });

    it("refuses a mark other than true", () => {
        expect(errorOf(recordText([], { attempt: EXTERNAL, quiet: false }))).toContain(
            "$.quiet must be true",
        );
    });

    it("Quiet mark on a wrap-up record: reads quiet: true on a wrap-up record that sends nothing to fix", () => {
        const wrapUp = "linear:DOT-121:wrap-up:1";
        const parsed = parseFindingsRecord(recordText([], { attempt: wrapUp, quiet: true }), FILE);
        expect(parsed.ok && parsed.value.quiet).toBe(true);
        expect(
            errorOf(recordText([finding({ id: "f8" })], { attempt: wrapUp, quiet: true })),
        ).toContain("$.entries[f8] is sent to fix");
    });
});

describe("Reporters of an external review", () => {
    const greptile = finding({ reporters: [{ reviewer: "greptile", ids: [] }] });

    it("accepts the reporters the caller adds, such as a review bot's id", () => {
        const parsed = parseFindingsRecord(recordText([greptile]), FILE, {
            reporters: ["ci", "greptile"],
        });
        expect(parsed.ok && parsed.value.entries[0]?.reporters).toEqual([
            { reviewer: "greptile", ids: [] },
        ]);
    });

    it("refuses a reporter no one adds", () => {
        expect(errorOf(recordText([greptile]))).toContain("$.entries[f1].reporters[0].reviewer");
    });
});

describe("An invalid record publishes nothing", () => {
    it("Missing destination: names the file, the entry and the field", () => {
        const error = errorOf(recordText([without(finding({ id: "f7" }), "destination")]));
        expect(error).toContain(FILE);
        expect(error).toContain("$.entries[f7].destination");
    });

    it("refuses a location outside the repository, absolute or with ..", () => {
        const error = errorOf(
            recordText([
                finding({ id: "f1", location: { scope: "file", file: "../secrets.ts" } }),
                finding({ id: "f2", location: { scope: "file", file: "/etc/passwd" } }),
            ]),
        );
        expect(error).toContain("$.entries[f1].location.file");
        expect(error).toContain("$.entries[f2].location.file");
    });

    it("reports several faults together, not just the first", () => {
        const error = errorOf(
            recordText([
                without(finding({ id: "f1" }), "destination"),
                { ...finding({ id: "f2" }), severity: "HIGH", title: "" },
                doubt({ id: "d1", location: { scope: "file", file: "../x.ts" } }),
            ]),
        );
        expect(error).toContain("$.entries[f1].destination");
        expect(error).toContain("$.entries[f2].severity");
        expect(error).toContain("$.entries[f2].title");
        expect(error).toContain("$.entries[d1].location.file");
    });

    it("refuses an id used twice", () => {
        const error = errorOf(recordText([finding({ id: "f1" }), doubt({ id: "f1" })]));
        expect(error).toContain('the id "f1" more than once');
    });

    it("refuses a doubt with a severity, a label or a refutation", () => {
        const error = errorOf(
            recordText([
                {
                    ...doubt({ id: "d2" }),
                    severity: "WARNING",
                    label: "issue",
                    refutation: { outcome: "survived", reproduction: null },
                },
            ]),
        );
        expect(error).toContain("$.entries[d2].severity: a doubt carries no severity");
        expect(error).toContain("$.entries[d2].label: a doubt carries no label");
        expect(error).toContain("$.entries[d2].refutation: a doubt carries no refutation");
    });

    it("refuses a finding without its severity, label or refutation", () => {
        const bare = without(
            without(without(finding({ id: "f9" }), "severity"), "label"),
            "refutation",
        );
        const error = errorOf(recordText([bare]));
        expect(error).toContain("$.entries[f9].severity");
        expect(error).toContain("$.entries[f9].label");
        expect(error).toContain("$.entries[f9].refutation");
    });

    it("refuses a publication that does not fit the destination and the refutation", () => {
        const error = errorOf(
            recordText([
                finding({ id: "f1", destination: "pass-on" }),
                finding({ id: "f2", publication: { state: "passed-on", stage: "qa" } }),
            ]),
        );
        expect(error).toContain('$.entries[f1].refutation.outcome "survived" does not fit');
        expect(error).toContain('$.entries[f2].publication.state "passed-on" does not fit');
    });

    it("refuses a follow-up that is not a URL and an unknown field", () => {
        const error = errorOf(
            recordText([
                {
                    ...finding({
                        id: "f1",
                        destination: "defer",
                        publication: { state: "deferred", followUp: "DOT-170" },
                    }),
                    extra: true,
                },
            ]),
        );
        expect(error).toContain("$.entries[f1].publication.followUp must be a URL");
        expect(error).toContain("$.entries[f1].extra is not a recognised field");
    });

    it.each(["https://[", "https://"])("refuses the malformed follow-up URL %s", (followUp) => {
        const deferred = finding({
            destination: "defer",
            publication: { state: "deferred", followUp },
        });
        expect(errorOf(recordText([deferred]))).toContain(
            "$.entries[f1].publication.followUp must be a URL",
        );
    });

    it("accepts a Beads follow-up with a dotted id", () => {
        const entry = followingUp("beads:agentic-task-k70.12");
        const parsed = parseFindingsRecord(recordText([entry]), FILE);
        expect(parsed.ok && parsed.value.entries[0]).toEqual(entry);
    });

    it.each(["linear:DOT-170", "github:42"])(
        "refuses the follow-up reference %s, naming the URL form",
        (followUp) => {
            expect(errorOf(recordText([followingUp(followUp)]))).toContain(
                `$.entries[f1].publication.followUp must name a ${followUp.split(":", 1)[0]} follow-up by its URL`,
            );
        },
    );

    it.each([
        "agentic-task-awpo",
        "beads:",
        "beads:two words",
        "beads:agentic-task-awpo\n",
        "ftp://example.test/task/9",
    ])("refuses the follow-up %j, naming both forms", (followUp) => {
        expect(errorOf(recordText([followingUp(followUp)]))).toContain(
            "$.entries[f1].publication.followUp must be a URL or beads:<id>",
        );
    });

    it("names an entry without a usable id by its index", () => {
        const error = errorOf(recordText([ROUND_ONE[0], { ...finding(), id: "f 1" }]));
        expect(error).toContain("$.entries[1].id");
    });

    it("refuses a wrong schema, attempt and review", () => {
        const text = JSON.stringify({
            ...findingsRecord(),
            schema: "autonomous.findings.v2",
            attempt: "DOT-121",
            review: { tier: "XL", skipped: false },
        });
        const error = errorOf(text);
        expect(error).toContain("$.schema");
        expect(error).toContain("$.attempt must be an attempt id");
        expect(error).toContain("$.review.tier");
        expect(error).toContain("$.review.skipped");
    });

    it("names the file when it is not JSON", () => {
        expect(errorOf("{ not json")).toContain(`${FILE} is not valid JSON`);
    });
});

describe("The record of a QA", () => {
    const QA = "linear:DOT-121:qa:1";
    const OPTIONS = { reporters: ["qa"] };
    const scenario = {
        id: "s3",
        verdict: "failed",
        steps: ["Open the login page", "Sign in with a revoked token"],
        commit: "abc1234",
    } as const;
    const tried = finding({
        reporters: [{ reviewer: "qa", ids: ["s3"] }],
        scenario: { ...scenario, steps: [...scenario.steps] },
    });

    it("reads the scenario that tried a QA's entry, reported by qa", () => {
        const parsed = parseFindingsRecord(recordText([tried], { attempt: QA }), FILE, OPTIONS);
        expect(parsed.ok && parsed.value.entries[0]).toEqual(tried);
    });

    it("reads an entry without a scenario with no scenario key", () => {
        const parsed = parseFindingsRecord(recordText([finding()], { attempt: QA }), FILE, OPTIONS);
        expect(parsed.ok && "scenario" in (parsed.value.entries[0] ?? {})).toBe(false);
    });

    it("refuses a scenario with no step", () => {
        const broken = { ...tried, scenario: { ...scenario, steps: [] } };
        const parsed = parseFindingsRecord(recordText([broken], { attempt: QA }), FILE, OPTIONS);
        expect(parsed.ok ? "" : parsed.error).toContain(
            "$.entries[f1].scenario.steps must name at least one step",
        );
    });

    it("refuses a scenario with an unknown verdict", () => {
        const broken = { ...tried, scenario: { ...scenario, verdict: "wobbly" } };
        const parsed = parseFindingsRecord(recordText([broken], { attempt: QA }), FILE, OPTIONS);
        expect(parsed.ok ? "" : parsed.error).toContain("$.entries[f1].scenario.verdict");
    });

    it("refuses a scenario on another stage's record", () => {
        const named = finding({ scenario: { ...scenario, steps: [...scenario.steps] } });
        expect(errorOf(recordText([named]))).toContain(
            "$.entries[f1].scenario: only a QA's or a wrap-up's entry names the scenario that tried it",
        );
    });

    it("Replayed scenario fails: a wrap-up record's finding names the replayed scenario that tried it", () => {
        const wrapUp = "linear:DOT-121:wrap-up:1";
        const parsed = parseFindingsRecord(recordText([tried], { attempt: wrapUp }), FILE, OPTIONS);
        expect(parsed.ok && parsed.value.entries[0]).toEqual(tried);
    });

    it("Passed on by a QA: the record is refused, naming the entry and the destination", () => {
        const passing = finding({
            destination: "pass-on",
            refutation: { outcome: "not-refuted", reproduction: null },
            publication: { state: "passed-on", stage: "external-review" },
        });
        expect(errorOf(recordText([passing], { attempt: QA }))).toContain(
            "$.entries[f1] passes its finding on to external-review: a QA passes no finding on",
        );
    });

    it("Doubt about a failed scenario: the record is refused, naming the entry and the scenario", () => {
        const asking = doubt({
            destination: "publish",
            scenario: { ...scenario, steps: [...scenario.steps] },
        });
        expect(errorOf(recordText([asking], { attempt: QA }))).toContain(
            "$.entries[d1] is a doubt about the failed scenario s3: a failed scenario is a finding, never a doubt",
        );
    });

    it("reads a flaky scenario's proposed follow-up task", () => {
        const flaky = finding({
            reporters: [{ reviewer: "qa", ids: ["s3"] }],
            refutation: { outcome: "refuted", reproduction: null },
            publication: { state: "none" },
            scenario: {
                ...scenario,
                verdict: "flaky",
                steps: [...scenario.steps],
                followUp: "Find why",
            },
        });
        const parsed = parseFindingsRecord(recordText([flaky], { attempt: QA }), FILE, OPTIONS);
        expect(parsed.ok && parsed.value.entries[0]?.scenario?.followUp).toBe("Find why");
    });

    it("refuses a follow-up task on a scenario that is not flaky", () => {
        const broken = { ...tried, scenario: { ...scenario, followUp: "Find why" } };
        expect(errorOf(recordText([broken], { attempt: QA }))).toContain(
            "$.entries[f1].scenario.followUp is only for a flaky scenario, and this one is failed",
        );
    });

    it("accepts a doubt about a scenario that passed", () => {
        const asking = doubt({
            destination: "publish",
            scenario: { ...scenario, verdict: "passed", steps: [...scenario.steps] },
        });
        expect(parseFindingsRecord(recordText([asking], { attempt: QA }), FILE, OPTIONS).ok).toBe(
            true,
        );
    });
});

describe("The record of a QA: a deferred finding", () => {
    const QA = "linear:DOT-121:qa:1";
    const OPTIONS = { reporters: ["qa"] };
    const steps = ["Start the server on a busy port"];
    const deferred = (verdict: Verdict) =>
        finding({
            id: "f2",
            severity: "SUGGESTION",
            label: "suggestion",
            destination: "defer",
            reporters: [{ reviewer: "qa", ids: [] }],
            publication: { state: "deferred", proposedTitle: "Report a busy port in one line" },
            scenario: { id: "s7", verdict, steps, commit: "abc1234" },
        });
    const parse = (entries: readonly unknown[]) =>
        parseFindingsRecord(recordText(entries, { attempt: QA }), FILE, OPTIONS);

    it("Deferred with a passed scenario: the record is read", () => {
        expect(parse([deferred("passed")]).ok).toBe(true);
    });

    it("accepts a deferred finding whose scenario is pre-existing", () => {
        expect(parse([deferred("pre-existing")]).ok).toBe(true);
    });

    it("Deferred with a failed scenario: the record is refused, naming the entry, the scenario and its verdict", () => {
        const parsed = parse([deferred("failed")]);
        expect(parsed.ok ? "" : parsed.error).toContain(
            "$.entries[f2] is deferred, but its scenario s7 ended failed: a QA defers a surviving finding only when its scenario ended passed, flaky or pre-existing; fix it or block on it",
        );
    });

    it("Deferred with a flaky scenario: the record is read", () => {
        expect(parse([deferred("flaky")]).ok).toBe(true);
    });

    it("refuses a deferred finding whose scenario is not run", () => {
        const parsed = parse([deferred("not run")]);
        expect(parsed.ok ? "" : parsed.error).toContain("its scenario s7 ended not run");
    });

    it("Deferred with no scenario: the record is refused, naming the entry", () => {
        const parsed = parse([without(deferred("passed"), "scenario")]);
        expect(parsed.ok ? "" : parsed.error).toContain(
            "$.entries[f2] is deferred and names no scenario: a QA defers a surviving finding only when the scenario that tried it ended passed, flaky or pre-existing; name that scenario, or fix it or block on it",
        );
    });

    it("accepts a refuted finding sent to defer whatever its scenario", () => {
        const refuted = {
            ...deferred("failed"),
            refutation: { outcome: "refuted", reproduction: null },
            publication: { state: "none" },
        };
        expect(parse([refuted]).ok).toBe(true);
    });

    it("leaves another stage's deferred finding alone", () => {
        const plain = finding({
            destination: "defer",
            publication: { state: "deferred", proposedTitle: "Later" },
        });
        expect(parseFindingsRecord(recordText([plain]), FILE).ok).toBe(true);
    });
});

describe("A wrap-up record leaves decisions to the person", () => {
    const WRAP_UP = "linear:DOT-121:wrap-up:1";
    const OPTIONS = { reporters: ["ci", "pullfrog"] };

    const read = (entries: readonly unknown[], attempt = WRAP_UP) =>
        parseFindingsRecord(recordText(entries, { attempt }), FILE, OPTIONS);

    const refusal = (entries: readonly unknown[], attempt = WRAP_UP) => {
        const parsed = read(entries, attempt);
        return parsed.ok ? "" : parsed.error;
    };

    const words = (...picked: string[]) => picked.map((word) => ({ word, text: `Pick ${word}.` }));

    it("Decision on a contested finding: a Pullfrog finding refuted twice, left to the person with fix, defer and dismiss, is valid", () => {
        const parsed = read([decided()]);
        expect(parsed.ok && parsed.value.entries[0]).toEqual(decided());
        expect(parsed.ok && parsed.value.entries[0]?.decision?.recommended).toBe("dismiss");
    });

    it("Recommendation outside the options: refused, naming the entry and the field", () => {
        const ignored = decided({ decision: { ...DECISION, recommended: "ignore" } });
        expect(refusal([ignored])).toContain(
            '$.entries[p1].decision.recommended "ignore" is not one of its options (fix, defer, dismiss)',
        );
    });

    it("Decision in a code review record: refused, naming the entry and the stage", () => {
        const entry = decided({ reporters: [{ reviewer: "code-review", ids: [] }] });
        expect(refusal([entry], ATTEMPT)).toContain(
            "$.entries[p1].decision: only a wrap-up's entry leaves its decision to the person, not a code-review attempt's",
        );
    });

    it("refuses a reply word used twice, naming the entry and the word", () => {
        const twice = decided({ decision: { options: words("fix", "fix"), recommended: "fix" } });
        expect(refusal([twice])).toContain(
            '$.entries[p1].decision.options use the reply word "fix" more than once',
        );
    });

    it("refuses a finding's reply word other than fix, defer, dismiss and adopt", () => {
        const odd = decided({ decision: { options: words("fix", "ignore"), recommended: "fix" } });
        expect(refusal([odd])).toContain(
            '$.entries[p1].decision.options: a finding\'s reply words are fix, defer, dismiss, adopt (got "ignore")',
        );
    });

    it("refuses a decision with a single option, or a word that is not one lower-case word", () => {
        const single = decided({ decision: { options: words("fix"), recommended: "fix" } });
        const spaced = decided({
            decision: {
                options: [{ word: "Fix it", text: "Fix." }, ...words("dismiss")],
                recommended: "dismiss",
            },
        });
        expect(refusal([single])).toContain(
            "$.entries[p1].decision.options must name at least two options",
        );
        expect(refusal([spaced])).toContain(
            "$.entries[p1].decision.options[0].word must be one lower-case word",
        );
    });

    it("refuses a decision whose publication is not asked", () => {
        const fixed = decided({
            refutation: { outcome: "survived", reproduction: null },
            publication: { state: "fixed", commit: "abc1234" },
        });
        expect(refusal([fixed])).toContain(
            '$.entries[p1].publication.state "fixed" does not fit a decision left to the person (expected asked)',
        );
    });

    it("reads a doubt asked of the person with the options the agent lists", () => {
        const asking = doubt({
            destination: "ask",
            publication: { state: "asked" },
            decision: { options: words("retry", "stop"), recommended: "stop" },
        });
        const parsed = read([asking]);
        expect(parsed.ok && parsed.value.entries[0]).toEqual(asking);
    });

    it("refuses a doubt's decision unless the doubt is asked", () => {
        const settled = doubt({
            destination: "settled",
            decision: { options: words("retry", "stop"), recommended: "stop" },
        });
        expect(refusal([settled])).toContain(
            '$.entries[d1].decision: a doubt leaves its decision to the person only with the destination "ask"',
        );
    });
});

describe("A wrap-up record carries out a person's decision", () => {
    const WRAP_UP = "linear:DOT-121:wrap-up:2";
    const OPTIONS = { reporters: ["ci", "pullfrog"] };
    const REPLY = "https://github.com/owner/repo/pull/7#discussion_r12";

    const read = (entries: readonly unknown[], attempt = WRAP_UP) =>
        parseFindingsRecord(recordText(entries, { attempt }), FILE, OPTIONS);

    const refusal = (entries: readonly unknown[], attempt = WRAP_UP) => {
        const parsed = read(entries, attempt);
        return parsed.ok ? "" : parsed.error;
    };

    it("reads a finding dismissed on a reply in its decision thread, named by its URL", () => {
        const entry = carried({ option: "dismiss", source: "reply", reply: REPLY });
        const parsed = read([entry]);
        expect(parsed.ok && parsed.value.entries[0]).toEqual(entry);
    });

    it("reads a decision made in the session, and a fix and a follow-up the person chose", () => {
        const fixed = carried(
            { option: "fix", source: "session" },
            {
                destination: "fix",
                refutation: { outcome: "survived", reproduction: null },
                publication: { state: "fixed", commit: "def5678" },
            },
        );
        const deferred = carried(
            { option: "defer", source: "reply", reply: REPLY },
            {
                id: "p2",
                destination: "defer",
                refutation: { outcome: "survived", reproduction: null },
                publication: { state: "deferred", followUp: "https://linear.app/x/issue/DOT-9" },
            },
        );
        expect(read([fixed, deferred]).ok).toBe(true);
    });

    it("reads a refuted finding the person dismissed", () => {
        const refuted = carried(
            { option: "dismiss", source: "reply", reply: REPLY },
            { destination: "fix", refutation: { outcome: "refuted", reproduction: null } },
        );
        expect(read([refuted]).ok).toBe(true);
    });

    it("refuses an option that does not fit the entry's destination, naming the entry", () => {
        const entry = carried({ option: "fix", source: "reply", reply: REPLY });
        expect(refusal([entry])).toContain(
            '$.entries[p1].decided.option "fix" does not fit the destination "dismiss" and the refutation "not-refuted"',
        );
    });

    it("refuses an entry that both leaves its decision to the person and carries one out", () => {
        const both = decided({ decided: { option: "dismiss", source: "session" } });
        expect(refusal([both])).toContain(
            "$.entries[p1]: an entry either leaves its decision to the person or carries one out, not both",
        );
    });

    it("refuses a reply that is not a URL, and one named by an entry that links no thread", () => {
        const loose = carried({ option: "dismiss", source: "reply", reply: "r12" });
        const unlinked = carried(
            { option: "dismiss", source: "reply", reply: REPLY },
            { id: "p2", thread: null },
        );
        const error = refusal([loose, unlinked]);
        expect(error).toContain('$.entries[p1].decided.reply must be a URL (got "r12")');
        expect(error).toContain(
            "$.entries[p2].decided.reply: a reply is named in the entry's decision thread",
        );
    });

    it("refuses a doubt the person decided unless it is settled", () => {
        const asked = doubt({
            destination: "ask",
            publication: { state: "asked" },
            thread: "D1",
            decided: { option: "stop", source: "reply", reply: REPLY },
        });
        expect(refusal([asked])).toContain(
            '$.entries[d1].decided: a doubt the person decided is settled (got the destination "ask")',
        );
        expect(
            read([{ ...asked, destination: "settled", publication: { state: "none" } }]).ok,
        ).toBe(true);
    });

    it("refuses a carried-out decision in a code review record, naming the entry and the stage", () => {
        const entry = carried(
            { option: "dismiss", source: "session" },
            { reporters: [{ reviewer: "code-review", ids: [] }] },
        );
        expect(refusal([entry], ATTEMPT)).toContain(
            "$.entries[p1].decided: only a wrap-up's entry carries out a person's decision, not a code-review attempt's",
        );
    });
});
