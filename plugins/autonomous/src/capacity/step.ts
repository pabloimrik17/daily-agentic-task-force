// The capacity step (spec slot-limits; design D1, D2): counts the open attempts of
// `reconcile`, as it left them, per kind of slot, and compares them with the limits.
// It writes nothing and holds an iteration back only when every kind is full.

import { type AttemptId, OPEN_STATES, parseAttemptId } from "../attempts/record.ts";
import type { ReconcileData } from "../attempts/reconcile.ts";
import type { RunContext, Step, StepResult } from "../runner.ts";
import { resolveRunnerSettings, type Setting, type SettingSource } from "../runner-settings.ts";
import { renderCapacity } from "./render.ts";

export interface KindCapacity {
    occupied: number;
    limit: number;
    source: SettingSource;
    attempts: AttemptId[]; // the open attempts that occupy the slots, in id order
    named: AttemptId[]; // open attempts of named launches, not counted, in id order
    dispatchedHere?: AttemptId[]; // open ones a loop on another machine launched here, not counted; absent when none
    full: boolean; // occupied >= limit; a limit of 0 is full
}

export interface CapacityData {
    grill: KindCapacity; // open attempts at the grill-me stage
    work: KindCapacity; // open attempts at any stage other than grill-me and ready-to-merge
    merge: KindCapacity; // open attempts at the ready-to-merge stage
}

const CAPACITY = "capacity";

function result(
    outcome: StepResult["outcome"],
    reasons: string[],
    data: CapacityData | null,
): StepResult<CapacityData | null> {
    return { step: CAPACITY, tier: "code", outcome, reasons, data };
}

function kindOf(
    ids: readonly AttemptId[],
    { named = [], dispatchedHere = [] }: Pick<ReconcileData, "named" | "dispatchedHere">,
    { value, source }: Setting,
): KindCapacity {
    const elsewhere = ids.filter((id) => dispatchedHere.includes(id));
    const here = ids.filter((id) => !dispatchedHere.includes(id));
    const counted = here.filter((id) => !named.includes(id));
    return {
        occupied: counted.length,
        limit: value,
        source,
        attempts: counted,
        named: here.filter((id) => named.includes(id)),
        ...(elsewhere.length === 0 ? {} : { dispatchedHere: elsewhere }),
        full: counted.length >= value,
    };
}

// Spec "What occupies a slot": the open states, and a completed attempt whose cleanup is owed.
// Without --apply `reconcile` leaves the state as it was, so its action tells which
// attempts the real iteration would no longer find open.
const LEAVING: ReadonlySet<string> = new Set(["finalised", "aborted"]);

// Attempts `reconcile` left to another runner are taken as open (design D10 of add-task-loop).
function openIds({ attempts, cleanups, leftOpen = [] }: ReconcileData): AttemptId[] {
    const taken = attempts
        .filter(({ action }) => !LEAVING.has(action))
        .filter(({ id, state }) => OPEN_STATES.includes(state) || cleanups.includes(id))
        .map(({ id }) => id);
    return [...taken, ...leftOpen].sort();
}

// Spec "Kinds of slot": grill-me is a grill slot, ready-to-merge a merge slot, any other a work slot.
const stageOf = (id: AttemptId) => parseAttemptId(id)?.stage;
const isGrill = (id: AttemptId) => stageOf(id) === "grill-me";
const isMerge = (id: AttemptId) => stageOf(id) === "ready-to-merge";

function summary(label: string, kind: KindCapacity): string {
    return `${label} ${kind.occupied}/${kind.limit}`;
}

export const capacityStep: Step<CapacityData | null> = {
    id: CAPACITY,
    run(ctx: RunContext) {
        if (!ctx.config.ok) {
            return Promise.resolve(result("not-evaluable", [ctx.config.error], null));
        }
        const reconcile = ctx.results.find((r) => r.step === "reconcile");
        if (reconcile === undefined) {
            return Promise.resolve(
                result("not-evaluable", ["the reconcile step has not run"], null),
            );
        }
        const reconciled = reconcile.data as ReconcileData;
        const open = openIds(reconciled);
        const settings = resolveRunnerSettings(ctx.args, ctx.config);
        const data = {
            grill: kindOf(open.filter(isGrill), reconciled, settings.grills),
            work: kindOf(
                open.filter((id) => !isGrill(id) && !isMerge(id)),
                reconciled,
                settings.parallel,
            ),
            merge: kindOf(open.filter(isMerge), reconciled, settings.merges),
        };
        const sums = [
            summary("grill slots", data.grill),
            summary("work slots", data.work),
            summary("merge slots", data.merge),
        ];
        // Spec slot-limits "Only the loop is bound": a task loop's iteration is never held back.
        if (
            ctx.args.loop &&
            ctx.args.task === undefined &&
            data.grill.full &&
            data.work.full &&
            data.merge.full
        ) {
            return Promise.resolve(
                result("wait", [`every kind of slot is full: ${sums.join(", ")}`], data),
            );
        }
        return Promise.resolve(result("advance", sums, data));
    },
    render: renderCapacity,
};
