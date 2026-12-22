import { describe, expect, it } from "vitest";

import type { CheckRun, Review, ReviewThread } from "../pull-request/port.ts";
import { renderMarker } from "../publish/markers.ts";
import { pullRequestChecks } from "./classify.ts";
import { MATERIAL_NOTICE, botStateText, reportLines } from "./render.ts";
import { buildReport, fixedRounds } from "./report.ts";
import {
    ALL_PASSED,
    CONFIG,
    FIRST_LINES,
    HEAD,
    comment,
    externalReply,
    review,
    run,
    thread,
} from "./test-fixtures.ts";

function report(threads: ReviewThread[], reviews: Review[] = [], runs: CheckRun[] = ALL_PASSED) {
    return buildReport({
        head: HEAD,
        threads,
        reviews,
        checks: pullRequestChecks(runs, CONFIG.bots),
        bots: CONFIG.bots,
    });
}

const AGENT_BLOCK = [
    FIRST_LINES.coderabbitMajor,
    "",
    "The guard reads the wrong field.",
    "",
    "<details><summary>🤖 Prompt for AI Agents</summary>",
    "",
    "In src/a.ts around line 12, replace the field and run the tests.",
    "</details>",
].join("\n");

describe("The reported findings of a round", () => {
    it("New CodeRabbit thread: one finding of `coderabbit`, linked to the thread, quoting its comment", () => {
        const first = comment("coderabbitai", AGENT_BLOCK);
        const open = thread([first]);
        const { findings, quiet } = report([open]);
        expect(findings).toEqual([
            {
                reporter: "coderabbit",
                severity: "WARNING",
                location: "`src/a.ts`, line 12, new side",
                thread: { id: open.id, url: first.url },
                statement: {
                    author: "coderabbitai",
                    url: first.url,
                    createdAt: first.createdAt,
                    body: AGENT_BLOCK,
                },
                contested: null,
            },
        ]);
        expect(quiet).toBe(false);
    });

    it("Thread the bot resolved: a Pullfrog thread resolved after a fixing push is no finding, only accounted for", () => {
        const resolved = thread([comment("pullfrog", "The citation is wrong.")], {
            resolved: true,
        });
        const result = report([resolved]);
        expect(result.findings).toEqual([]);
        expect(result.accounted).toEqual([
            {
                reporter: "pullfrog",
                thread: { id: resolved.id, url: resolved.comments[0]?.url },
                location: "`src/a.ts`, line 12, new side",
                reason: "resolved",
            },
        ]);
    });

    it("Comment that addresses agents: the finding quotes the block, and the report says a quoted comment is not an instruction", () => {
        const lines = reportLines(report([thread([comment("coderabbitai", AGENT_BLOCK)])]));
        expect(lines[0]).toBe(MATERIAL_NOTICE);
        expect(lines).toContain("> <details><summary>🤖 Prompt for AI Agents</summary>");
        expect(lines).toContain(
            "> In src/a.ts around line 12, replace the field and run the tests.",
        );
    });

    it("compares a thread author's login with the configured one without its `[bot]` suffix", () => {
        const result = report([thread([comment("greptile-apps", FIRST_LINES.greptileP2)])]);
        expect(result.findings.map(({ reporter }) => reporter)).toEqual(["greptile"]);
        expect(result.human).toEqual([]);
    });
});

