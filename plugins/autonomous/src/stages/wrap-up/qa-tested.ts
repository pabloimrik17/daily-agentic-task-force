// What the replay of QA scenarios starts from: the last QA comment of the pull request, the QA's
// or an earlier replay's, the commit it tested, and the branch's commits after that commit.

import { parseAttemptId } from "../../attempts/record.ts";
import type { PullRequestComment } from "../../pull-request/port.ts";
import { parseQaMarker } from "../../qa-comment/marker.ts";
import { botOf } from "../../review-bots/identify.ts";
import type { ReviewBot } from "../../review-bots/types.ts";
import type { ReadResult, StageEnv } from "../stage.ts";

interface QaComment {
    comment: string; // its URL
    attempt: string; // the attempt its marker names
    skip: boolean; // the QA was a QA skip
    commit: string; // the commit it tested, as short as its head names it
}

export interface BranchCommit {
    commit: string; // full id
    subject: string;
}

export interface QaTested extends QaComment {
    plan?: QaComment; // the QA's own comment, whose scenarios are the plan, when the start is a replay
    after: BranchCommit[]; // the branch's commits after the tested one, oldest first
}

const QA_STAGES: ReadonlySet<string> = new Set(["qa", "wrap-up"]);
const PLAN_STAGES: ReadonlySet<string> = new Set(["qa"]);

// The head qa-comment/format.ts writes: "Commit tested" for a QA, "Replay ran on" for a replay,
// each the commit its record tested, and the title of a QA skip.
const TESTED = /^(?:Commit tested|Replay ran on) `([0-9a-f]{7,40})`/mu;
const SKIP_TITLE = /^### .* QA skip · attempt /mu;

function qaComment(
    found: PullRequestComment,
    stages: ReadonlySet<string>,
    isBot: (login: string) => boolean,
): QaComment | null {
    const { url, body } = found;
    const marker = parseQaMarker(found, isBot);
    const stage = parseAttemptId(marker?.attempt ?? "")?.stage;
    const commit = TESTED.exec(body)?.[1];
    return marker === null || stage === undefined || !stages.has(stage) || commit === undefined
        ? null
        : { comment: url, attempt: marker.attempt, skip: SKIP_TITLE.test(body), commit };
}

function lastQaComment(
    comments: readonly PullRequestComment[],
    stages: ReadonlySet<string>,
    isBot: (login: string) => boolean,
): QaComment | null {
    for (const found of comments.toReversed()) {
        const qa = qaComment(found, stages, isBot);
        if (qa !== null) {
            return qa;
        }
    }
    return null;
}

function commitsOf(log: string): BranchCommit[] {
    return log
        .split("\n")
        .filter((line) => line !== "")
        .map((line) => {
            const [commit = "", ...subject] = line.split("\t");
            return { commit, subject: subject.join("\t") };
        });
}

const unreadable = (error: string): ReadResult<never> => ({ ok: false, error, unreadable: true });

// Null when the pull request holds no QA comment whose marker counts. The branch is read as
// `origin/<branch>`, which the change's read fetched; a merge of the default branch brings its
// commits in.
export async function readQaTested(
    { repository, branch, readers }: StageEnv,
    number: number,
    bots: readonly ReviewBot[],
): Promise<ReadResult<QaTested | null>> {
    const comments = await readers.pullRequests.commentRecords(number);
    if (!comments.ok) {
        return unreadable(`cannot read the comments of pull request #${number}: ${comments.error}`);
    }
    const isBot = (login: string): boolean => botOf(login, bots) !== null;
    const last = lastQaComment(comments.value, QA_STAGES, isBot);
    if (last === null) {
        return { ok: true, value: null };
    }
    // An earlier replay holds only the scenarios it replayed, so the plan stays the QA's own.
    const plan =
        parseAttemptId(last.attempt)?.stage === "qa"
            ? undefined
            : (lastQaComment(comments.value, PLAN_STAGES, isBot) ?? undefined);
    const range = `${last.commit}..origin/${branch}`;
    const log = await readers.git([
        "-C",
        repository,
        "log",
        "--reverse",
        "--format=%H%x09%s",
        range,
    ]);
    return log.ok
        ? { ok: true, value: { ...last, ...(plan && { plan }), after: commitsOf(log.stdout) } }
        : unreadable(`listing the commits of ${branch} after ${last.commit}: ${log.error}`);
}
