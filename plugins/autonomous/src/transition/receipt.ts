// The transition waits for the persistence receipt, for a code review's, a QA's or an external
// review's publish receipt, and for a QA's or a wrap-up replay's QA comment receipt. The attempts are read
// without the run lock: the checks only read, and a receipt that appears while they run can only
// make them pass. The verdicts of a `qa.json` are read from the bytes whose digest was checked, so a record written meanwhile cannot pass under a comment that shows another.

import { access, readFile } from "node:fs/promises";
import { join } from "node:path";

import {
    doesHoldTask,
    isTaskRecord,
    type AttemptId,
    type AttemptRecord,
    type TaskRef,
} from "../attempts/record.ts";
import { attemptDir, listRecords, receiptPath } from "../attempts/state.ts";
import { stageName } from "../publish/outcome.ts";
import {
    digestOf,
    FINDINGS_FILE,
    isQuietReceipt,
    PUBLISH_RECEIPT_FILE,
    readPublishReceipt,
    type PublishReceipt,
} from "../publish/receipt.ts";
import {
    QA_FILE,
    QA_RECEIPT_FILE,
    qaCommentState,
    type QaCommentState,
} from "../qa-comment/receipt.ts";
import { parseQaRecord } from "../qa-comment/record.ts";
import type { PullRequestState } from "../pull-request/port.ts";
import type { Result } from "../result.ts";
import { transitionRow, type TransitionStage } from "./table.ts";

// Why one open attempt cannot be left yet, or null; a receipt that cannot be read is the error.
type AttemptCheck = (attempt: AttemptId, dir: string) => Promise<Result<string | null>>;

interface AwaitedReceipt {
    stage: TransitionStage;
    attempt: AttemptId;
    receipt: string;
    persisted: string; // what persist mode saves for an attempt of the stage
}

const messageOf = (error: unknown) => (Error.isError(error) ? error.message : String(error));

async function openAttempts(
    state: string,
    ref: TaskRef,
    stage: TransitionStage,
): Promise<Result<AttemptId[]>> {
    let records: AttemptRecord[];
    try {
        records = await listRecords(state);
    } catch (error) {
        return { ok: false, error: messageOf(error) };
    }
    const open = records.filter(
        (record) => isTaskRecord(record, ref) && record.stage === stage && doesHoldTask(record),
    );
    return { ok: true, value: open.map(({ id }) => id) };
}

// A stage that persists nothing, ready-to-merge, awaits no receipt.
async function awaitedReceipt(
    state: string,
    ref: TaskRef,
    stage: TransitionStage,
): Promise<Result<AwaitedReceipt | null>> {
    const { persisted } = transitionRow(stage);
    if (persisted === null) {
        return { ok: true, value: null };
    }
    const open = await openAttempts(state, ref, stage);
    if (!open.ok) {
        return open;
    }
    for (const id of open.value) {
        const receipt = receiptPath(attemptDir(state, id));
        if (!(await doesFileExist(receipt))) {
            return { ok: true, value: { stage, attempt: id, receipt, persisted } };
        }
    }
    return { ok: true, value: null };
}

function awaitedDetail({ stage, attempt, receipt, persisted }: AwaitedReceipt): string {
    return `${stage} attempt ${attempt} has no persistence receipt at ${receipt}; persist its ${persisted} with --apply --persist ${attempt}, or discard the attempt`;
}

export async function doesFileExist(file: string): Promise<boolean> {
    try {
        await access(file);
        return true;
    } catch {
        return false;
    }
}

// The publish receipt each open attempt of `stage` lacks: none, one whose digest is not its
// record's, or, with `quiet`, one that is not a quiet round's. A receipt that cannot be read
// is the error.
export async function unpublishedReasons(
    state: string,
    ref: TaskRef,
    stage: TransitionStage,
    isQuiet: boolean,
): Promise<Result<string[]>> {
    return openReasons(state, ref, stage, async (attempt, dir) => {
        const receipt = await readPublishReceipt(dir);
        return receipt.ok
            ? {
                  ok: true,
                  value: await unpublished({ stage, attempt, dir }, receipt.value, isQuiet),
              }
            : receipt;
    });
}