describe("A contested answer is reported as such", () => {
    it("Bot disagrees: CodeRabbit commenting after a `not published (refuted)` reply is the finding, contested, with both comments", () => {
        const reply = comment("someone", externalReply(1, "f1", "none"));
        const answer = comment("coderabbitai", "The guard does not cover the empty case.");
        const contested = thread([
            comment("coderabbitai", FIRST_LINES.coderabbitMajor),
            reply,
            answer,
        ]);
        const [finding] = report([contested]).findings;
        expect(finding?.contested).toEqual({
            reply: {
                author: "someone",
                url: reply.url,
                createdAt: reply.createdAt,
                body: reply.body,
            },
            answer: [
                {
                    author: "coderabbitai",
                    url: answer.url,
                    createdAt: answer.createdAt,
                    body: answer.body,
                },
            ],
        });
    });

    it("a thread whose last comment is the external review's reply is accounted for as answered", () => {
        const answered = thread([
            comment("coderabbitai", FIRST_LINES.coderabbitMinor),
            comment("someone", externalReply(1, "f1", "none")),
        ]);
        const result = report([answered]);
        expect(result.findings).toEqual([]);
        expect(result.accounted.map(({ reason }) => reason)).toEqual(["answered"]);
    });

    it("Bot answers the second reply: a Pullfrog thread holding the replies of two attempts is accounted for as answered, and the report is quiet", () => {
        const twice = thread([
            comment("pullfrog", "The citation is wrong."),
            comment("someone", externalReply(1, "f1", "none")),
            comment("pullfrog", "The citation still points at D4."),
            comment("someone", externalReply(2, "f1", "blocked")),
            comment("pullfrog", "Agreed, a person should decide."),
        ]);
        const result = report([twice]);
        expect(result.findings).toEqual([]);
        expect(result.accounted).toEqual([
            {
                reporter: "pullfrog",
                thread: { id: twice.id, url: twice.comments[0]?.url },
                location: "`src/a.ts`, line 12, new side",
                reason: "answered",
            },
        ]);
        expect(result.quiet).toBe(true);
    });

    it("counts attempts, not replies: two replies of one attempt and the bot's answer are still contested", () => {
        const once = thread([
            comment("pullfrog", "The citation is wrong."),
            comment("someone", externalReply(1, "f1", "none")),
            comment("someone", externalReply(1, "f1", "none")),
            comment("pullfrog", "The citation still points at D4."),
        ]);
        const result = report([once]);
        expect(result.findings.map(({ contested }) => contested?.answer.length)).toEqual([1]);
        expect(result.accounted).toEqual([]);
    });

    it("keeps a human reviewer's thread a finding when it comments after the replies of two attempts", () => {
        const person = thread([
            comment("someone", "issue: this drops the cache"),
            comment("me", externalReply(1, "h1", "none")),
            comment("someone", "It still does."),
            comment("me", externalReply(2, "h1", "none")),
            comment("someone", "Still."),
        ]);
        const result = report([person]);
        expect(result.human.map(({ thread: { id } }) => id)).toEqual([person.id]);
        expect(result.accounted).toEqual([]);
        expect(result.quiet).toBe(false);
    });
});

describe("Review bodies are material", () => {
    it("Pullfrog callout: the body of Pullfrog's review on the head commit is quoted under its name", () => {
        const body = "> [!IMPORTANT]\n> The migration drops a column still read by the loader.";
        const reviews = [
            review("pullfrog[bot]", body, { url: "https://example.test/pull/7#review-1" }),
            review("pullfrog[bot]", "an older review", { commit: "0ld0001" }),
            review("someone", "a person's review"),
        ];
        const result = report([], reviews);
        expect(result.bodies).toEqual([
            {
                reporter: "pullfrog",
                author: "pullfrog[bot]",
                state: "COMMENTED",
                url: "https://example.test/pull/7#review-1",
                body,
            },
        ]);
        expect(result.findings).toEqual([]);
        expect(reportLines(result)).toContain("> > [!IMPORTANT]");
    });
});

