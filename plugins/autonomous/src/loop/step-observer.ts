// The loop's view of each step of an iteration while it runs (change report-loop-activity,
// design D1, D2): the observer hears a step start, with the fact its step line carries, and end.

import { isTaskRecord, OPEN_STATES } from "../attempts/record.ts";
import { listRecords } from "../attempts/state.ts";
import { openPointers, readPointers } from "../dispatch/pointers.ts";
import { dispatchedTo } from "../dispatch/step.ts";
import type { RunContext, Step, StepOutcome } from "../runner.ts";
import type { SelectData } from "../select/types.ts";
import { stageFor } from "../stages/registry.ts";
import { isStageId } from "../stages/stage.ts";

// A fact known when a step starts: "4 open attempts" after " · ", or "🔥 grill-me linear:DOT-227"
// after a space.
export interface StepFact {
    readonly text: string;
    readonly separator: " · " | " ";
}

export type ObservedOutcome = StepOutcome | "error";

export interface StepObserver {
    started: (step: string, fact: StepFact | undefined) => Promise<void>;
    ended: (step: string, outcome: ObservedOutcome, ms: number) => Promise<void>;
}

// Reading the records or the pointers can fail (an unreadable file): the step line then carries no
// count, and the reconcile step reports the failure itself.
async function reconcileFact(ctx: RunContext): Promise<StepFact | undefined> {
    const { task } = ctx.args;
    let here: number;
    try {
        const records = await listRecords(ctx.io.state);
        here = records.filter(
            (record) =>
                OPEN_STATES.includes(record.state) &&
                (task === undefined || isTaskRecord(record, task)),
        ).length;
    } catch {
        return undefined;
    }
    const pointers = await readPointers(ctx.io.state);
    if (!pointers.ok) {
        return undefined;
    }
    const dispatched = openPointers(pointers.value).filter(
        (pointer) =>
            task === undefined ||
            (pointer.task.source === task.source && pointer.task.id === task.id),
    );
    const open = here + dispatched.length;
    return { text: `${open} open attempt${open === 1 ? "" : "s"}`, separator: " · " };
}

// A task loop runs no select, and its stage is read only by launch: the line names the task alone.
function launchFact(ctx: RunContext): StepFact | undefined {
    const { task } = ctx.args;
    if (task !== undefined) {
        return { text: `${task.source}:${task.id}`, separator: " " };
    }
    const select = ctx.results.find((result) => result.step === "select");
    const selected = (select?.data as SelectData | undefined)?.selected;
    if (!selected) {
        return undefined;
    }
    const emoji = isStageId(selected.stage) ? stageFor(selected.stage)?.emoji : undefined;
    const host = dispatchedTo(ctx.results, selected);
    const there = host?.kind === "host" ? `on ${host.label}` : undefined;
    const text = [emoji, selected.stage, `${selected.source}:${selected.id}`, there]
        .filter(Boolean)
        .join(" ");
    return { text, separator: " " };
}

export async function stepFact(step: string, ctx: RunContext): Promise<StepFact | undefined> {
    switch (step) {
        case "reconcile": {
            return reconcileFact(ctx);
        }
        case "launch": {
            return launchFact(ctx);
        }
        default: {
            return undefined;
        }
    }
}

// The steps of an iteration, each reporting its start and end to the observer (design D1). The
// clock is the loop's `io.now`.
export function observeSteps(
    steps: readonly Step[],
    observer: StepObserver,
    now: () => Date,
): Step[] {
    return steps.map((step) => ({
        ...step,
        async run(ctx) {
            await observer.started(step.id, await stepFact(step.id, ctx));
            const began = now().getTime();
            const elapsed = () => now().getTime() - began;
            let result;
            try {
                result = await step.run(ctx);
            } catch (error) {
                // A failed end record must not replace the step's own error.
                await observer.ended(step.id, "error", elapsed()).catch(() => undefined);
                throw error;
            }
            await observer.ended(step.id, result.outcome, elapsed());
            return result;
        },
    }));
}
