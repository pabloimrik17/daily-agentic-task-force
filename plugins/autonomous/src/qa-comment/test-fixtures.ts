import { mkdirSync, readFileSync, truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { ExecResult } from "../exec.ts";
import type { OwnerPlan, PullRequestComment, PullRequests } from "../pull-request/port.ts";
import { QA_EVIDENCE_DIR, QA_FILE } from "./receipt.ts";
import type { QaEvidence, QaRecord, QaScenario } from "./record.ts";
import { QA_SCHEMA } from "./record.ts";

export const QA_ATTEMPT = "linear:DOT-187:qa:1";

export const DIGEST = "a".repeat(64);

export const COMMIT = "abc1234";

export const BASE = "0123abc";

export const FIX = "def5678";

export const HOME = "/Users/someone";

// A replay: it ran on REPLAY_HEAD, after FIX changed the behaviour of its scenarios, and replays
// the QA comment that tested COMMIT.
export const REPLAY_HEAD = "9f8e7d6";

export const QA_COMMENT_URL = "https://github.com/o/r/pull/7#issuecomment-1";

export function screenshot(overrides: Partial<QaEvidence> = {}): QaEvidence {
    return {
        kind: "image",
        path: "evidence/login-after.png",
        caption: "The dashboard after signing in",
        ...overrides,
    } as QaEvidence;
}

export function scenario(overrides: Partial<QaScenario> = {}): QaScenario {
    return {
        id: "login",
        title: "Sign in with a valid account",
        source: "acceptance criterion 2",
        steps: ["Open the sign-in page", "Enter the account and submit"],
        expected: "The dashboard shows",
        verdict: "passed",
        ranOn: [COMMIT],
        evidence: [screenshot({ commit: COMMIT, role: "after" })],
        mocks: [],
        ...overrides,
    };
}

// A flaky scenario: its run on the head failed, and all three repeats of the reproduction passed.
export function flakyScenario(overrides: Partial<QaScenario> = {}): QaScenario {
    return scenario({
        id: "greet-long",
        title: "Greet a 200-character name",
        verdict: "flaky",
        evidence: [
            screenshot({
                path: "evidence/greet-long-failing.png",
                caption: "The greeting lost 10 characters of the name",
                commit: COMMIT,
                role: "after",
                failing: true,
            }),
            screenshot({
                path: "evidence/greet-long-repeat.png",
                caption: "A repeat greets the whole name",
                commit: COMMIT,
                role: "after",
            }),
        ],
        repeats: { runs: 3, failed: 0 },
        finding: { followUp: "Find why the greeting cuts a long name now and then" },
        ...overrides,
    });
}

export function qaRecord(overrides: Partial<QaRecord> = {}): QaRecord {
    return {
        schema: QA_SCHEMA,
        commit: COMMIT,
        base: BASE,
        scenarios: [scenario()],
        ...overrides,
    };
}

// A replayed scenario: it ran on the replay's head, which FIX led to, and names FIX.
export function replayScenario(id: string, overrides: Partial<QaScenario> = {}): QaScenario {
    return scenario({
        id,
        title: `Replayed scenario ${id}`,
        ranOn: [REPLAY_HEAD],
        evidence: [screenshot({ path: `evidence/${id}.png`, commit: REPLAY_HEAD, role: "after" })],
        changedBy: [FIX],
        ...overrides,
    });
}

export function replayRecord(overrides: Partial<QaRecord> = {}): QaRecord {
    return qaRecord({
        commit: REPLAY_HEAD,
        scenarios: [replayScenario("s2"), replayScenario("s5")],
        replays: { comment: QA_COMMENT_URL, commit: COMMIT },
        ...overrides,
    });
}

export const REPLAY_FILES = { "evidence/s2.png": 1000, "evidence/s5.png": 2000 };

export const FILE = "/state/attempts/x/qa.json";

export const PR_URL = "https://github.com/o/r/pull/7";

// Where the fake gh puts the n-th attachment of a comment: the prefix, then n.
export const ASSET = "https://github.com/user-attachments/assets/";

// A comment of the pull request's conversation, by default one the runner posted as the owner.
export const conversationComment = (
    body: string,
    change: Partial<PullRequestComment> = {},
): PullRequestComment => {
    const url = `${PR_URL}#issuecomment-1`;
    return { url, body, author: "me", association: "OWNER", isOwn: false, ...change };
};

export interface PortScript {
    pullRequest?: boolean; // false: the branch has no open pull request
    comments?: PullRequestComment[]; // already on the pull request
    gh?: string | null; // the error of checkAttach; null: a recent gh
    plan?: string | null;
    ownerError?: string; // ownerPlan fails with it
    recordsError?: string; // every commentRecords fails with it
    postError?: string; // commentAttached fails with it
    keepReference?: number; // gh leaves the reference of this attachment (by index) as it was
    lost?: boolean; // the comment never shows on read-back
    postsAs?: Partial<PullRequestComment>; // who GitHub says wrote what the port posts
}

// What gh 2.100.0 does to the body for one attached file: a Markdown image naming it, bare (when the
// path holds no whitespace, which ends a bare destination) or in angle brackets, points at the
// asset, and a video's image alone in its paragraph becomes the bare asset URL. Anything else,
// raw HTML included, keeps its path.
function attach(body: string, path: string, url: string): string {
    const targets = [`](<${path}>)`, ...(/\s/u.test(path) ? [] : [`](${path})`])];
    const lines = body.split("\n");
    const isVideoOnItsOwnLine = (line: string, index: number) =>
        /\.(?:mp4|mov|webm)$/u.test(path) &&
        line.startsWith("![") &&
        targets.some((target) => line.endsWith(target)) &&
        (lines[index - 1] ?? "") === "" &&
        (lines[index + 1] ?? "") === "";
    const played = lines
        .map((line, index) => (isVideoOnItsOwnLine(line, index) ? url : line))
        .join("\n");
    return targets.reduce((text, target) => text.replaceAll(target, `](${url})`), played);
}

// A pull request whose `gh pr comment --attach` rewrites each attachment's reference in the body
// to an uploaded asset, as gh does.
export function fakeQaPort(log: string[], script: PortScript): PullRequests {
    const comments = structuredClone(script.comments ?? []);
    const ok = async <T>(name: string, value: T) => {
        log.push(name);
        return Promise.resolve({ ok: true as const, value });
    };
    // The call fails with the error when one is given.
    const okUnless = async <T>(name: string, error: string | undefined, value: () => T) => {
        if (error === undefined) {
            return ok(name, value());
        }
        log.push(name);
        return Promise.resolve({ ok: false as const, error });
    };
    const owner: OwnerPlan = { owner: "o", plan: script.plan === undefined ? "pro" : script.plan };
    const methods: Partial<PullRequests> = {
        find: async () =>
            ok(
                "find",
                script.pullRequest === false ? null : { number: 7, url: PR_URL, title: "t" },
            ),
        checkAttach: async () => {
            log.push("checkAttach");
            return Promise.resolve(
                script.gh === undefined || script.gh === null
                    ? { ok: true as const, value: undefined }
                    : { ok: false as const, error: script.gh },
            );
        },
        ownerPlan: async () => okUnless("ownerPlan", script.ownerError, () => owner),
        commentRecords: async () =>
            okUnless("commentRecords", script.recordsError, () => structuredClone(comments)),
        commentAttached: async (_number, file, attachments) => {
            log.push(`commentAttached ${attachments.length}`);
            if (script.postError !== undefined) {
                return Promise.resolve({ ok: false as const, error: script.postError });
            }
            let body = readFileSync(file, "utf8");
            for (const [index, attachment] of attachments.entries()) {
                if (index !== script.keepReference) {
                    body = attach(body, attachment, `${ASSET}${index + 1}`);
                }
            }
            if (script.lost !== true) {
                const url = `${PR_URL}#issuecomment-${comments.length + 1}`;
                comments.push(conversationComment(body, { url, ...script.postsAs }));
            }
            return Promise.resolve({ ok: true as const, value: undefined });
        },
    };
    // Any other method is absent: a call the mode must not make throws.
    return methods as PullRequests;
}

// A workspace whose branch is pushed, unless `ahead` says how many commits its remote lacks.
export function pushedGit(calls: string[], ahead = 0) {
    return async (args: string[]): Promise<ExecResult> => {
        calls.push(args[2] ?? "");
        const answers: Record<string, string> = {
            fetch: "",
            "rev-parse": "0ddba11\n",
            "rev-list": `${ahead}\n`,
            log: "f00dfee\n",
        };
        const stdout = answers[args[2] ?? ""];
        return Promise.resolve(
            stdout === undefined
                ? { ok: false, error: `git ${args[2]} was not expected` }
                : { ok: true, stdout },
        );
    };
}

export const THREE = qaRecord({
    scenarios: [
        scenario({
            id: "login",
            ranOn: [BASE, COMMIT],
            evidence: [
                screenshot({ path: "evidence/login-before.png", commit: BASE, role: "before" }),
                screenshot({ path: "evidence/login-after.png", commit: COMMIT, role: "after" }),
                { kind: "video", path: "evidence/login.mp4", caption: "The whole flow" },
            ],
        }),
    ],
});

export const THREE_FILES = {
    "evidence/login-before.png": 1000,
    "evidence/login-after.png": 2000,
    "evidence/login.mp4": 3000,
};

// Writes qa.json (as given when a string; none when null) and each evidence file at its size in
// bytes, sparse. Returns the bytes of qa.json.
export function writeQaFiles(
    dir: string,
    qa: QaRecord | string | null,
    files: Readonly<Record<string, number>>,
): string | null {
    const bytes = qa === null || typeof qa === "string" ? qa : JSON.stringify(qa);
    if (bytes !== null) {
        writeFileSync(join(dir, QA_FILE), bytes);
    }
    mkdirSync(join(dir, QA_EVIDENCE_DIR), { recursive: true });
    for (const [path, size] of Object.entries(files)) {
        writeFileSync(join(dir, path), "");
        truncateSync(join(dir, path), size);
    }
    return bytes;
}
