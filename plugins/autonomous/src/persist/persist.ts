// Persist mode (spec grill-me-stage, "Definition layout", "Stage summary comment", "Persistence
// is read back and leaves a receipt"; spec proposal-stage, "Proposal stage summary comment"). It
// writes a new file beside the attempt record and never the record, so it takes no run lock. Every
// step is safe to repeat: the splice replaces the definition and the comment is skipped once its
// header exists.

import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { readOpenAttempt } from "../attempts/open.ts";
import { parseAttemptId, type AttemptId, type AttemptRecord } from "../attempts/record.ts";
import {
    definitionPath,
    readRegularFile,
    receiptPath,
    recommendationPath,
    stageSummaryPath,
    writeJsonAtomic,
} from "../attempts/state.ts";
import type { AutonomousConfig } from "../config.ts";
import type { Tracker, Trackers } from "../label-triage/trackers/tracker.ts";
import { READ_BACK_TRIES, readUntil } from "../read-back.ts";
import type { Result } from "../result.ts";
import { normaliseReason } from "../sessions/advice.ts";
import { parseRecommendation, type Recommendation } from "../sessions/recommendation.ts";
import type { StageId } from "../stages/stage.ts";
import { haveSameBytes, haveSameText } from "./compare.ts";
import { closingLine } from "./open-markdown.ts";
import { blank, type PersistReport } from "./report.ts";
import { spliceDefinition } from "./splice.ts";

export const RECEIPT_SCHEMA = "autonomous.persisted.v1";

const DESCRIPTION_FILE = "description.md";
const DESCRIPTION_READ_FILE = "description.read.md"; // what the tracker returned, when it differs
const COMMENT_FILE = "comment.md";

export interface PersistDeps {
    config: AutonomousConfig;
    trackers: Trackers;
    state: string; // where the attempt is read and its files are written, without the run lock
}

interface Ready {
    record: AttemptRecord;
    dir: string;
    definition: string; // empty for a stage that persists none
    summary: string;
    recommendation: Recommendation | null;
}

// The report shows a valid recommendation even when something else was refused.
type Checked =
    | { ok: true; value: Ready; plan: Plan }
    | { ok: false; reasons: string[]; recommendation?: Recommendation | null };

interface Persisting extends Ready {
    tracker: Tracker;
    header: string;
    report: PersistReport;
    current: string | null; // the description as the tracker holds it before the splice
}

// A step returns the reason it failed, or null when it did its part.
type PersistStep = (persisting: Persisting) => Promise<string | null>;

type Document = "definition" | "summary";

const DOCUMENT_PATHS: Readonly<Record<Document, (dir: string) => string>> = {
    definition: definitionPath,
    summary: stageSummaryPath,
};

interface Plan {
    requires: readonly Document[];
    steps: readonly PersistStep[];
    saved: string; // ends the comment's header
}

// Proposal preparation, the implementation, verification, code review, QA and external review
// stages leave the description alone.
const SUMMARY_ONLY: Plan = {
    requires: ["summary"],
    steps: [readTask, saveComment, writeReceipt],
    saved: "stage summary saved",
};

const PLANS: Readonly<Partial<Record<StageId, Plan>>> = {
    "grill-me": {
        requires: ["definition", "summary"],
        steps: [readTask, saveDescription, saveComment, writeReceipt],
        saved: "definition saved",
    },
    proposal: SUMMARY_ONLY,
    implement: SUMMARY_ONLY,
    verify: SUMMARY_ONLY,
    "code-review": SUMMARY_ONLY,
    qa: SUMMARY_ONLY,
    "external-review": SUMMARY_ONLY,
    "wrap-up": SUMMARY_ONLY,
};

const supportedStages = () => {
    const names = Object.keys(PLANS);
    const last = names.pop();
    return names.length === 0 ? (last ?? "") : `${names.join(", ")} and ${last}`;
};

const messageOf = (error: unknown) => (Error.isError(error) ? error.message : String(error));

// The first line of the comment, which tells this attempt's apart from any other.
export function headerOf(attempt: AttemptId): string {
    const stage = parseAttemptId(attempt)?.stage;
    const plan = stage === undefined ? undefined : PLANS[stage];
    if (plan === undefined) {
        throw new Error(`persist mode takes no header for attempt ${attempt}`);
    }
    return `autonomous · ${stage} · ${attempt} · ${plan.saved}`;
}