// The head commit of a pull request by its number; null when the pull request is no longer open.
export type HeadOf = (pullRequest: number) => Promise<Result<PullRequestState["head"] | null>>;

// Spec wrap-up-stage, "The archive push is reviewed like any other": a quiet round published before
// the head commit was committed did not read that head, so the transition waits for a later one. A
// missing, unreadable or not quiet receipt is `unpublishedReasons`'s to report.
export async function quietBeforeHeadReasons(
    state: string,
    ref: TaskRef,
    stage: TransitionStage,
    headOf: HeadOf,
): Promise<Result<string[]>> {
    return openReasons(state, ref, stage, async (attempt, dir) => {
        const receipt = await readPublishReceipt(dir);
        if (!receipt.ok || receipt.value === null || !isQuietReceipt(receipt.value)) {
            return { ok: true, value: null };
        }
        const { pullRequest, publishedAt } = receipt.value;
        const head = await headOf(pullRequest.number);
        if (!head.ok || head.value === null) {
            return head.ok ? { ok: true, value: null } : head;
        }
        return {
            ok: true,
            value:
                Date.parse(head.value.committedAt) > Date.parse(publishedAt)
                    ? `${stage} attempt ${attempt} has a quiet round's publish receipt at ${join(dir, PUBLISH_RECEIPT_FILE)} published before the head commit ${head.value.sha} of pull request #${pullRequest.number} was committed, so the quiet round did not read that head; leave the task to its next round, or discard the attempt`
                    : null,
        };
    });
}

// The stages whose attempts publish a QA comment: a QA's, and a wrap-up attempt's replay.
type QaStage = Extract<TransitionStage, "qa" | "wrap-up">;

const QA_WORK: Record<QaStage, string> = { qa: "QA", "wrap-up": "QA replay" };

interface QaAttempt {
    stage: QaStage;
    attempt: AttemptId;
    dir: string;
}

// The QA comment receipt each open attempt of `stage` lacks: none, or one whose digest is not its
// current `qa.json`'s. With a current one, the record that holds a `failed` scenario, or cannot be
// read. A wrap-up attempt that wrote no `qa.json` skipped its replay and needs none. Each attempt's
// receipt is read from its own directory, so another attempt's never counts. A receipt that cannot be read is the error.
export async function uncommentedReasons(
    state: string,
    ref: TaskRef,
    stage: QaStage = "qa",
): Promise<Result<string[]>> {
    return openReasons(state, ref, stage, async (attempt, dir) => {
        if (stage === "wrap-up" && !(await doesFileExist(join(dir, QA_FILE)))) {
            return { ok: true, value: null };
        }
        const comment = await qaCommentState(dir);
        if (!comment.ok) {
            return comment;
        }
        const checked = { stage, attempt, dir };
        return {
            ok: true,
            value:
                comment.value.state === "current"
                    ? failedScenarios(checked, comment.value.record)
                    : uncommented(checked, comment.value.state),
        };
    });
}

// A failed scenario is fixed, flaky, pre-existing or blocks the attempt: it never leaves `qa` or
// `wrap-up`. A flaky scenario does. `bytes` are the `qa.json` bytes the QA comment receipt names; a
// wrap-up attempt's are read as a replay, as QA comment mode read them.
function failedScenarios({ stage, attempt, dir }: QaAttempt, bytes: Buffer): string | null {
    const record = parseQaRecord(bytes.toString("utf8"), join(dir, QA_FILE), stage === "wrap-up");
    if (!record.ok) {
        return `${stage} attempt ${attempt} has a ${QA_FILE} that cannot be read, so its verdicts are unknown: ${record.error}`;
    }
    const failed = record.value.scenarios
        .filter(({ verdict }) => verdict === "failed")
        .map(({ id }) => id);
    return failed.length === 0
        ? null
        : `${stage} attempt ${attempt} has the failed ${failed.length === 1 ? "scenario" : "scenarios"} ${failed.join(", ")} in its ${QA_FILE}, so the ${QA_WORK[stage]} is not finished: a failed scenario is fixed, flaky when no repeat of its reproduction fails, pre-existing, or the attempt is blocked`;
}

