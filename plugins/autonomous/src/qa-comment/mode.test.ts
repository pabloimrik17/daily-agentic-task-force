import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { exitCodeFor } from "../report.ts";
import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { digestOf } from "../publish/receipt.ts";
import { startAttempt } from "../persist/test-fixtures.ts";
import { STAGES } from "../stages/registry.ts";
import type { Stage, StageId } from "../stages/stage.ts";
import { renderQaMarker } from "./marker.ts";
import { runQaComment } from "./mode.ts";
import { QA_FILE, QA_RECEIPT_FILE, QA_RECEIPT_SCHEMA, readQaReceipt } from "./receipt.ts";
import type { QaRecord } from "./record.ts";
import { renderQaCommentText } from "./report.ts";
import {
    ASSET,
    BASE,
    COMMIT,
    conversationComment,
    fakeQaPort,
    HOME,
    PR_URL,
    pushedGit,
    qaRecord as record,
    REPLAY_FILES,
    replayRecord,
    replayScenario,
    scenario,
    screenshot,
    THREE,
    THREE_FILES,
    writeQaFiles,
    type PortScript,
} from "./test-fixtures.ts";

const STARTED = new Date("2026-11-29T10:00:00.000Z");
const MEGABYTE = 1024 * 1024;

const STATES: string[] = [];
afterAll(() => {
    for (const dir of STATES) {
        rmSync(dir, { recursive: true, force: true });
    }
});

interface Setup extends PortScript {
    stage?: StageId;
    number?: number;
    status?: "started" | "completed";
    qa?: QaRecord | string | null; // null: no qa.json
    files?: Record<string, number>; // evidence files and their size in bytes
    ahead?: number;
}

async function setup(options: Setup = {}) {
    const state = temporaryState();
    STATES.push(state);
    const { id, dir } = await startAttempt(state, {
        stage: options.stage ?? "qa",
        number: options.number ?? 1,
        status: options.status ?? "started",
    });
    const qa = options.qa === undefined ? THREE : options.qa;
    const bytes = writeQaFiles(dir, qa, options.files ?? THREE_FILES);
    const log: string[] = [];
    const git: string[] = [];
    const port = fakeQaPort(log, options);
    const dependencies = {
        config: config(),
        state,
        pullRequests: () => port,
        git: pushedGit(git, options.ahead),
        home: HOME,
        wait: async () => Promise.resolve(),
    };
    const run = async () => runQaComment(id, dependencies, STARTED);
    return { id, dir, run, log, git, port, digest: bytes === null ? "" : digestOf(bytes) };
}

const posts = (log: readonly string[]) => log.filter((call) => call.startsWith("commentAttached"));

const lockOf = (dir: string) => join(dir, "qa-comment.lock");

const FORBIDDEN = new Set([
    "ready",
    "edit",
    "comment",
    "review",
    "reply",
    "resolve",
    "dismiss",
    "push",
]);

describe("QA comment mode", () => {
    it("QA comment published: publishes, reads back, writes the receipt and advances", async () => {
        const { run, log, dir } = await setup();
        const report = await run();
        expect(report).toMatchObject({
            outcome: "advance",
            write: "published",
            comment: `${PR_URL}#issuecomment-1`,
            commit: "abc1234",
            receipt: join(dir, QA_RECEIPT_FILE),
        });
        expect(posts(log)).toEqual(["commentAttached 3"]);
    });

    it("QA comment already published: posts nothing and the receipt is there", async () => {
        const { run, log, dir } = await setup();
        await run();
        rmSync(join(dir, QA_RECEIPT_FILE));
        const again = await run();
        expect(again).toMatchObject({ outcome: "advance", write: "existing", attachments: [] });
        expect(posts(log)).toHaveLength(1);
        expect(again.receipt).toBe(join(dir, QA_RECEIPT_FILE));
    });
});

