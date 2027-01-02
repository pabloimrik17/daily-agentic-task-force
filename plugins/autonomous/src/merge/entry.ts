// The logbook entry of a merge (spec ready-to-merge-stage, "The merge leaves a logbook entry"; design
// D8). The run composes it: the pull request is merged by then, and log mode publishes on an open one
// from the agent's text. With an open ready-to-merge attempt it carries that attempt's header, and so
// its logbook marker: a repeated answer posts nothing twice, and the attempt gets its logbook receipt.
// With none it has neither.

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
    doesHoldTask,
    isTaskRecord,
    type AttemptRecord,
    type TaskRef,
} from "../attempts/record.ts";
import { attemptDir, listRecords, logbookReceiptPath, writeJsonAtomic } from "../attempts/state.ts";
import type { MergeMethod } from "../config.ts";
import { isAutonomyLabel } from "../label-contract/contract.ts";
import { renderHeader } from "../logbook/header.ts";
import { hasEntry, LOGGED_SCHEMA } from "../logbook/marker.ts";
import type { PullRequests } from "../pull-request/port.ts";
import type { Result } from "../result.ts";
import { botOf } from "../review-bots/identify.ts";
import type { ReviewBot } from "../review-bots/types.ts";
import { readyToMergeStage } from "../stages/ready-to-merge/stage.ts";

export interface MergeEntry {
    state: string;
    ref: TaskRef;
    labels: readonly string[]; // the task's when the answer arrived, for its autonomy
    pullRequests: PullRequests;
    bots: readonly ReviewBot[]; // review.external.bots, whose markers never count
    number: number;
    url: string;
    head: string; // the merged head commit
    method: MergeMethod;
    at: Date; // the time of the answer
    already: boolean; // read merged before the answer: the run merged nothing and knows no method
}

const messageOf = (error: unknown) => (Error.isError(error) ? error.message : String(error));

const note = (error: string) => `the logbook entry of the merge was not published: ${error}`;

const stamp = (at: Date) => `${at.toISOString().slice(0, 16).replace("T", " ")} UTC`;

// Null once published, or found already published, or the note saying what failed.
export async function publishMergeEntry(entry: MergeEntry): Promise<string | null> {
    const open = await openAttempt(entry.state, entry.ref);
    if (!open.ok) {
        return note(open.error);
    }
    const posted = await post(entry, open.value);
    if (!posted.ok) {
        return note(posted.error);
    }
    return open.value === null ? null : writeReceipt(entry, open.value);
}

async function openAttempt(state: string, ref: TaskRef): Promise<Result<AttemptRecord | null>> {
    try {
        const open = (await listRecords(state)).find(
            (record) =>
                isTaskRecord(record, ref) &&
                record.stage === readyToMergeStage.id &&
                doesHoldTask(record),
        );
        return { ok: true, value: open ?? null };
    } catch (error) {
        return { ok: false, error: `reading the attempts: ${messageOf(error)}` };
    }
}

function renderMergeEntry(entry: MergeEntry, record: AttemptRecord | null): string {
    const { head, method, at, already } = entry;
    const body = already
        ? `Already merged when a human answered at ${stamp(at)}, on the head commit \`${head}\`: nothing was merged on this answer.`
        : `Merged by \`${method}\` on a human's answer at ${stamp(at)}, on the head commit \`${head}\`.`;
    return record === null ? `${body}\n` : `${header(entry, record)}\n\n${body}\n`;
}

function header({ labels, at }: MergeEntry, record: AttemptRecord): string {
    return renderHeader({
        attempt: record.id,
        stage: record.stage,
        emoji: readyToMergeStage.emoji,
        number: record.attempt,
        autonomy: labels.find(isAutonomyLabel) ?? null,
        agentArgs: record.agentArgs,
        start: record.history.find((step) => step.state === "started")?.at ?? null,
        end: at.toISOString(),
        answer: null, // the body says who answered and when
        commits: [], // the stage never commits
    });
}

async function post(entry: MergeEntry, record: AttemptRecord | null): Promise<Result<void>> {
    const { pullRequests, number, bots } = entry;
    if (record !== null) {
        const comments = await pullRequests.commentRecords(number);
        const isBot = (login: string): boolean => botOf(login, bots) !== null;
        if (!comments.ok || hasEntry(comments.value, record.id, isBot)) {
            return comments.ok ? { ok: true, value: undefined } : comments;
        }
    }
    return comment(pullRequests, number, renderMergeEntry(entry, record));
}

async function comment(
    pullRequests: PullRequests,
    number: number,
    text: string,
): Promise<Result<void>> {
    let dir: string | null = null;
    try {
        dir = await mkdtemp(join(tmpdir(), "autonomous-merge-entry-"));
        const file = join(dir, "entry.md");
        await writeFile(file, text);
        return await pullRequests.comment(number, file);
    } catch (error) {
        return { ok: false, error: `writing the entry: ${messageOf(error)}` };
    } finally {
        if (dir !== null) {
            await rm(dir, { recursive: true, force: true });
        }
    }
}

async function writeReceipt(entry: MergeEntry, record: AttemptRecord): Promise<string | null> {
    const file = logbookReceiptPath(attemptDir(entry.state, record.id));
    const { number, url, at } = entry;
    try {
        await writeJsonAtomic(file, {
            schema: LOGGED_SCHEMA,
            attempt: record.id,
            pullRequest: { number, url },
            at: at.toISOString(),
        });
        return null;
    } catch (error) {
        return `the logbook entry of the merge was published, but its receipt ${file} was not written: ${messageOf(error)}`;
    }
}
