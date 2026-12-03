// What the replay of QA scenarios starts from (spec wrap-up-stage, "What the prerequisites read
// reaches the prompt"; design D4 of add-wrap-up-stage): the last QA comment of the pull request, the
// QA's or an earlier replay's, the commit it tested, and the branch's commits after that commit.

import { parseAttemptId } from "../../attempts/record.ts";
import type { PullRequestComment } from "../../pull-request/port.ts";
import { parseQaMarker } from "../../qa-comment/marker.ts";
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
    after: BranchCommit[]; // the branch's commits after the tested one, oldest first
}

// The stages whose attempts publish a QA comment.
const QA_STAGES: ReadonlySet<string> = new Set(["qa", "wrap-up"]);

// The head qa-comment/format.ts writes: "Commit tested" for a QA, "Replay ran on" for a replay,
// each the commit its record tested, and the title of a QA skip.
const TESTED = /^(?:Commit tested|Replay ran on) `([0-9a-f]{7,40})`/mu;
const SKIP_TITLE = /^### .* QA skip · attempt /mu;

function qaComment({ url, body }: PullRequestComment): QaComment | null {
    const marker = parseQaMarker(body);
    const stage = parseAttemptId(marker?.attempt ?? "")?.stage;
    const commit = TESTED.exec(body)?.[1];
    if (marker === null || stage === undefined || !QA_STAGES.has(stage) || commit === undefined) {
        return null;
    }
    return { comment: url, attempt: marker.attempt, skip: SKIP_TITLE.test(body), commit };
}

function lastQaComment(comments: readonly PullRequestComment[]): QaComment | null {
    for (const found of comments.toReversed()) {
        const qa = qaComment(found);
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

// Null when the pull request holds no QA comment. The branch is read as `origin/<branch>`, which
// the change's read fetched; a merge of the default branch brings its commits in.
export async function readQaTested(
    { repository, branch, readers }: StageEnv,
    number: number,
): Promise<ReadResult<QaTested | null>> {
    const comments = await readers.pullRequests.commentRecords(number);
    if (!comments.ok) {
        return unreadable(`cannot read the comments of pull request #${number}: ${comments.error}`);
    }
    const last = lastQaComment(comments.value);
    if (last === null) {
        return { ok: true, value: null };
    }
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
        ? { ok: true, value: { ...last, after: commitsOf(log.stdout) } }
        : unreadable(`listing the commits of ${branch} after ${last.commit}: ${log.error}`);
}
