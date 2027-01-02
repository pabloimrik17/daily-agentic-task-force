import { describe, expect, it } from "vitest";

import { qaAttachments, qaCommentBody } from "./format.ts";
import { parseQaMarker } from "./marker.ts";
import type { QaRecord } from "./record.ts";
import {
    QA_ATTEMPT as ATTEMPT,
    BASE,
    COMMIT,
    conversationComment,
    DIGEST,
    FIX,
    flakyScenario,
    QA_COMMENT_URL,
    qaRecord as record,
    REPLAY_HEAD,
    replayRecord,
    replayScenario,
    scenario,
    screenshot,
} from "./test-fixtures.ts";

function body(value: QaRecord): string {
    return qaCommentBody({ record: value, attempt: ATTEMPT, digest: DIGEST, emoji: "🧪" });
}

// The rows of the summary table, which ends where the scenarios begin.
function rows(text: string): string[] {
    return text
        .split(/\n### (?:Scenarios|Skipped scenarios)\n/u, 1)
        .join("")
        .split("\n")
        .filter((line) => line.startsWith("| ") && !/^\| (?:Scenario|---)/u.test(line));
}

// A row's cells, split at every pipe no backslash escapes.
function cells(row: string): string[] {
    return row.split(/(?<!\\)\|/u).slice(1, -1);
}

// The part of the comment that starts at a scenario's anchor and ends at the next one.
function part(text: string, id: string): string {
    const start = text.indexOf(`<a name="qa-${id}"></a>`);
    expect(start).toBeGreaterThan(-1);
    const next = text.indexOf('<a name="qa-', start + 1);
    const heading = text.indexOf("\n### ", start);
    const ends = [next, heading].filter((at) => at > start);
    return text.slice(start, ends.length === 0 ? undefined : Math.min(...ends));
}

describe("The hidden marker of a QA comment (body)", () => {
    it("Marker of an attempt: the first line names the attempt and the record's digest", () => {
        const text = body(record());
        expect(text.split("\n", 1)[0]).toBe(
            `<!-- autonomous:qa v1 attempt=${ATTEMPT} digest=${DIGEST} -->`,
        );
        expect(parseQaMarker(conversationComment(text), () => false)).toEqual({
            attempt: ATTEMPT,
            digest: DIGEST,
        });
    });
});

describe("The head of the QA comment", () => {
    it("Commit tested: the head opens with the stage, its emoji and the attempt, and names abc1234", () => {
        const text = body(record({ commit: "abc1234def5678abc1234def5678abc1234def5" }));
        expect(text).toContain("### 🧪 QA · attempt 1");
        expect(text).toContain("Commit tested `abc1234`");
        expect(text).not.toContain("abc1234def");
    });

    it("names the base only when a scenario ran on it", () => {
        expect(body(record())).not.toContain(BASE);
        const preExisting = record({
            scenarios: [
                scenario({
                    verdict: "pre-existing",
                    ranOn: [BASE, COMMIT],
                    finding: { followUp: "A task" },
                }),
            ],
        });
        expect(body(preExisting)).toContain(`base \`${BASE}\``);
    });

    it("Base named from the declaration: a scenario that declares the base names it in the head, whatever its captures", () => {
        const declared = record({
            scenarios: [
                scenario({
                    ranOn: [BASE, COMMIT],
                    evidence: [screenshot({ role: "after", commit: COMMIT })],
                }),
            ],
        });
        expect(body(declared)).toContain(`Commit tested \`${COMMIT}\` · base \`${BASE}\``);
        const undeclared = record({
            scenarios: [scenario({ evidence: [screenshot({ role: "before", commit: BASE })] })],
        });
        expect(body(undeclared)).not.toContain(`base \`${BASE}\``);
    });

    it("Summary table: three passed and one failed count in the head and give four rows, each with its verdict", () => {
        const text = body(
            record({
                scenarios: [
                    scenario({ id: "a" }),
                    scenario({ id: "b" }),
                    scenario({ id: "c" }),
                    scenario({ id: "d", verdict: "failed" }),
                ],
            }),
        );
        expect(text).toContain("\n3 passed · 1 failed\n");
        const found = rows(text);
        expect(found).toHaveLength(4);
        expect(found.filter((row) => row.includes("passed"))).toHaveLength(3);
        expect(found.filter((row) => row.includes("failed"))).toHaveLength(1);
    });

    it("Scenario without an image: its row links to its evidence and shows no thumbnail", () => {
        const text = body(
            record({
                scenarios: [
                    scenario({
                        id: "api",
                        evidence: [
                            {
                                kind: "text",
                                text: "POST /x 201",
                                missingTool: "httpie",
                                caption: "Exchange",
                            },
                        ],
                    }),
                ],
            }),
        );
        const [row = ""] = rows(text);
        expect(row).toContain("[evidence](#qa-api)");
        expect(row).not.toContain("![");
        expect(text).toContain('<a name="qa-api"></a>');
    });

    it("shows a thumbnail of the first image in the row, with alt text naming the scenario", () => {
        const [row = ""] = rows(body(record()));
        expect(cells(row)[2]).toBe(
            " ![Sign in with a valid account: The dashboard after signing in](evidence/login-after.png) ",
        );
    });

    it("keeps a title with a pipe or a bracket in its cell and in the thumbnail's alt text", () => {
        const text = body(record({ scenarios: [scenario({ title: "A | B ] C" })] }));
        const [row = ""] = rows(text);
        expect(row.startsWith("| A \\| B ] C | ")).toBe(true);
        expect(cells(row)).toHaveLength(3);
        expect(row).toContain("![A \\| B \\] C: The dashboard after signing in](");
    });

    it("never makes a video the thumbnail: its row links to the scenario's evidence", () => {
        const text = body(
            record({
                scenarios: [
                    scenario({
                        id: "flow",
                        evidence: [{ kind: "video", path: "evidence/flow.mp4", caption: "Flow" }],
                    }),
                ],
            }),
        );
        const [row = ""] = rows(text);
        expect(row).toContain("[evidence](#qa-flow)");
        expect(row).not.toContain("flow.mp4");
    });
});

describe("Each scenario shows its steps, verdict and evidence", () => {
    it("Scenario from an acceptance criterion: shows the steps, the expected result, the verdict, the criterion and the screenshot in place", () => {
        const text = part(body(record()), "login");
        expect(text).toContain("Source: acceptance criterion 2");
        expect(text).toContain("1. Open the sign-in page");
        expect(text).toContain("2. Enter the account and submit");
        expect(text).toContain("Expected result: The dashboard shows");
        expect(text).toContain("✅ passed");
        expect(text).toContain(
            "![Sign in with a valid account (after, abc1234): The dashboard after signing in](evidence/login-after.png)",
        );
    });

    it("API evidence: an image of the exchange shows in place, with alt text naming the scenario", () => {
        const text = body(
            record({
                scenarios: [
                    scenario({
                        id: "api",
                        title: "Create an order",
                        evidence: [
                            screenshot({
                                path: "evidence/api.png",
                                caption: "POST /orders 201, body.id marked",
                            }),
                        ],
                    }),
                ],
            }),
        );
        expect(part(text, "api")).toContain(
            "![Create an order: POST /orders 201, body.id marked](evidence/api.png)",
        );
    });

    it("Terminal evidence: the capture shows in place and a recording as an animated GIF", () => {
        const text = part(
            body(
                record({
                    scenarios: [
                        scenario({
                            id: "cli",
                            evidence: [
                                screenshot({
                                    path: "evidence/cli.png",
                                    caption: "The output, marked",
                                }),
                                screenshot({
                                    path: "evidence/cli.gif",
                                    kind: "gif",
                                    caption: "The flow",
                                }),
                            ],
                        }),
                    ],
                }),
            ),
            "cli",
        );
        expect(text).toContain("](evidence/cli.png)");
        expect(text).toContain("](evidence/cli.gif)");
    });

    it("shows a video alone in its own paragraph, so gh makes it a URL GitHub plays", () => {
        const text = body(
            record({
                scenarios: [
                    scenario({
                        evidence: [
                            screenshot(),
                            { kind: "video", path: "evidence/flow.mp4", caption: "The flow" },
                            screenshot({ path: "evidence/last.png" }),
                        ],
                    }),
                ],
            }),
        );
        const lines = text.split("\n");
        const at = lines.findIndex((line) => line.endsWith("](evidence/flow.mp4)"));
        expect(lines[at]).toMatch(/^!\[[^\n]*\]\(evidence\/flow\.mp4\)$/u);
        expect([lines[at - 1], lines[at + 1]]).toEqual(["", ""]);
        expect(lines.filter((line) => line.includes("flow.mp4"))).toHaveLength(1);
    });

    it("writes a path holding a space or a parenthesis as a bracketed destination", () => {
        const path = "evidence/login after (1).png";
        const text = body(record({ scenarios: [scenario({ evidence: [screenshot({ path })] })] }));
        expect(cells(rows(text)[0] ?? "")[2]).toContain(`](<${path}>)`);
        expect(part(text, "login")).toContain(`](<${path}>)`);
    });

    it("No image could be made: shows the text, cut to its part, and names the missing tool", () => {
        const text = part(
            body(
                record({
                    scenarios: [
                        scenario({
                            id: "api",
                            evidence: [
                                {
                                    kind: "text",
                                    text: 'GET /orders/1\n200\n{ "id": 1 }',
                                    missingTool: "an API card renderer",
                                    caption: "The exchange",
                                },
                            ],
                        }),
                    ],
                }),
            ),
            "api",
        );
        expect(text).toContain('GET /orders/1\n200\n{ "id": 1 }');
        expect(text).toContain("`an API card renderer` was missing");
        expect(text).not.toContain("<img");
    });

    it("fences text that holds backticks with a longer fence", () => {
        const text = body(
            record({
                scenarios: [
                    scenario({
                        evidence: [
                            { kind: "text", text: "a\n```\nb", missingTool: "x", caption: "Out" },
                        ],
                    }),
                ],
            }),
        );
        expect(text).toContain("````\na\n```\nb\n````");
    });

    it("Scenario not run: shows the verdict not run and the reason", () => {
        const text = part(
            body(
                record({
                    scenarios: [
                        scenario({
                            id: "late",
                            verdict: "not run",
                            evidence: [],
                            reason: "The server never came up",
                        }),
                    ],
                }),
            ),
            "late",
        );
        expect(text).toContain("not run");
        expect(text).toContain("Reason: The server never came up");
        const [row = ""] = rows(
            body(
                record({
                    scenarios: [scenario({ verdict: "not run", evidence: [], reason: "r" })],
                }),
            ),
        );
        expect(row).toContain("not run");
    });
});

describe("Before and after side by side", () => {
    it("Change to something that existed: both captures in one row, labelled before and after with their commits", () => {
        const text = part(
            body(
                record({
                    scenarios: [
                        scenario({
                            evidence: [
                                screenshot({
                                    role: "before",
                                    commit: BASE,
                                    path: "evidence/b.png",
                                    caption: "Old",
                                }),
                                screenshot({
                                    role: "after",
                                    commit: COMMIT,
                                    path: "evidence/a.png",
                                    caption: "New",
                                }),
                            ],
                        }),
                    ],
                }),
            ),
            "login",
        );
        const table = text.split("\n").filter((line) => line.startsWith("| "));
        expect(table).toEqual([
            `| before · \`${BASE}\`: Old | after · \`${COMMIT}\`: New |`,
            "| --- | --- |",
            "| ![Sign in with a valid account (before, 0123abc): Old](evidence/b.png) | ![Sign in with a valid account (after, abc1234): New](evidence/a.png) |",
        ]);
        expect(text.split("](evidence/")).toHaveLength(3);
    });

    it("Fixed failure: the failing capture is before, the passing one after, and the fix is named", () => {
        const text = part(
            body(
                record({
                    scenarios: [
                        scenario({
                            evidence: [
                                screenshot({
                                    role: "before",
                                    commit: COMMIT,
                                    path: "evidence/f.png",
                                    caption: "Fails",
                                }),
                                screenshot({
                                    role: "after",
                                    commit: FIX,
                                    path: "evidence/p.png",
                                    caption: "Passes",
                                }),
                            ],
                            finding: { fix: FIX },
                        }),
                    ],
                }),
            ),
            "login",
        );
        expect(text).toContain(`| before · \`${COMMIT}\`: Fails | after · \`${FIX}\`: Passes |`);
        expect(text).toContain(`Fixed in \`${FIX}\`.`);
    });
});

describe("Evidence is Markdown gh can rewrite", () => {
    // gh pr comment --attach rewrites only Markdown image and link nodes (cli/cli
    // internal/attachments/references.go): an <img> keeps its local path, and so does a Markdown
    // image inside an HTML block such as a <table>.
    it("holds no <img> and no HTML table with a thumbnail and a before and after pair", () => {
        const text = body(
            record({
                scenarios: [
                    scenario({
                        evidence: [
                            screenshot({ role: "before", commit: BASE, path: "evidence/b.png" }),
                            screenshot({ role: "after", commit: COMMIT, path: "evidence/a.png" }),
                        ],
                    }),
                ],
            }),
        );
        expect(cells(rows(text)[0] ?? "")[2]).toContain("](evidence/b.png)");
        expect(text).not.toContain("<img");
        expect(text).not.toMatch(/<\/?(?:table|tr|th|td)\b/u);
    });
});

describe("A mock QA wrote is declared", () => {
    it("Mock written by QA: says the payment service was a mock QA wrote and is not committed", () => {
        const text = part(
            body(
                record({
                    scenarios: [
                        scenario({
                            mocks: [
                                {
                                    name: "payment service",
                                    writtenByQa: true,
                                    followUp: "Add a sandbox account",
                                },
                            ],
                        }),
                    ],
                }),
            ),
            "login",
        );
        expect(text).toContain("payment service was a mock QA wrote and is not committed.");
        expect(text).toContain("Proposed follow-up task for a real one: Add a sandbox account");
    });

    it("Repository's mock: names the mock and carries no warning", () => {
        const text = part(
            body(
                record({
                    scenarios: [scenario({ mocks: [{ name: "fake-mailer", writtenByQa: false }] })],
                }),
            ),
            "login",
        );
        expect(text).toContain("Ran against the repository's mock `fake-mailer`.");
        expect(text).not.toContain("⚠️");
        expect(text).not.toContain("QA wrote");
    });
});

describe("Pre-existing findings are marked", () => {
    const existing = record({
        scenarios: [
            scenario({ id: "ok" }),
            scenario({
                id: "old",
                verdict: "pre-existing",
                evidence: [screenshot({ path: "evidence/base.png", role: "before", commit: BASE })],
                finding: { followUp: "Fix the crash on the settings page" },
            }),
            scenario({ id: "bad", verdict: "failed" }),
        ],
    });

    it("Fails the same on the base: the table shows pre-existing, the head counts it apart, the part names the follow-up", () => {
        const text = body(existing);
        expect(rows(text).filter((row) => row.includes("pre-existing"))).toHaveLength(1);
        expect(text).toContain("\n1 passed · 1 failed · 1 pre-existing\n");
        const old = part(text, "old");
        expect(old).toContain("Pre-existing: it fails the same way on the base");
        expect(old).toContain("Proposed follow-up task: Fix the crash on the settings page");
        expect(old).toContain("](evidence/base.png)");
    });

    it("Finding of the change: the part of the failed scenario holds the thread's URL", () => {
        const url = "https://github.com/o/r/pull/9#discussion_r7";
        const text = part(
            body(
                record({ scenarios: [scenario({ verdict: "failed", finding: { thread: url } })] }),
            ),
            "login",
        );
        expect(text).toContain(url);
        expect(text).not.toContain("Pre-existing");
    });
});

describe("Flaky scenarios are marked", () => {
    it("Flaky scenario in the comment: the head counts it apart, the table and its part mark it, its part shows the failing capture, the repeats and the follow-up", () => {
        const passed = Array.from({ length: 11 }, (_, index) => scenario({ id: `s${index + 1}` }));
        const text = body(record({ scenarios: [...passed, flakyScenario()] }));
        expect(text).toContain("\n11 passed · 1 flaky\n");
        const flaky = rows(text).filter((row) => row.includes("🎲 flaky"));
        expect(flaky).toHaveLength(1);
        expect(flaky[0]).toContain("Greet a 200-character name");
        const own = part(text, "greet-long");
        expect(own).toContain("#### Greet a 200-character name · 🎲 flaky");
        expect(own).toContain(
            "Flaky: a run failed, then 3 of 3 repeats by another teammate passed, so its finding is refuted and it is not counted among the failed scenarios.",
        );
        expect(own).toContain(
            "Proposed follow-up task: Find why the greeting cuts a long name now and then",
        );
        expect(own).toContain(
            "**failing run** · **after** · `abc1234`: The greeting lost 10 characters of the name",
        );
        expect(own).toContain(
            "![Greet a 200-character name (failing run, after, abc1234): The greeting lost 10 characters of the name](evidence/greet-long-failing.png)",
        );
    });
});

describe("A QA skip publishes a short comment", () => {
    it("Change that cannot reach the end user: names the reason and lists each file with its justification", () => {
        const text = body(
            record({
                scenarios: [],
                skip: {
                    reason: "no-end-user",
                    justification: [
                        { file: "docs/guide.md", why: "Prose no end user runs" },
                        { file: "plugins/x/README.md", why: "Documentation only" },
                    ],
                },
            }),
        );
        expect(text).toContain("### 🧪 QA skip · attempt 1");
        expect(text).toContain("Commit tested `abc1234`");
        expect(text).toContain("Reason: The change cannot reach its end user.");
        expect(text).toContain("- `docs/guide.md`: Prose no end user runs");
        expect(text).toContain("- `plugins/x/README.md`: Documentation only");
        expect(text).not.toContain("| Scenario");
        expect(text).not.toContain("<a name=");
        expect(text).not.toContain("<img");
    });

    it("Cannot be run on this machine: names the reason and says what is missing", () => {
        const text = body(
            record({
                scenarios: [],
                skip: {
                    reason: "not-runnable-here",
                    justification: [],
                    missing: "A mobile simulator",
                },
            }),
        );
        expect(text).toContain("Reason: What the change reaches cannot be run on this machine.");
        expect(text).toContain("Missing: A mobile simulator");
        expect(text).not.toContain("Justification");
    });

    it("uploads nothing", () => {
        expect(
            qaAttachments(
                record({
                    scenarios: [],
                    skip: { reason: "no-end-user", justification: [{ file: "a", why: "b" }] },
                }),
            ),
        ).toEqual([]);
    });
});

describe("A partial QA skip says what was left out", () => {
    const partial = record({
        scenarios: [
            scenario({ id: "a" }),
            scenario({ id: "b" }),
            scenario({ id: "c" }),
            scenario({
                id: "rec",
                title: "Record the terminal flow",
                verdict: "skipped",
                evidence: [],
                missing: "A terminal recorder",
                reason: "None is configured on this machine",
            }),
        ],
    });

    it("One scenario needs a tool that is not configured: shows the three, the fourth as skipped naming the recorder, and the head counts one skipped", () => {
        const text = body(partial);
        expect(text).toContain("\n3 passed · 1 skipped\n");
        expect(rows(text).filter((row) => row.includes("skipped"))).toHaveLength(1);
        const heading = text.indexOf("### Skipped scenarios");
        expect(heading).toBeGreaterThan(text.indexOf("### Scenarios"));
        const skipped = text.slice(heading);
        expect(skipped).toContain("Record the terminal flow");
        expect(skipped).toContain("Missing: A terminal recorder");
        expect(skipped).toContain("Reason: None is configured on this machine");
        expect(text.slice(0, heading)).not.toContain("Record the terminal flow · ");
    });

    it("keeps skipped apart from not run", () => {
        const text = body(
            record({
                scenarios: [
                    scenario({ id: "n", verdict: "not run", evidence: [], reason: "r" }),
                    ...partial.scenarios.slice(3),
                ],
            }),
        );
        expect(text).toContain("\n1 skipped · 1 not run\n");
    });
});

describe("Attachments are uploaded with the comment (body)", () => {
    const run = record({
        scenarios: [
            scenario({
                id: "a",
                evidence: [
                    screenshot({ path: "evidence/one.png" }),
                    screenshot({ path: "evidence/two.png" }),
                    { kind: "video", path: "evidence/flow.mp4", caption: "Flow" },
                    { kind: "text", text: "t", missingTool: "x", caption: "Text" },
                    { kind: "withheld", description: "d", reason: "r", caption: "Hidden" },
                ],
            }),
            scenario({ id: "b", evidence: [screenshot({ path: "evidence/one.png" })] }),
        ],
    });

    it("Screenshot and video: the files the body expects attached are the two screenshots and the video, in order, each once", () => {
        expect(qaAttachments(run)).toEqual([
            { path: "evidence/one.png", scenario: "a", kind: "image" },
            { path: "evidence/two.png", scenario: "a", kind: "image" },
            { path: "evidence/flow.mp4", scenario: "a", kind: "video" },
        ]);
    });

    it("references every attachment by its relative path and no other file", () => {
        const text = body(run);
        for (const { path } of qaAttachments(run)) {
            expect(text).toContain(path);
        }
        expect(text).not.toMatch(/https?:\/\/\S*\.(?:png|mp4)/u);
    });
});

describe("Evidence shows synthetic data only (body)", () => {
    it("Capture withheld: the part holds the description and the reason in place of the image, and nothing is attached", () => {
        const value = record({
            scenarios: [
                scenario({
                    evidence: [
                        {
                            kind: "withheld",
                            description: "The account's e-mail address",
                            reason: "It is personal data",
                            caption: "The profile page",
                        },
                    ],
                }),
            ],
        });
        const text = part(body(value), "login");
        expect(text).toContain("It showed: The account's e-mail address");
        expect(text).toContain("Not shown because: It is personal data");
        expect(text).not.toContain("<img");
        expect(text).not.toContain("![");
        expect(qaAttachments(value)).toEqual([]);
    });
});

describe("A replay shows what changed since the QA", () => {
    const replayBody = (value: QaRecord) =>
        qaCommentBody({
            record: value,
            attempt: "linear:DOT-121:wrap-up:1",
            digest: DIGEST,
            emoji: "🎁",
            stage: "wrap-up",
        });

    it("Head of a replay: names wrap-up, the commit it ran on, the QA comment and the commit it tested, and counts two scenarios", () => {
        const text = replayBody(replayRecord());
        const lines = text.split("\n");
        expect(lines[1]).toBe("### 🎁 wrap-up QA replay · attempt 1");
        expect(lines[3]).toBe(`Replay ran on \`${REPLAY_HEAD}\``);
        expect(lines[5]).toBe(
            `Replays [the QA comment](${QA_COMMENT_URL}), which tested \`${COMMIT}\``,
        );
        expect(lines[7]).toBe("2 passed");
    });

    it("Commit that changed a scenario: its row and its part name it", () => {
        const text = replayBody(replayRecord());
        expect(rows(text)).toHaveLength(2);
        expect(cells(rows(text)[0] ?? "")[0]).toContain(`changed in \`${FIX}\``);
        expect(part(text, "s2")).toContain(`Behaviour changed in \`${FIX}\` since the QA.`);
        expect(part(text, "s5")).toContain(FIX);
    });

    it("A scenario of the QA plan that was not replayed is neither shown nor counted", () => {
        const text = replayBody(replayRecord({ scenarios: [replayScenario("s2")] }));
        expect(rows(text)).toHaveLength(1);
        expect(text).toContain("\n1 passed");
        expect(text).not.toContain("s5");
    });

    it("A QA comment's head is the same whatever its record carries", () => {
        const plain = body(record({ replays: replayRecord().replays }));
        expect(plain).toContain("### 🧪 QA · attempt 1");
        expect(plain).toContain("Commit tested");
        expect(plain).not.toContain("Replays [");
    });

    it("Replayed scenario fails: the comment shows it as failed, with its finding thread", () => {
        const failed = replayScenario("s2", {
            verdict: "failed",
            finding: { thread: "https://github.com/o/r/pull/7#discussion_r1" },
        });
        const text = replayBody(replayRecord({ scenarios: [failed] }));
        expect(cells(rows(text)[0] ?? "")[1]).toContain("❌ failed");
        expect(part(text, "s2")).toContain(
            "Finding thread: https://github.com/o/r/pull/7#discussion_r1",
        );
    });

    it("Failure fixed in the round: the failing capture is the before and the passing one the after, naming the fix", () => {
        const fixed = replayScenario("s2", {
            ranOn: [REPLAY_HEAD, "1a2b3c4"],
            finding: { fix: "1a2b3c4" },
            evidence: [
                screenshot({ path: "evidence/s2-before.png", commit: REPLAY_HEAD, role: "before" }),
                screenshot({ path: "evidence/s2-after.png", commit: "1a2b3c4", role: "after" }),
            ],
        });
        const text = replayBody(replayRecord({ scenarios: [fixed] }));
        expect(part(text, "s2")).toMatch(/\| before · `9f8e7d6`: .* \| after · `1a2b3c4`: .* \|/u);
        expect(part(text, "s2")).toContain("Fixed in `1a2b3c4`.");
    });
});
