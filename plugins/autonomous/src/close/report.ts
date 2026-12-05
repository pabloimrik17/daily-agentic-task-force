import type { CloseAs } from "../args.ts";
import type { AttemptId } from "../attempts/record.ts";
import type { Source } from "../config.ts";

const CLOSE_SCHEMA = "autonomous.close.v1";

// What close mode is asked to do (spec autonomous-run, "Close mode").
export interface CloseRequest {
    attempt: AttemptId;
    as: CloseAs;
    reason: string;
    link: string | undefined; // required for done by the usage checks
}

export interface CloseTaskRead {
    source: Source;
    id: string;
    title: string;
    labels: string[];
}

// "existing": an earlier run posted the comment, so this one posted none.
type CommentWrite = "posted" | "existing" | "none";

// "already-closed": the task read as closed before this run, so it was not closed again.
type TaskClose = "closed" | "already-closed" | "none";

export interface CloseReport {
    schema: typeof CLOSE_SCHEMA;
    startedAt: string;
    outcome: "advance" | "not-evaluable"; // advance exactly when the comment is found and the task reads as closed
    attempt: AttemptId;
    task: CloseTaskRead | null; // null when the task was not read
    as: CloseAs;
    closed: { written: TaskClose; readBack: boolean };
    comment: { text: string; written: CommentWrite; readBack: boolean };
    reasons: string[];
    // Present only when the configuration failed to load, leaving nothing to read.
    config?: { path: string; error: string };
}

// The first line of the comment, which tells this attempt's close apart from any other.
export function closeHeader(attempt: AttemptId, as: CloseAs): string {
    return `autonomous · grill-me · ${attempt} · closed as ${as}`;
}

// The header, a blank line, the reason and the link.
function closeComment({ attempt, as, reason, link }: CloseRequest): string {
    const body = link === undefined ? reason : `${reason}\n\n${link}`;
    return `${closeHeader(attempt, as)}\n\n${body}\n`;
}

export function blankClose(request: CloseRequest, startedAt: Date): CloseReport {
    return {
        schema: CLOSE_SCHEMA,
        startedAt: startedAt.toISOString(),
        outcome: "not-evaluable",
        attempt: request.attempt,
        task: null,
        as: request.as,
        closed: { written: "none", readBack: false },
        comment: { text: closeComment(request), written: "none", readBack: false },
        reasons: [],
    };
}

// With --json a configuration that fails to load still yields one document;
// the error itself goes to stderr.
export function unconfiguredClose(
    request: CloseRequest,
    path: string,
    error: string,
    startedAt: Date,
): CloseReport {
    return { ...blankClose(request, startedAt), config: { path, error } };
}

export function renderCloseJson(report: CloseReport): string {
    return JSON.stringify(report, null, 2);
}

export function renderCloseText(report: CloseReport): string {
    const header = [
        `autonomous close — started ${report.startedAt}`,
        `outcome: ${report.outcome}`,
        `attempt: ${report.attempt}`,
        `as: ${report.as}`,
    ];
    if (report.config !== undefined) {
        return header.join("\n");
    }
    return [
        ...header,
        taskLine(report.task),
        `comment: ${commentLine(report)}`,
        `close: ${closeLine(report)}`,
        ...listing("reasons", report.reasons),
    ].join("\n");
}

function listing(title: string, items: readonly string[]): string[] {
    return items.length === 0 ? [] : [`${title}:`, ...items.map((item) => `  - ${item}`)];
}

function taskLine(task: CloseTaskRead | null): string {
    if (task === null) {
        return "task: unread";
    }
    const labels = task.labels.length === 0 ? "no labels" : task.labels.join(", ");
    return `task: ${task.source} ${task.id} → "${task.title}" (${labels})`;
}

function commentLine({ comment }: CloseReport): string {
    if (comment.written === "none") {
        return "not posted";
    }
    const posted = comment.written === "posted" ? "posted" : "already posted";
    return comment.readBack ? `${posted}, found` : `${posted}, not found`;
}

function closeLine({ closed }: CloseReport): string {
    if (closed.written === "none") {
        return "not closed";
    }
    const done = closed.written === "closed" ? "closed" : "already closed";
    return closed.readBack ? `${done}, read back` : `${done}, not read back`;
}