describe("QA comment mode: one publication per attempt at a time", () => {
    it("posts nothing while another publication holds the attempt's lock", async () => {
        const { run, log, dir } = await setup();
        writeFileSync(lockOf(dir), JSON.stringify({ pid: process.pid, startedAt: "t" }));
        const report = await run();
        expect(report).toMatchObject({ outcome: "not-evaluable", write: "none", receipt: null });
        expect(report.reasons).toEqual([
            `another QA comment holds ${lockOf(dir)} (pid ${process.pid}, started t)`,
        ]);
        expect(log).toEqual(["find"]);
        expect(existsSync(lockOf(dir))).toBe(true);
        expect(await readQaReceipt(dir)).toEqual({ ok: true, value: null });
    });

    it("releases the lock when it ends, published or failed", async () => {
        const published = await setup();
        expect((await published.run()).outcome).toBe("advance");
        expect(existsSync(lockOf(published.dir))).toBe(false);

        const failed = await setup({ postError: "gh pr comment failed" });
        expect((await failed.run()).reasons).toEqual(["gh pr comment failed"]);
        expect(existsSync(lockOf(failed.dir))).toBe(false);
    });
});

describe("QA comment preconditions", () => {
    it("Code review attempt: nothing uploaded or posted, the reason names the stage", async () => {
        const { run, log } = await setup({ stage: "code-review" });
        const report = await run();
        expect(report.outcome).toBe("not-evaluable");
        expect(report.reasons.join("\n")).toContain("belongs to the code-review stage");
        expect(log).toEqual([]);
    });

    it("Completed attempt: nothing uploaded or posted", async () => {
        const { run, log, id } = await setup({ status: "completed" });
        const report = await run();
        expect(report.reasons).toEqual([`attempt ${id} is completed, not open`]);
        expect(log).toEqual([]);
    });

    it("Record missing: nothing uploaded or posted, the report names the file", async () => {
        const { run, log, dir } = await setup({ qa: null });
        const report = await run();
        expect(report.reasons).toEqual([`${join(dir, QA_FILE)} is missing`]);
        expect(log).toEqual([]);
    });

    it("No pull request: nothing uploaded or posted, the report says there is none", async () => {
        const { run, log } = await setup({ pullRequest: false });
        const report = await run();
        expect(report.reasons.join("\n")).toContain("no open pull request for branch");
        expect(log).toEqual(["find"]);
    });

    it("Fix not pushed: nothing uploaded or posted, the report names the unpushed commit", async () => {
        const { run, log } = await setup({ ahead: 1 });
        const report = await run();
        expect(report.reasons.join("\n")).toContain("f00dfee");
        expect(posts(log)).toEqual([]);
        expect(log).not.toContain("commentRecords");
    });
});

describe("QA comment report", () => {
    it("names the commit tested, the comment, the attachments and the receipt in text", async () => {
        const { run, dir } = await setup();
        const text = renderQaCommentText(await run());
        expect(text).toContain("autonomous qa-comment");
        expect(text).toContain("commit tested: abc1234");
        expect(text).toContain(`comment: published ${PR_URL}#issuecomment-1`);
        expect(text).toContain("  - evidence/login.mp4");
        expect(text).toContain(`receipt: ${join(dir, QA_RECEIPT_FILE)}`);
    });

    it("Refused attempt: a verify attempt's report names the stage, no comment and no receipt", async () => {
        const { run } = await setup({ stage: "verify" });
        const report = await run();
        expect(report.reasons.join("\n")).toContain("verify stage");
        expect(report).toMatchObject({ comment: null, receipt: null });
    });
});

describe("One QA comment per attempt", () => {
    it("Comment published: the pull request gains one comment holding the QA comment", async () => {
        const { run, port, id } = await setup();
        await run();
        const listed = await port.commentRecords(7);
        const bodies = listed.ok ? listed.value.map(({ body }) => body) : [];
        expect(bodies).toHaveLength(1);
        expect(bodies[0]).toMatch(new RegExp(`^<!-- autonomous:qa v1 attempt=${id} `, "u"));
    });

    it("Attempt of another stage: nothing posted and the report names the stage", async () => {
        const { run, log } = await setup({ stage: "external-review" });
        expect((await run()).reasons.join("\n")).toContain("external-review stage");
        expect(posts(log)).toEqual([]);
    });
});