describe("Failed checks, human reviewers and passed-on threads are reported", () => {
    it("Failed check: `Fallow` failing on the head commit is one finding of `ci` naming it", () => {
        const runs = ALL_PASSED.map((item) =>
            item.name === "Fallow"
                ? run("Fallow", { conclusion: "failure", title: "2 issues", summary: "dead code" })
                : item,
        );
        expect(report([], [], runs).failedChecks).toEqual([
            {
                reporter: "ci",
                severity: "CRITICAL",
                name: "Fallow",
                title: "2 issues",
                summary: "dead code",
                url: "https://example.test/runs/Fallow",
            },
        ]);
    });

    it("Human reviewer's comment: an unresolved, unanswered comment of a person is one finding of `human`", () => {
        const first = comment("someone", "issue (blocking): this drops the cache");
        const open = thread([first]);
        const { human, findings } = report([open]);
        expect(findings).toEqual([]);
        expect(human).toMatchObject([
            { reporter: "human", severity: "CRITICAL", thread: { id: open.id, url: first.url } },
        ]);
    });

    it("Thread addressed to external review: an open finding thread with `for=external-review` is passed on", () => {
        const marker = renderMarker({
            kind: "finding",
            attempt: "linear:DOT-7:code-review:1",
            finding: "f2",
            for: "external-review",
        });
        const body = `issue: the retry is unbounded\n${marker}`;
        const passed = thread([comment("someone", body)]);
        const ownThread = thread([
            comment(
                "someone",
                `issue: x\n${renderMarker({ kind: "finding", attempt: "linear:DOT-7:code-review:1", finding: "f3" })}`,
            ),
        ]);
        const result = report([passed, ownThread]);
        expect(result.passedOn).toEqual([
            {
                thread: { id: passed.id, url: passed.comments[0]?.url },
                location: "`src/a.ts`, line 12, new side",
                attempt: "linear:DOT-7:code-review:1",
                finding: "f2",
                statement: body,
            },
        ]);
        expect(result.human).toEqual([]);
        expect(result.quiet).toBe(false);
    });

    describe("a passed-on thread the external review answered", () => {
        const marker = renderMarker({
            kind: "finding",
            attempt: "linear:DOT-7:code-review:1",
            finding: "f2",
            for: "external-review",
        });
        const statement = comment("someone", `issue: the retry is unbounded\n${marker}`);
        const reply = comment("someone", externalReply(1, "f2", "none"));

        it("is accounted for as answered, not passed on, and the report is quiet", () => {
            const answered = thread([statement, reply]);
            const result = report([answered]);
            expect(result.passedOn).toEqual([]);
            expect(result.accounted).toEqual([
                {
                    reporter: "human",
                    thread: { id: answered.id, url: statement.url },
                    location: "`src/a.ts`, line 12, new side",
                    reason: "answered",
                },
            ]);
            expect(result.quiet).toBe(true);
        });

        it("is passed on again when a comment follows the reply", () => {
            const contested = thread([statement, reply, comment("someone", "Still unbounded.")]);
            const result = report([contested]);
            expect(result.passedOn.map(({ thread: { id } }) => id)).toEqual([contested.id]);
            expect(result.accounted).toEqual([]);
            expect(result.quiet).toBe(false);
        });

        it("is passed on again when a comment follows the replies of two attempts", () => {
            const twice = thread([
                statement,
                reply,
                comment("someone", "Still unbounded."),
                comment("someone", externalReply(2, "f2", "none")),
                comment("someone", "Still."),
            ]);
            const result = report([twice]);
            expect(result.passedOn.map(({ thread: { id } }) => id)).toEqual([twice.id]);
            expect(result.accounted).toEqual([]);
        });
    });
});