// What `check` finds on each open attempt of `stage`, in order; the first error stops it.
async function openReasons(
    state: string,
    ref: TaskRef,
    stage: TransitionStage,
    check: AttemptCheck,
): Promise<Result<string[]>> {
    const open = await openAttempts(state, ref, stage);
    if (!open.ok) {
        return open;
    }
    const reasons: string[] = [];
    for (const attempt of open.value) {
        const detail = await check(attempt, attemptDir(state, attempt));
        if (!detail.ok) {
            return detail;
        }
        if (detail.value !== null) {
            reasons.push(detail.value);
        }
    }
    return { ok: true, value: reasons };
}

function uncommented({ stage, attempt, dir }: QaAttempt, comment: QaCommentState): string | null {
    const publish = `publish it with --apply --qa-comment ${attempt}, or discard the attempt`;
    if (comment === "unpublished") {
        return `${stage} attempt ${attempt} has no QA comment receipt at ${join(dir, QA_RECEIPT_FILE)}, so its QA comment is not published; ${publish}`;
    }
    return comment === "stale"
        ? `${stage} attempt ${attempt} has a ${QA_FILE} that differs from the one its QA comment shows, so its QA comment is not current; ${publish}`
        : null;
}

// The stages whose publish receipt is checked here, before the guards.
const AWAITS_PUBLISH: ReadonlySet<TransitionStage> = new Set(["code-review", "qa"]);

// A code review's or a QA's receipt is checked here; an external review's is one of its guards
// (./guards.ts), so it is reported with every other reason that holds.
async function awaitedPublish(
    state: string,
    ref: TaskRef,
    stage: TransitionStage,
): Promise<Result<string | null>> {
    if (!AWAITS_PUBLISH.has(stage)) {
        return { ok: true, value: null };
    }
    const reasons = await unpublishedReasons(state, ref, stage, false);
    return reasons.ok ? { ok: true, value: reasons.value[0] ?? null } : reasons;
}

// Whether the `findings.json` in `dir` is the record whose digest `published` names.
export async function isCurrentFindings(dir: string, published: string): Promise<boolean> {
    try {
        return digestOf(await readFile(join(dir, FINDINGS_FILE))) === published;
    } catch {
        return false; // a record that cannot be read differs from the one published
    }
}

async function unpublished(
    { stage, attempt, dir }: { stage: TransitionStage; attempt: AttemptId; dir: string },
    receipt: PublishReceipt | null,
    isQuiet: boolean,
): Promise<string | null> {
    const publish = `publish it with --apply --publish ${attempt}`;
    const file = join(dir, PUBLISH_RECEIPT_FILE);
    if (receipt === null) {
        return `${stage} attempt ${attempt} has no publish receipt at ${file}, so its record is not published; ${publish}, or discard the attempt`;
    }
    if (!(await isCurrentFindings(dir, receipt.findingsDigest))) {
        return `${stage} attempt ${attempt} has a ${FINDINGS_FILE} that differs from the one published, so its record is not published; ${publish}, or discard the attempt`;
    }
    return isQuiet && !isQuietReceipt(receipt)
        ? `${stage} attempt ${attempt} has a publish receipt at ${file} that is not a quiet round's, so the ${stageName(stage)} is not over; leave the task to its next round, or discard the attempt`
        : null;
}

export async function awaitedDetails(
    state: string,
    ref: TaskRef,
    stage: TransitionStage,
): Promise<Result<string | null>> {
    const persisted = await awaitedReceipt(state, ref, stage);
    if (!persisted.ok) {
        return persisted;
    }
    if (persisted.value !== null) {
        return { ok: true, value: awaitedDetail(persisted.value) };
    }
    return awaitedPublish(state, ref, stage);
}