describe("Attachments are uploaded with the comment", () => {
    it("Screenshot and video: one command attaches the three files, the references point at the assets", async () => {
        const { run, log, port, dir } = await setup();
        const report = await run();
        expect(posts(log)).toEqual(["commentAttached 3"]);
        expect(report.attachments).toEqual(Object.keys(THREE_FILES));
        const listed = await port.commentRecords(7);
        const body = listed.ok ? (listed.value[0]?.body ?? "") : "";
        expect(body).toContain(`${ASSET}1`);
        expect(body.split("\n")).toContain(`${ASSET}3`); // the video, a bare URL GitHub plays
        expect(body).not.toContain("evidence/");
        expect(body).not.toContain(dir);
    });

    it("attaches a file whose path holds a space and parentheses, referenced in angle brackets", async () => {
        const path = "evidence/login after (1).png";
        const { run, log, port } = await setup({
            qa: record({
                scenarios: [
                    scenario({ evidence: [screenshot({ path, commit: COMMIT, role: "after" })] }),
                ],
            }),
            files: { [path]: 10 },
        });
        const report = await run();
        expect(report).toMatchObject({ outcome: "advance", attachments: [path] });
        expect(posts(log)).toEqual(["commentAttached 1"]);
        const listed = await port.commentRecords(7);
        const body = listed.ok ? (listed.value[0]?.body ?? "") : "";
        expect(body).toContain(`](${ASSET}1)`);
        expect(body).not.toContain("login after");
    });

    it("Nothing committed: the mode runs no git command that writes", async () => {
        const { run, git } = await setup();
        await run();
        expect([...new Set(git)].sort()).toEqual(["fetch", "rev-list", "rev-parse"]);
    });

    it("Old gh: nothing posted, the report names the version it needs", async () => {
        const error = "gh 2.80.0 cannot attach files to a comment: gh 2.99.0 or newer is needed";
        const { run, log } = await setup({ gh: error });
        const report = await run();
        expect(report.reasons).toEqual([error]);
        expect(posts(log)).toEqual([]);
    });
});

describe("Attachment limits are checked before upload", () => {
    const gif = record({
        scenarios: [
            scenario({
                evidence: [
                    {
                        kind: "gif",
                        path: "evidence/flow.gif",
                        caption: "The flow",
                        commit: COMMIT,
                        role: "after",
                    },
                ],
            }),
        ],
    });

    it("GIF too large: nothing uploaded, the report names the file, 14 MB and 10 MB", async () => {
        const { run, log } = await setup({
            qa: gif,
            files: { "evidence/flow.gif": 14 * MEGABYTE },
        });
        const report = await run();
        expect(report.outcome).toBe("not-evaluable");
        expect(report.reasons.join("\n")).toMatch(/evidence\/flow\.gif.*14 MB.*10 MB/u);
        expect(posts(log)).toEqual([]);
    });

    it("Video on a Free plan: nothing posted, the report names the file and 10 MB", async () => {
        const { run, log } = await setup({
            plan: "free",
            files: { ...THREE_FILES, "evidence/login.mp4": 25 * MEGABYTE },
        });
        const report = await run();
        expect(report.reasons.join("\n")).toMatch(/evidence\/login\.mp4.*25 MB.*10 MB/u);
        expect(posts(log)).toEqual([]);
    });

    it("Unknown plan: a video is held to 10 MB and the report says so", async () => {
        const { run } = await setup({
            plan: null,
            files: { ...THREE_FILES, "evidence/login.mp4": 25 * MEGABYTE },
        });
        const report = await run();
        expect(report.reasons.join("\n")).toContain("10 MB");
        expect(report.notes.join("\n")).toContain("does not show the plan of o");
    });

    it("A video within a paid plan's limit is published", async () => {
        const { run } = await setup({
            files: { ...THREE_FILES, "evidence/login.mp4": 25 * MEGABYTE },
        });
        expect((await run()).outcome).toBe("advance");
    });

    it("Several files over the limit: the report names both", async () => {
        const { run } = await setup({
            files: {
                ...THREE_FILES,
                "evidence/login-before.png": 11 * MEGABYTE,
                "evidence/login-after.png": 12 * MEGABYTE,
            },
        });
        const reasons = (await run()).reasons.join("\n");
        expect(reasons).toContain("evidence/login-before.png");
        expect(reasons).toContain("evidence/login-after.png");
    });
});

