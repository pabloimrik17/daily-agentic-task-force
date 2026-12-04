// The QA comment report (spec autonomous-run, "QA comment report").

import type { AttemptId } from "../attempts/record.ts";
import type { Source } from "../config.ts";

const QA_COMMENT_SCHEMA = "autonomous.qa-comment.v1";

interface QaCommentTask {
    source: Source;
    id: string;
    title: string;
}

interface QaCommentPullRequest {
    number: number;
    url: string;
}

// "existing": an earlier run published the comment for the same record, so this one posted none.
// "unconfirmed": the comment is on the pull request, but its read-back did not confirm it.
type CommentWrite = "published" | "existing" | "unconfirmed" | "none";

export interface QaCommentReport {
    schema: typeof QA_COMMENT_SCHEMA;
    startedAt: string;
    outcome: "advance" | "not-evaluable"; // advance exactly when the receipt is written or already there
    attempt: AttemptId;
    task: QaCommentTask | null;
    pullRequest: QaCommentPullRequest | null;
    comment: string | null; // the QA comment's URL
    write: CommentWrite;
    commit: string | null; // the commit tested, from qa.json
    attachments: string[]; // the evidence files this run uploaded, as qa.json names them
    // What the operator should know although the comment went through.
    notes: string[];
    reasons: string[];
    receipt: string | null;
    config?: { path: string; error: string };
}

export function blankQaComment(attempt: AttemptId, startedAt: Date): QaCommentReport {
    return {
        schema: QA_COMMENT_SCHEMA,
        startedAt: startedAt.toISOString(),
        outcome: "not-evaluable",
        attempt,
        task: null,
        pullRequest: null,
        comment: null,
        write: "none",
        commit: null,
        attachments: [],
        notes: [],
        reasons: [],
        receipt: null,
    };
}

export function unconfiguredQaComment(
    attempt: AttemptId,
    path: string,
    error: string,
    startedAt: Date,
): QaCommentReport {
    return { ...blankQaComment(attempt, startedAt), config: { path, error } };
}

export function renderQaCommentJson(report: QaCommentReport): string {
    return JSON.stringify(report, null, 2);
}

export function renderQaCommentText(report: QaCommentReport): string {
    const lines = [
        `autonomous qa-comment — started ${report.startedAt}`,
        `outcome: ${report.outcome}`,
        `attempt: ${report.attempt}`,
        ...(report.config === undefined ? details(report) : []),
    ];
    return lines.join("\n");
}

const WRITE_LINES: Record<CommentWrite, string> = {
    published: "published",
    existing: "already published",
    unconfirmed: "on the pull request, not confirmed by the read-back",
    none: "not published",
};

function details(report: QaCommentReport): string[] {
    const { task, pullRequest, comment } = report;
    const where = pullRequest === null ? "none" : `#${pullRequest.number} ${pullRequest.url}`;
    return [
        `task: ${task === null ? "unread" : `${task.source} ${task.id} → "${task.title}"`}`,
        `pull request: ${where}`,
        `commit tested: ${report.commit ?? "unread"}`,
        `comment: ${[WRITE_LINES[report.write], comment ?? ""].join(" ").trim()}`,
        ...listed("attachments uploaded", report.attachments),
        `receipt: ${report.receipt ?? "none"}`,
        ...listed("notes", report.notes),
        ...listed("reasons", report.reasons),
    ];
}

// A titled list, or nothing when it is empty.
function listed(title: string, items: readonly string[]): string[] {
    return items.flatMap((item, index) => [...(index === 0 ? [`${title}:`] : []), `  - ${item}`]);
}