export async function runPersist(
    attempt: AttemptId,
    dependencies: PersistDeps,
    startedAt: Date,
): Promise<PersistReport> {
    const report = blank(attempt, startedAt);
    const checked = await check(attempt, dependencies);
    if (!checked.ok) {
        const { reasons, recommendation = null } = checked;
        return { ...report, reasons, recommendation };
    }
    const { value, plan } = checked;
    report.recommendation = value.recommendation;
    const persisting: Persisting = {
        ...value,
        tracker: dependencies.trackers[value.record.task.source],
        header: headerOf(attempt),
        report,
        current: null,
    };
    for (const step of plan.steps) {
        const failure = await step(persisting);
        if (failure !== null) {
            report.reasons.push(failure);
            return report;
        }
    }
    report.outcome = "advance";
    return report;
}

// Spec autonomous-run, "Persist preconditions": nothing is written before every one holds.
async function check(attempt: AttemptId, dependencies: PersistDeps): Promise<Checked> {
    const found = await readOpenAttempt(dependencies.state, attempt, dependencies.config);
    if (!found.ok) {
        return { ok: false, reasons: [found.error] };
    }
    const { record, dir } = found.value;
    const plan = PLANS[record.stage];
    if (plan === undefined) {
        return {
            ok: false,
            reasons: [
                `attempt ${record.id} is a ${record.stage} attempt: persist mode takes only ${supportedStages()} attempts`,
            ],
        };
    }
    const [read, left] = await Promise.all([
        readRequired(dir, plan),
        readRecommendation(dir, record.stage),
    ]);
    const recommendation = left.ok ? left.value : null;
    if (!read.ok || !left.ok) {
        const reasons = [...(read.ok ? [] : read.errors), ...(left.ok ? [] : left.errors)];
        return { ok: false, reasons, recommendation };
    }
    const { definition, summary } = read.texts;
    return { ok: true, value: { record, dir, definition, summary, recommendation }, plan };
}

// Reads every file the stage requires, so that all the missing ones are named at once.
async function readRequired(
    dir: string,
    plan: Plan,
): Promise<{ ok: true; texts: Record<Document, string> } | { ok: false; errors: string[] }> {
    const reads = await Promise.all(
        plan.requires.map(async (name) => ({
            name,
            read: await readDocument(DOCUMENT_PATHS[name](dir)),
        })),
    );
    const errors = reads.flatMap(({ read }) => (read.ok ? [] : [read.error]));
    if (errors.length > 0) {
        return { ok: false, errors };
    }
    const texts: Record<Document, string> = { definition: "", summary: "" };
    for (const { name, read } of reads) {
        texts[name] = read.ok ? read.value : "";
    }
    return { ok: true, texts };
}

async function readDocument(file: string): Promise<Result<string>> {
    let text: string;
    try {
        text = await readFile(file, "utf8");
    } catch (error) {
        const isMissing = (error as NodeJS.ErrnoException).code === "ENOENT";
        return {
            ok: false,
            error: isMissing ? `${file} is missing` : `cannot read ${file}: ${messageOf(error)}`,
        };
    }
    return text.trim() === ""
        ? { ok: false, error: `${file} is empty` }
        : { ok: true, value: text };
}

async function readRecommendation(
    dir: string,
    stage: StageId,
): Promise<{ ok: true; value: Recommendation | null } | { ok: false; errors: string[] }> {
    const file = recommendationPath(dir);
    let text: string;
    try {
        text = await readRegularFile(file);
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === "ENOENT"
            ? { ok: true, value: null }
            : { ok: false, errors: [`cannot read ${file}: ${messageOf(error)}`] };
    }
    const parsed = parseRecommendation(text, stage);
    if (parsed.ok) {
        return parsed;
    }
    // A fault quotes the file, whose control characters must not reach the terminal.
    const errors = parsed.faults.map((fault) => `${file}: ${normaliseReason(fault, Infinity)}`);
    return { ok: false, errors };
}

async function writeText(file: string, text: string): Promise<string | null> {
    try {
        await writeFile(file, text);
        return null;
    } catch (error) {
        return `cannot write ${file}: ${messageOf(error)}`;
    }
}

// Fresh, right before the splice: a description edited while the grill ran is what is spliced.
async function readTask(persisting: Persisting): Promise<string | null> {
    const read = await persisting.tracker.readTask(persisting.record.task.id);
    if (!read.ok) {
        return read.error;
    }
    const { source, id, title, description } = read.value;
    persisting.report.task = { source, id, title };
    persisting.current = description;
    return null;
}