describe("An invalid record publishes nothing", () => {
    it("Evidence file missing: names the scenario and the file", async () => {
        const { run, log } = await setup({ files: {} });
        const reasons = (await run()).reasons.join("\n");
        expect(reasons).toContain("evidence/login-after.png (scenario login) does not exist");
        expect(posts(log)).toEqual([]);
    });

    it("Verdict without evidence: says it counts as not run", async () => {
        const { run, log } = await setup({
            qa: record({ scenarios: [scenario({ evidence: [] })] }),
        });
        expect((await run()).reasons.join("\n")).toContain("counts as not run");
        expect(log).toEqual([]);
    });

    it("File outside the evidence directory: names the file and the rule", async () => {
        const outside = record({
            scenarios: [scenario({ evidence: [screenshot({ path: "src/shot.png" })] })],
        });
        const { run, log } = await setup({ qa: outside });
        const reasons = (await run()).reasons.join("\n");
        expect(reasons).toContain('"src/shot.png" is outside the evidence directory');
        expect(log).toEqual([]);
    });
});

describe("A scenario's captures match the commits it ran on", () => {
    it("Base run without a before: nothing posted, the report names the scenario and the missing before", async () => {
        const composed = record({
            scenarios: [
                scenario({
                    ranOn: [BASE, COMMIT],
                    evidence: [
                        screenshot({
                            path: "evidence/login-compare.png",
                            commit: COMMIT,
                            role: "after",
                        }),
                    ],
                }),
            ],
        });
        const { run, log } = await setup({
            qa: composed,
            files: { "evidence/login-compare.png": 10 },
        });
        const report = await run();
        expect(report.outcome).toBe("not-evaluable");
        expect(report.reasons.join("\n")).toContain(
            `$.scenarios[login].ranOn names the base ${BASE}, but no capture with the role "before" was taken on it`,
        );
        expect(log).toEqual([]);
    });
});

describe("Evidence shows synthetic data only", () => {
    it("Capture withheld: the file is not uploaded", async () => {
        const withheld = record({
            scenarios: [
                scenario({
                    evidence: [
                        screenshot({ commit: COMMIT, role: "after" }),
                        {
                            kind: "withheld",
                            caption: "The profile",
                            description: "The profile page with the account's e-mail address",
                            reason: "It shows personal data",
                        },
                    ],
                }),
            ],
        });
        const { run, log } = await setup({
            qa: withheld,
            files: { "evidence/login-after.png": 10 },
        });
        const report = await run();
        expect(report.outcome).toBe("advance");
        expect(report.attachments).toEqual(["evidence/login-after.png"]);
        expect(posts(log)).toEqual(["commentAttached 1"]);
    });

    it("Home directory in a transcript: nothing posted, the report names the scenario and the rule", async () => {
        const transcript = record({
            scenarios: [
                scenario({
                    id: "cli",
                    evidence: [
                        {
                            kind: "text",
                            caption: "The command's output",
                            text: `Wrote ${HOME}/project/out.txt`,
                            missingTool: "a terminal recorder",
                            commit: COMMIT,
                            role: "after",
                        },
                    ],
                }),
            ],
        });
        const { run, log } = await setup({ qa: transcript, files: {} });
        const reasons = (await run()).reasons.join("\n");
        expect(reasons).toContain("scenario cli holds the home directory of this machine");
        expect(posts(log)).toEqual([]);
    });

    it("Withheld capture with no description: nothing posted, the report names the field", async () => {
        const text = JSON.stringify(
            record({
                scenarios: [
                    scenario({
                        evidence: [
                            screenshot(),
                            {
                                kind: "withheld",
                                caption: "Profile",
                                reason: "Personal data",
                            } as never,
                        ],
                    }),
                ],
            }),
        );
        const { run, log } = await setup({ qa: text });
        expect((await run()).reasons.join("\n")).toContain("evidence[1].description");
        expect(log).toEqual([]);
    });
});

