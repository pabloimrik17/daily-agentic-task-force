// Spec obsolescence-check, "The last definition", "The full judgement", "The full judgement
// threshold" and "The grill opens with a return's reason"; design D2 and D3. The run reads in code
// when a task was last defined, how many whole days ago, whether the check judges in full, and,
// for the grill, the stage summary of the proposal attempt that returned the task since. A stage
// summary comment is told apart by its first line, the header persist mode writes.

import { type AttemptId, parseAttemptId } from "../attempts/record.ts";
import type { TaskContext } from "../context/types.ts";
import type { AuthoredComment } from "../label-triage/trackers/cli-json.ts";
import { headerOf } from "../persist/persist.ts";
import type { ReadResult, StageContext, StageEnv } from "../stages/stage.ts";

export const LAST_DEFINITION_KEY = "lastDefinition";
// Grill-me only, and absent when no proposal attempt left a stage summary since the last definition.
export const RETURN_REASON_KEY = "returnReason";

export interface LastDefinition {
    at: string; // ISO time of the newest grill-me stage summary comment, or of the task's creation
    from: "grill" | "creation";
    ageDays: number; // whole days from `at` to the launch
    fullJudgement: boolean; // whether `ageDays` is greater than `fullJudgementAfterDays`
    fullJudgementAfterDays: number;
}

export interface ReturnReason {
    attempt: AttemptId; // the proposal attempt whose stage summary this is
    at: string; // ISO time of the comment
    author: string | null;
    body: string; // as the tracker holds it, header included
}

type SummaryStage = "grill-me" | "proposal";

interface Summary {
    attempt: AttemptId;
    time: number;
    comment: AuthoredComment;
}

const DAY_MS = 86_400_000;

const unreadable = (error: string) => ({ ok: false as const, error, unreadable: true as const });

// The attempt whose stage summary header opens the comment, or null for any other comment.
function summaryOf({ body }: AuthoredComment, stage: SummaryStage): AttemptId | null {
    const line = (body.split("\n", 1)[0] ?? "").trim();
    const parsed = parseAttemptId(line.split(" · ")[2] ?? "");
    return parsed?.stage === stage && headerOf(parsed.id) === line ? parsed.id : null;
}

// A stage summary that cannot be dated would leave the last definition unknown, so it is a read
// that failed rather than a comment to skip.
function summaries(
    comments: readonly AuthoredComment[],
    stage: SummaryStage,
): ReadResult<Summary[]> {
    const found = comments.flatMap((comment) => {
        const attempt = summaryOf(comment, stage);
        return attempt === null ? [] : [{ attempt, time: Date.parse(comment.createdAt), comment }];
    });
    const undated = found.find(({ time }) => Number.isNaN(time));
    return undated === undefined
        ? { ok: true, value: found }
        : unreadable(
              `cannot read the creation time "${undated.comment.createdAt}" of the stage summary comment of ${undated.attempt}`,
          );
}

function newest(found: readonly Summary[], after: number): Summary | null {
    return found
        .filter(({ time }) => time > after)
        .reduce<Summary | null>(
            (best, each) => (best === null || each.time > best.time ? each : best),
            null,
        );
}

function definedAt(
    context: TaskContext,
): ReadResult<{ time: number; from: LastDefinition["from"] }> {
    const grills = summaries(context.comments, "grill-me");
    if (!grills.ok) {
        return grills;
    }
    const latest = newest(grills.value, -Infinity);
    if (latest !== null) {
        return { ok: true, value: { time: latest.time, from: "grill" } };
    }
    const created = Date.parse(context.createdAt);
    return Number.isNaN(created)
        ? unreadable(`cannot read the creation time "${context.createdAt}" of the task`)
        : { ok: true, value: { time: created, from: "creation" } };
}

// A clock behind the tracker's counts as no time passed.
function lastDefinition(
    context: TaskContext,
    now: Date,
    fullJudgementAfterDays: number,
): ReadResult<LastDefinition> {
    const defined = definedAt(context);
    if (!defined.ok) {
        return defined;
    }
    const { time, from } = defined.value;
    const ageDays = Math.max(0, Math.floor((now.getTime() - time) / DAY_MS));
    return {
        ok: true,
        value: {
            at: new Date(time).toISOString(),
            from,
            ageDays,
            fullJudgement: ageDays > fullJudgementAfterDays,
            fullJudgementAfterDays,
        },
    };
}

// Design D3: only a proposal stage summary newer than the last definition is a return's reason; one
// the grill after it already weighed is not.
function returnReason(
    context: TaskContext,
    { at }: LastDefinition,
): ReadResult<ReturnReason | null> {
    const proposals = summaries(context.comments, "proposal");
    if (!proposals.ok) {
        return proposals;
    }
    const latest = newest(proposals.value, Date.parse(at));
    return {
        ok: true,
        value:
            latest === null
                ? null
                : {
                      attempt: latest.attempt,
                      at: new Date(latest.time).toISOString(),
                      author: latest.comment.author,
                      body: latest.comment.body,
                  },
    };
}

function withReturnReason(
    context: TaskContext,
    definition: LastDefinition,
): ReadResult<StageContext> {
    const reason = returnReason(context, definition);
    if (!reason.ok) {
        return reason;
    }
    const value: Record<string, string> = { [LAST_DEFINITION_KEY]: JSON.stringify(definition) };
    if (reason.value !== null) {
        value[RETURN_REASON_KEY] = JSON.stringify(reason.value);
    }
    return { ok: true, value };
}

// What grill-me's and proposal's prerequisites add to the stage context, from the task context
// already read: the last definition, and for grill-me the return's reason when there is one.
export function obsolescenceContext(
    { obsolescence }: StageEnv,
    context: TaskContext,
    stage: SummaryStage,
): ReadResult<StageContext> {
    if (obsolescence === undefined) {
        return {
            ok: false,
            error: `the ${stage} prerequisites were given no obsolescence settings`,
        };
    }
    const { config, now } = obsolescence;
    const definition = lastDefinition(context, now, config.fullJudgementAfterDays);
    if (!definition.ok) {
        return definition;
    }
    return stage === "grill-me"
        ? withReturnReason(context, definition.value)
        : { ok: true, value: { [LAST_DEFINITION_KEY]: JSON.stringify(definition.value) } };
}

// Grill-me reads the task context only for the check; proposal reads it for its prompt anyway.
export async function readObsolescence(env: StageEnv): Promise<ReadResult<StageContext>> {
    const { task, readers } = env;
    const read = await readers.context.read(task);
    return read.ok
        ? obsolescenceContext(env, read.value, "grill-me")
        : unreadable(`cannot read the context of ${task.source} ${task.id}: ${read.error}`);
}