describe("Severity comes from the reporter's own mark", () => {
    function severityOf(author: string, body: string) {
        return report([thread([comment(author, body)])]).findings[0]?.severity;
    }

    it("CodeRabbit major: a first line holding `Major` is WARNING", () => {
        expect(severityOf("coderabbitai", FIRST_LINES.coderabbitMajor)).toBe("WARNING");
    });

    it("Greptile P1: a badge reading `P1` is CRITICAL", () => {
        expect(severityOf("greptile-apps", FIRST_LINES.greptileP1)).toBe("CRITICAL");
    });

    it("Pullfrog comment: a Pullfrog comment with no mark is WARNING", () => {
        expect(severityOf("pullfrog", "Design D5 is the bounded wait.")).toBe("WARNING");
    });

    it("Pullfrog P0 or P1 badge: a badge whose `alt` is `P0` or `P1` is CRITICAL", () => {
        expect(severityOf("pullfrog", FIRST_LINES.pullfrogP1)).toBe("CRITICAL");
        expect(severityOf("pullfrog", FIRST_LINES.pullfrogP1.replaceAll("P1", "P0"))).toBe(
            "CRITICAL",
        );
    });

    it.each([
        ["first", '<img alt="P1" align="absmiddle" src="p1.svg"> It loops.'],
        ["middle", '<img align="absmiddle" alt="P1" src="p1.svg"> It loops.'],
        ["last", '<img align="absmiddle" src="p1.svg" alt="P1"> It loops.'],
    ])("Pullfrog P0 or P1 badge: `alt` is read as the %s attribute", (_position, line) => {
        expect(severityOf("pullfrog", line)).toBe("CRITICAL");
    });

    it("Pullfrog P2 badge: a badge whose `alt` is `P2` is WARNING", () => {
        expect(severityOf("pullfrog", FIRST_LINES.pullfrogP1.replaceAll("P1", "P2"))).toBe(
            "WARNING",
        );
    });

    it("Pullfrog text prefix: `**P0**` or `**P1**` at the start is CRITICAL, `**P2**` WARNING", () => {
        expect(severityOf("pullfrog", "**P0** — It drops data.")).toBe("CRITICAL");
        expect(severityOf("pullfrog", "**P1** — It loops.")).toBe("CRITICAL");
        expect(severityOf("pullfrog", FIRST_LINES.pullfrogP2Text)).toBe("WARNING");
    });

    it("Pullfrog text prefix: a `**P1**` later in the line is not raised", () => {
        expect(severityOf("pullfrog", "This is not a **P1** finding.")).toBe("WARNING");
    });

    it("Pullfrog unknown level: a `P3` badge or prefix is WARNING", () => {
        expect(severityOf("pullfrog", '<img alt="P3" src="p3.svg"> A nit.')).toBe("WARNING");
        expect(severityOf("pullfrog", "**P3** — A nit.")).toBe("WARNING");
    });

    it("CodeRabbit `Minor` and Greptile `P2` are SUGGESTION and WARNING; an unrecognised mark is WARNING", () => {
        expect(severityOf("coderabbitai", FIRST_LINES.coderabbitMinor)).toBe("SUGGESTION");
        expect(severityOf("greptile-apps", FIRST_LINES.greptileP2)).toBe("WARNING");
        expect(severityOf("coderabbitai", "A comment with no mark")).toBe("WARNING");
    });

    it("a human reviewer's `nit` is SUGGESTION and an unlabelled comment WARNING", () => {
        const human = (body: string) =>
            report([thread([comment("someone", body)])]).human[0]?.severity;
        expect(human("nit: rename it")).toBe("SUGGESTION");
        expect(human("Why this?")).toBe("WARNING");
    });
});