describe("Publishing the QA comment is idempotent", () => {
    it("Mode run twice: the second run uploads and posts nothing and advances", async () => {
        const { run, log } = await setup();
        await run();
        const second = await run();
        expect(second).toMatchObject({ outcome: "advance", write: "existing" });
        expect(posts(log)).toHaveLength(1);
    });

    it("Run cut short: the next run finds the comment by its marker, posts nothing, writes the receipt", async () => {
        const { run, log, dir, id, digest } = await setup();
        await run();
        rmSync(join(dir, QA_RECEIPT_FILE));
        await run();
        const receipt = await readQaReceipt(dir);
        expect(receipt).toEqual({
            ok: true,
            value: {
                schema: QA_RECEIPT_SCHEMA,
                attempt: id,
                pullRequest: { number: 7, url: PR_URL },
                comment: `${PR_URL}#issuecomment-1`,
                recordDigest: digest,
                publishedAt: STARTED.toISOString(),
            },
        });
        expect(posts(log)).toHaveLength(1);
    });

    it("Record changed after publishing: no comment added or edited, no receipt for the new record", async () => {
        const { run, log, dir } = await setup();
        await run();
        const before = readFileSync(join(dir, QA_RECEIPT_FILE), "utf8");
        writeFileSync(join(dir, QA_FILE), JSON.stringify({ ...THREE, commit: "def5678" }));
        const again = await run();
        expect(again.outcome).toBe("not-evaluable");
        expect(again.reasons.join("\n")).toContain("shows another qa.json than the current one");
        expect(posts(log)).toHaveLength(1);
        expect(readFileSync(join(dir, QA_RECEIPT_FILE), "utf8")).toBe(before);
    });

    it("Comment of an earlier attempt: a new comment is published, the earlier one left as it is", async () => {
        const earlier = conversationComment(
            `${renderQaMarker({ attempt: "linear:DOT-121:qa:1", digest: "b".repeat(64) })}\nold`,
        );
        const { run, log, port } = await setup({ number: 2, comments: [earlier] });
        const report = await run();
        expect(report).toMatchObject({ outcome: "advance", comment: `${PR_URL}#issuecomment-2` });
        const listed = await port.commentRecords(7);
        expect(listed.ok ? listed.value[0] : null).toEqual(earlier);
        expect(posts(log)).toHaveLength(1);
    });
});

describe("The QA comment is read back and leaves a receipt", () => {
    it("Receipt written: names the pull request, the comment's URL and the record's digest", async () => {
        const { run, dir, digest } = await setup();
        await run();
        const receipt = await readQaReceipt(dir);
        expect(receipt.ok ? receipt.value : null).toMatchObject({
            pullRequest: { number: 7, url: PR_URL },
            comment: `${PR_URL}#issuecomment-1`,
            recordDigest: digest,
        });
    });

    it("Comment not found on read-back: no receipt, not evaluable", async () => {
        const { run, dir } = await setup({ lost: true });
        const report = await run();
        expect(report.outcome).toBe("not-evaluable");
        expect(report.reasons.join("\n")).toContain("was found when read back");
        expect(await readQaReceipt(dir)).toEqual({ ok: true, value: null });
    });

    it("Receipt of a QA skip: the short comment uploads nothing and leaves a receipt", async () => {
        const skip = record({
            scenarios: [],
            skip: {
                reason: "no-end-user",
                justification: [{ file: "README.md", why: "Documentation only" }],
            },
        });
        const { run, log, dir } = await setup({ qa: skip, files: {} });
        const report = await run();
        expect(report).toMatchObject({ outcome: "advance", attachments: [] });
        expect(posts(log)).toEqual(["commentAttached 0"]);
        expect((await readQaReceipt(dir)).ok).toBe(true);
    });
});

