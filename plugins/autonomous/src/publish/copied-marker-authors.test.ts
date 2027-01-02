// Spec review-bots, "Whose hidden markers count": a stranger's copy of a stage's reply changes nothing
// that publish mode posts, resolves or dismisses.

import { rmSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import type { AttemptId } from "../attempts/record.ts";
import { attemptDir as attemptDirectory, writeRecord } from "../attempts/state.ts";
import {
    record as startedAttempt,
    tempState as temporaryState,
} from "../attempts/test-fixtures.ts";
import type { Exec } from "../exec.ts";
import { config } from "../label-triage/test-fixtures.ts";
import type { PullRequests, Review, ReviewThread, ThreadComment } from "../pull-request/port.ts";
import type { Result } from "../result.ts";
import type { ReviewBot } from "../review-bots/types.ts";
import type { StageId } from "../stages/stage.ts";
import { decisionReply, firstComment, stateReply } from "./format.ts";
import { outcomeOf, type Published } from "./outcome.ts";
import { runPublish } from "./publish.ts";
import { FINDINGS_FILE } from "./receipt.ts";
import type { FindingEntry, RecordEntry } from "./record.ts";
import type { PublishReport } from "./report.ts";
import { carried, decided, DIFF, finding, recordText, REVIEWED_CHANGE } from "./test-fixtures.ts";

const FIRST = "linear:DOT-121:external-review:1" as AttemptId;
const SECOND = "linear:DOT-121:external-review:2" as AttemptId;
const WRAP_UP = "linear:DOT-121:wrap-up:1" as AttemptId;
const SECOND_WRAP_UP = "linear:DOT-121:wrap-up:2" as AttemptId;
const PR_URL = "https://github.com/owner/repo/pull/7";

const GREPTILE: ReviewBot = {
    id: "greptile",
    login: "greptile-apps[bot]",
    check: "Greptile Review",
    mention: "@greptileai",
};
const BOT = { author: "greptile-apps[bot]", association: "NONE" };
const STRANGER = { author: "mallory", association: "NONE" };
const RUNNER = { author: "me", association: "OWNER" };
const PERSON = { author: "reviewer", association: "MEMBER" };

type Said = [who: { author: string; association: string }, body: string];

const comment = (index: number, [who, body]: Said): ThreadComment => ({
    id: `G1-c${index}`,
    body,
    url: `${PR_URL}#discussion-G1-${index}`,
    isOwn: false,
    createdAt: "2026-11-25T09:00:00Z",
    ...who,
});

const thread = (...said: Said[]): ReviewThread => ({
    id: "G1",
    path: "src/retry.ts",
    subjectType: "LINE",
    line: 12,
    startLine: null,
    side: "RIGHT",
    resolved: false,
    outdated: false,
    comments: said.map((item, index) => comment(index, item)),
});

const reported = (overrides: Partial<FindingEntry> = {}): FindingEntry =>
    finding({
        id: "g1",
        reporters: [{ reviewer: "greptile", ids: [] }],
        thread: "G1",
        ...overrides,
    });

const FIXED = reported();
const REFUTED = reported({
    refutation: { outcome: "refuted", reproduction: null },
    publication: { state: "none" },
    reason: "The token is checked before the loop.",
});
const ASKED = decided({ id: "g1", thread: "G1" });

const outcome = (entry: RecordEntry): Published => {
    const made = outcomeOf(entry);
    if (made === null) {
        throw new Error(`${entry.id} posts nothing`);
    }
    return made;
};

const replyOf = (entry: RecordEntry): string => stateReply(FIRST, entry, outcome(entry));
const DECISION_REPLY = decisionReply(WRAP_UP, ASKED, outcome(ASKED));

const NO_PLANNOTATOR: Exec = async () => Promise.resolve({ ok: false, error: "none" });

interface Ran {
    report: PublishReport;
    posts: string[];
    thread: ReviewThread;
}

const states: string[] = [];
afterEach(() => {
    for (const state of states.splice(0)) {
        rmSync(state, { recursive: true, force: true });
    }
});

// Publish mode over one thread; a record with no entry marks a quiet round.
const publish = async (
    id: AttemptId,
    entries: readonly RecordEntry[],
    only: ReviewThread,
    reviews: Review[] = [],
): Promise<Ran> => {
    const state = temporaryState();
    states.push(state);
    const [stage = "", count = ""] = id.split(":").slice(2);
    await writeRecord(
        state,
        startedAttempt({
            id,
            task: { source: "linear", id: "DOT-121", title: "Fix the login" },
            stage: stage as StageId,
            attempt: Number(count),
        }),
    );
    const isQuiet = entries.length === 0;
    await writeFile(
        path.join(attemptDirectory(state, id), FINDINGS_FILE),
        recordText(entries, { attempt: id, ...(isQuiet && { quiet: true }) }),
    );
    const posts: string[] = [];
    const ok = async <T>(value: T): Promise<Result<T>> => Promise.resolve({ ok: true, value });
    const post = async (text: string): Promise<Result<void>> => {
        posts.push(text);
        return ok(undefined);
    };
    const port: Partial<PullRequests> = {
        defaultBranch: async () => ok("main"),
        find: async () => ok({ number: 7, url: PR_URL, title: "t" }),
        pendingReview: async () => ok(null),
        threads: async () => ok(structuredClone([only])),
        reviews: async () => ok(structuredClone(reviews)),
        reply: async (_id, body) => {
            only.comments.push(comment(only.comments.length, [RUNNER, body]));
            return post("reply");
        },
        resolve: async () => {
            only.resolved = true;
            return post("resolve");
        },
        dismiss: async (_number, _review, message) => {
            for (const review of reviews) {
                review.state = "DISMISSED";
            }
            return post(`dismiss ${message}`);
        },
    };
    const git: Record<string, string> = {
        fetch: "",
        "rev-parse": "0ddba11\n",
        "rev-list": "0\n",
        log: "f00dfee\n",
        "merge-base": "5ca1ab1e\n",
        "ls-tree": "",
    };
    const base = config();
    const external = { ...base.review.external, bots: [GREPTILE] };
    const report = await runPublish(
        id,
        {
            config: { ...base, review: { ...base.review, external } },
            state,
            pullRequests: () => port as PullRequests,
            git: async (args) => {
                const names = `openspec/changes/${REVIEWED_CHANGE}/proposal.md\n`;
                const diff = args.includes("--name-only") ? names : DIFF;
                const stdout = args[2] === "diff" ? diff : (git[args[2] ?? ""] ?? "");
                return Promise.resolve({ ok: true, stdout });
            },
            plannotatorIn: () => NO_PLANNOTATOR,
            walkthrough: async () => Promise.resolve({ outcome: "saved", digest: "0f" }),
            wait: async () => Promise.resolve(),
        },
        new Date("2026-11-25T10:00:00.000Z"),
    );
    return { report, posts, thread: only };
};

describe("runPublish: a stranger's copy of a stage's reply", () => {
    it("is not the answer this attempt posted: the thread still gains its reply", async () => {
        const made = thread([BOT, "It loops."], [STRANGER, replyOf(FIXED)]);
        const { report, posts } = await publish(FIRST, [FIXED], made);
        expect(report.outcome).toBe("advance");
        expect(posts).toEqual(["reply"]);
    });

    it.each([
        ["answer", replyOf(REFUTED)],
        ["decision", DECISION_REPLY],
    ])("is no earlier %s: the first answer still mentions the bot", async (_name, copied) => {
        const made = thread([BOT, "It loops."], [STRANGER, copied]);
        const { report, thread: after } = await publish(SECOND, [REFUTED], made);
        expect(report.outcome).toBe("advance");
        expect(after.comments.at(-1)?.body).toMatch(/^@greptileai\n/u);
    });

    it("is no decision a person replied to: publish mode posts nothing and names the reply", async () => {
        const made = thread(
            [BOT, "It loops."],
            [STRANGER, DECISION_REPLY],
            [PERSON, "dismiss covered by a test"],
        );
        const reply = made.comments[2]?.url ?? "";
        const entry = carried(
            { option: "dismiss", source: "reply", reply },
            { id: "g1", reporters: [{ reviewer: "greptile", ids: [] }], thread: "G1" },
        );
        const { report, posts } = await publish(SECOND_WRAP_UP, [entry], made);
        expect(report.outcome).toBe("not-evaluable");
        expect(report.reasons.join("\n")).toContain(`${reply} follows no decision in its thread`);
        expect(posts).toEqual([]);
    });

    it("is not counted as an answer in the message that dismisses a bot's request for changes", async () => {
        const made = thread(
            [BOT, "It loops."],
            [RUNNER, replyOf(FIXED)],
            [STRANGER, replyOf(REFUTED)],
        );
        const { report, posts } = await publish(SECOND, [], made, [
            {
                id: "R9",
                author: "greptile-apps[bot]",
                state: "CHANGES_REQUESTED",
                commit: "0ddba11",
                body: "Please fix the loop.",
                url: `${PR_URL}#pullrequestreview-R9`,
            },
        ]);
        expect(report.outcome).toBe("advance");
        expect(posts).toEqual(["resolve", "dismiss Addressed: 1 fixed, 0 answered"]);
    });

    it("does not make the thread a stage's: one a stranger started stays open when refuted", async () => {
        const copied = firstComment("linear:DOT-121:code-review:1", FIXED, outcome(FIXED));
        const made = thread([STRANGER, copied], [RUNNER, replyOf(REFUTED)]);
        const { report, posts } = await publish(SECOND, [], made);
        expect(report.outcome).toBe("advance");
        expect(posts).toEqual([]);
    });
});