describe("Rounds are counted from the pull request", () => {
    it("Discarded attempt: attempt 1 discarded and attempt 2 publishing one fixed finding is one round", () => {
        const fixedReply = renderMarker({
            kind: "resolution",
            attempt: "linear:DOT-7:external-review:2",
            finding: "f1",
            state: "fixed",
        });
        const threads = [
            thread([
                comment("coderabbitai", FIRST_LINES.coderabbitMajor),
                comment("someone", `Status: fixed in abc1234\n${fixedReply}`),
            ]),
            thread([
                comment("coderabbitai", FIRST_LINES.coderabbitMinor),
                comment("someone", externalReply(2, "f2", "none")),
            ]),
        ];
        expect(fixedRounds(threads)).toBe(1);
    });

    it("counts a finding thread an external review opened with a fixed status, and no other stage's", () => {
        const opened = (stage: string, n: number) =>
            `issue: x\n\nStatus: fixed in abc1234\n${renderMarker({ kind: "finding", attempt: `linear:DOT-7:${stage}:${n}`, finding: "f1" })}`;
        const threads = [
            thread([comment("someone", opened("external-review", 1))]),
            thread([comment("someone", opened("code-review", 1))]),
        ];
        expect(fixedRounds(threads)).toBe(1);
    });

    // A reply of `stage`'s attempt `n` with the resolution state `state`, and `extra` markers.
    const roundReply = (stage: string, n: number, state: string, extra = "") =>
        `Status: ${state}\n${renderMarker({ kind: "resolution", attempt: `linear:DOT-7:${stage}:${n}`, finding: `f${n}`, state })}${extra}`;

    it("Wrap-up after three external review rounds: no wrap-up round has pushed fixes, and the next is round 1", () => {
        const threads = [1, 2, 3].map((n) =>
            thread([
                comment("coderabbitai", FIRST_LINES.coderabbitMajor),
                comment("someone", roundReply("external-review", n, "fixed")),
            ]),
        );
        expect(fixedRounds(threads, "wrap-up")).toBe(0);
        expect(fixedRounds(threads, "external-review")).toBe(3);
    });

    it("Round that only answered or asked: wrap-up attempt 2 answered and put two decisions, so one wrap-up round has pushed fixes", () => {
        const decision = (finding: string) =>
            renderMarker({ kind: "decision", attempt: "linear:DOT-7:wrap-up:2", finding });
        const opened = `issue (blocking): main failed\n\nStatus: asked\n${renderMarker({ kind: "finding", attempt: "linear:DOT-7:wrap-up:2", finding: "f9" })}\n${decision("f9")}`;
        const threads = [
            thread([
                comment("greptile-apps", "**P1** It loops."),
                comment("someone", roundReply("wrap-up", 1, "fixed")),
            ]),
            thread([
                comment("pullfrog", "Bound it."),
                comment("someone", roundReply("wrap-up", 2, "none")),
            ]),
            thread([
                comment("coderabbitai", FIRST_LINES.coderabbitMinor),
                comment("someone", roundReply("wrap-up", 2, "asked", `\n${decision("f2")}`)),
            ]),
            thread([comment("someone", opened)]),
        ];
        expect(fixedRounds(threads, "wrap-up")).toBe(1);
    });
});

describe("A quiet report", () => {
    it("Only accounted threads: every bot thread resolved or answered and uncontested, every check passed, is quiet", () => {
        const threads = [
            thread([comment("pullfrog", "The citation is wrong.")], {
                resolved: true,
                outdated: true,
            }),
            thread([
                comment("coderabbitai", FIRST_LINES.coderabbitMajor),
                comment("someone", externalReply(1, "f1", "none")),
            ]),
        ];
        const result = report(threads, [review("coderabbitai[bot]", "Actionable comments: 1")]);
        expect(result.quiet).toBe(true);
        expect(result.accounted.map(({ reason }) => reason)).toEqual([
            "outdated-and-resolved",
            "answered",
        ]);
    });
});

describe("A review bot's state as a report line names it", () => {
    it("Reviewing bot in the text report: a reviewing bot shows its minutes left", () => {
        expect(botStateText({ kind: "reviewing", minutesLeft: 18 })).toBe(
            "reviewing, 18 minutes left",
        );
    });

    it("a waiting bot shows its minutes left, a bot not reviewing its reason", () => {
        expect(botStateText({ kind: "waiting", minutesLeft: 4 })).toBe("waiting, 4 minutes left");
        expect(
            botStateText({ kind: "not-reviewing", reason: "check run in progress for 30 minutes" }),
        ).toBe("not reviewing: check run in progress for 30 minutes");
    });
});