describe("A failed upload is reported", () => {
    it("Upload refused: the report names the failed command, no receipt", async () => {
        const error = "gh pr comment 7 --body-file x --attach a.png: HTTP 403: token cannot upload";
        const { run, dir } = await setup({ postError: error });
        const report = await run();
        expect(report).toMatchObject({ outcome: "not-evaluable", write: "none", receipt: null });
        expect(report.reasons).toEqual([error]);
        expect(await readQaReceipt(dir)).toEqual({ ok: true, value: null });
    });

    it("Comments not listed: nothing uploaded or posted, the report names the failure, no receipt", async () => {
        const error = "gh api repos/o/r/issues/7/comments: HTTP 502";
        const { run, log, dir } = await setup({ recordsError: error });
        const report = await run();
        expect(report).toMatchObject({ outcome: "not-evaluable", write: "none", receipt: null });
        expect(report.reasons).toEqual([error]);
        expect(log).toEqual(["find", "commentRecords"]);
        expect(await readQaReceipt(dir)).toEqual({ ok: true, value: null });
    });

    it("Plan not read: nothing uploaded or posted, the report names the failure, no receipt", async () => {
        const error = "gh api users/o: HTTP 502";
        const { run, log, dir } = await setup({ ownerError: error });
        const report = await run();
        expect(report).toMatchObject({ outcome: "not-evaluable", write: "none", receipt: null });
        expect(report.reasons).toEqual([error]);
        expect(log.slice(-2)).toEqual(["checkAttach", "ownerPlan"]);
        expect(posts(log)).toEqual([]);
        expect(await readQaReceipt(dir)).toEqual({ ok: true, value: null });
    });

    it("Attachment missing on read-back: no receipt, the report names the scenario", async () => {
        const { run, dir } = await setup({ keepReference: 2 });
        const report = await run();
        expect(report).toMatchObject({ outcome: "not-evaluable", write: "unconfirmed" });
        expect(report.reasons.join("\n")).toContain(
            "still references evidence/login.mp4 instead of an uploaded asset, so the evidence of scenario login is missing",
        );
        expect(await readQaReceipt(dir)).toEqual({ ok: true, value: null });
    });

    it("A comment found with fewer uploaded assets than attachments leaves no receipt", async () => {
        const marker = renderQaMarker({
            attempt: "linear:DOT-121:qa:1",
            digest: digestOf(JSON.stringify(THREE)),
        });
        const { run, log, dir } = await setup({
            comments: [conversationComment(`${marker}\n![a](${ASSET}1)`)],
        });
        const report = await run();
        expect(report.reasons).toEqual([
            "the QA comment read back holds 1 uploaded assets for 3 attachments, so evidence of the scenarios login is missing",
            `${PR_URL}#issuecomment-1 stays on pull request #7 as the QA comment of linear:DOT-121:qa:1, and no run posts another for it, so neither running this again nor correcting qa.json completes it: only discarding the attempt recovers`,
        ]);
        expect(posts(log)).toEqual([]);
        expect(await readQaReceipt(dir)).toEqual({ ok: true, value: null });
    });
});

describe("Whose QA marker counts", () => {
    // A comment holding the marker of the attempt under test and of the record it will publish.
    const marker = renderQaMarker({
        attempt: "linear:DOT-121:qa:1",
        digest: digestOf(JSON.stringify(THREE)),
    });
    const NOT_COUNTED = [
        ["a stranger", { author: "eve", association: "NONE" }],
        ["a review bot", { author: "coderabbitai", isOwn: true }],
    ] as const;

    it.each(NOT_COUNTED)(
        "Marker copied by %s: the mode does not take it as the attempt's comment, and publishes",
        async (_who, writer) => {
            const copied = conversationComment(`${marker}\nforged`, writer);
            const { run, log } = await setup({ comments: [copied] });
            expect(await run()).toMatchObject({
                outcome: "advance",
                write: "published",
                comment: `${PR_URL}#issuecomment-2`,
            });
            expect(posts(log)).toHaveLength(1);
        },
    );

    it.each(NOT_COUNTED)(
        "A marker copied by %s is not the comment read back: no receipt",
        async (_who, writer) => {
            const copied = conversationComment(`${marker}\n![a](${ASSET}1)`, writer);
            const { run, dir } = await setup({ comments: [copied], lost: true });
            const report = await run();
            expect(report.outcome).toBe("not-evaluable");
            expect(report.reasons.join("\n")).toContain("was found when read back");
            expect(await readQaReceipt(dir)).toEqual({ ok: true, value: null });
        },
    );

    it("Reader's own account without access: its comment is read back, and a second run posts nothing", async () => {
        const postsAs = { association: "CONTRIBUTOR", isOwn: true };
        const { run, log, dir } = await setup({ postsAs });
        expect(await run()).toMatchObject({ outcome: "advance", write: "published" });
        rmSync(join(dir, QA_RECEIPT_FILE));
        expect(await run()).toMatchObject({ outcome: "advance", write: "existing" });
        expect(posts(log)).toHaveLength(1);
    });
});

describe("Publishing the QA comment leaves the pull request a draft", () => {
    it("Draft kept: no ready, edit, delete, review or other comment call", async () => {
        const { run, log } = await setup();
        await run();
        expect(log.filter((call) => FORBIDDEN.has(call))).toEqual([]);
        expect([...new Set(log)].sort()).toEqual([
            "checkAttach",
            "commentAttached 3",
            "commentRecords",
            "find",
            "ownerPlan",
        ]);
    });
});