async function saveDescription(persisting: Persisting): Promise<string | null> {
    const { tracker, record, dir, report } = persisting;
    const next = spliceDefinition(persisting.current, persisting.definition);
    const file = join(dir, DESCRIPTION_FILE);
    const failed = await writeText(file, next);
    if (failed !== null) {
        return failed;
    }
    const updated = await tracker.updateDescription(record.task.id, file);
    if (!updated.ok) {
        return updated.error;
    }
    report.written.description = true;
    const back = await readUntil(
        async () => tracker.readTask(record.task.id),
        (read) => haveSameText(next, read.description),
    );
    return back.ok ? checkReadBack(persisting, next, back.value.description) : back.error;
}

// The read-back confirms the text landed, not that the Markdown is byte-identical.
async function checkReadBack(
    persisting: Persisting,
    written: string,
    read: string | null,
): Promise<string | null> {
    const { record, dir, report } = persisting;
    if (haveSameBytes(written, read)) {
        report.readBack.description = true;
        return null;
    }
    const file = join(dir, DESCRIPTION_READ_FILE);
    const failed = await writeText(file, read ?? "");
    if (failed !== null) {
        return failed;
    }
    const task = `${record.task.source} ${record.task.id}`;
    if (!haveSameText(written, read)) {
        return `${task}: the description read back differs from the one written (${READ_BACK_TRIES}); what the tracker returned is at ${file}`;
    }
    report.readBack.description = true;
    report.notes.push(
        `${task}: the tracker re-serialised the description; its text matches what was written, and what it returned is at ${file}`,
    );
    return null;
}

function hasHeader(comments: readonly string[], header: string): boolean {
    return comments.some((body) => body.trimStart().split("\n", 1)[0]?.trimEnd() === header);
}

async function saveComment(persisting: Persisting): Promise<string | null> {
    const { tracker, record, header, report } = persisting;
    const listed = await tracker.readComments(record.task.id);
    if (!listed.ok) {
        return listed.error;
    }
    if (hasHeader(listed.value, header)) {
        report.written.comment = "existing";
        report.readBack.comment = true;
        return null;
    }
    return (await postComment(persisting)) ?? (await confirmComment(persisting));
}

// Escaped characters and code spans, which stay as they are, or a `<` that may open an HTML tag.
const TAG_OPENER = /\\.|(?<!`)(`+)(?!`).+?(?<!`)\1(?!`)|<(?=[a-z/!?])/giu;

// Renderers drop what reads as HTML, such as the `<string>` of `Promise<string>`.
function escapeTags(text: string): string {
    return text.replaceAll(TAG_OPENER, (found) => (found === "<" ? "\\<" : found));
}

// A code fence or HTML comment that the summary leaves open would swallow the section, so it is
// closed first.
function commentBody({ header, summary, recommendation }: Persisting): string {
    if (recommendation === null) {
        return `${header}\n\n${summary}`;
    }
    const { stage, model, effort, reason } = recommendation;
    const line = `For \`${stage}\`: model \`${model}\`, effort \`${effort}\`. ${escapeTags(reason)}`;
    const shown = summary.trimEnd();
    const closer = closingLine(shown);
    const closed = closer === null ? shown : `${shown}\n${closer}`;
    return `${header}\n\n${closed}\n\n## Session recommendation\n\n${line}\n`;
}

async function postComment(persisting: Persisting): Promise<string | null> {
    const { tracker, record, dir, report } = persisting;
    const file = join(dir, COMMENT_FILE);
    const failed = await writeText(file, commentBody(persisting));
    if (failed !== null) {
        return failed;
    }
    const added = await tracker.addComment(record.task.id, file);
    if (!added.ok) {
        return added.error;
    }
    report.written.comment = "posted";
    return null;
}

async function confirmComment(persisting: Persisting): Promise<string | null> {
    const { tracker, record, header, report } = persisting;
    const back = await readUntil(
        async () => tracker.readComments(record.task.id),
        (comments) => hasHeader(comments, header),
    );
    if (!back.ok) {
        return back.error;
    }
    if (!hasHeader(back.value, header)) {
        return `${record.task.source} ${record.task.id}: the comment headed "${header}" was not found when read back (${READ_BACK_TRIES})`;
    }
    report.readBack.comment = true;
    return null;
}

async function writeReceipt(persisting: Persisting): Promise<string | null> {
    const { record, dir, header, report } = persisting;
    const file = receiptPath(dir);
    const { source, id } = record.task;
    try {
        await writeJsonAtomic(file, {
            schema: RECEIPT_SCHEMA,
            attempt: record.id,
            task: { source, id },
            at: report.startedAt,
            header,
        });
    } catch (error) {
        return `cannot write the receipt ${file}: ${messageOf(error)}`;
    }
    report.receipt = file;
    return null;
}