// Until the wrap-up stage is registered, the comment's heading has no emoji to take from it.
describe("QA comment mode: wrap-up replays", () => {
    const WRAP = "linear:DOT-121:wrap-up:1";
    const registry = STAGES as Map<StageId, Stage>;
    let wasAdded = false;
    beforeAll(() => {
        if (registry.has("wrap-up")) {
            return;
        }

        registry.set("wrap-up", { ...registry.get("qa")!, id: "wrap-up", emoji: "🎁" });
        wasAdded = true;
    });
    afterAll(() => {
        if (wasAdded) {
            registry.delete("wrap-up");
        }
    });

    const replaying = async (options: Setup = {}) =>
        setup({ stage: "wrap-up", qa: replayRecord(), files: REPLAY_FILES, ...options });

    it("Replay published: one comment names the attempt, the receipt is in its directory and the pull request is left as it is", async () => {
        const { run, log, dir, id, port } = await replaying();
        const report = await run();
        expect(id).toBe(WRAP);
        expect(report).toMatchObject({
            outcome: "advance",
            write: "published",
            receipt: join(dir, QA_RECEIPT_FILE),
        });
        expect(posts(log)).toEqual(["commentAttached 2"]);
        expect(log.filter((call) => FORBIDDEN.has(call))).toEqual([]);
        const receipt = await readQaReceipt(dir);
        expect(receipt.ok ? receipt.value?.attempt : null).toBe(WRAP);
        const listed = await port.commentRecords(7);
        expect(listed.ok ? listed.value : []).toHaveLength(1);
        expect(listed.ok ? listed.value[0]?.body : "").toContain(`attempt=${WRAP} `);
        expect(listed.ok ? listed.value[0]?.body : "").toContain("### 🎁 wrap-up QA replay");
    });

    it("QA's comment kept: a new comment is published for the wrap-up attempt", async () => {
        const qa = conversationComment(
            `${renderQaMarker({ attempt: "linear:DOT-121:qa:2", digest: "b".repeat(64) })}\nold`,
        );
        const { run, log, port } = await replaying({ comments: [qa] });
        expect(await run()).toMatchObject({
            outcome: "advance",
            comment: `${PR_URL}#issuecomment-2`,
        });
        const listed = await port.commentRecords(7);
        expect(listed.ok ? listed.value[0] : null).toEqual(qa);
        expect(listed.ok ? listed.value[1]?.body : "").toContain(`attempt=${WRAP} `);
        expect(posts(log)).toHaveLength(1);
    });

    it("A replay record the QA's rules would accept is refused when it names no QA comment", async () => {
        const { run, log } = await replaying({ qa: THREE });
        const report = await run();
        expect(exitCodeFor(report.outcome)).toBe(3);
        expect(report.reasons.join("\n")).toContain("$.replays is required");
        expect(report.reasons.join("\n")).toContain("$.scenarios[login].changedBy");
        expect(log).toEqual([]);
    });

    it("Replayed scenario with no later commit: nothing is uploaded or posted, the report names the scenario and the field", async () => {
        const qa = replayRecord({
            scenarios: [replayScenario("s2", { changedBy: [] }), replayScenario("s5")],
        });
        const { run, log, dir } = await replaying({ qa });
        const report = await run();
        expect(exitCodeFor(report.outcome)).toBe(3);
        expect(report.reasons.join("\n")).toContain("$.scenarios[s2].changedBy");
        expect(log).toEqual([]);
        expect(await readQaReceipt(dir)).toEqual({ ok: true, value: null });
    });

    it("Replay with no scenario: nothing is posted and the report says a skipped replay publishes no QA comment", async () => {
        const { run, log } = await replaying({ qa: replayRecord({ scenarios: [] }) });
        const report = await run();
        expect(exitCodeFor(report.outcome)).toBe(3);
        expect(report.reasons.join("\n")).toContain("a skipped replay publishes no QA comment");
        expect(log).toEqual([]);
    });

    it("Replay that is a QA skip: nothing is posted, for the same reason", async () => {
        const skipped = replayRecord({
            scenarios: [],
            skip: { reason: "not-runnable-here", justification: [], missing: "a browser" },
        });
        const { run, log } = await replaying({ qa: skipped });
        const report = await run();
        expect(exitCodeFor(report.outcome)).toBe(3);
        expect(report.reasons.join("\n")).toContain("a skipped replay publishes no QA comment");
        expect(log).toEqual([]);
    });
});
