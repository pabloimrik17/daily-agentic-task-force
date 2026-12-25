// The capacity step (spec slot-limits; design D1, D2): counts the open attempts of
// `reconcile`, as it left them, per kind of slot, and compares them with the limits.
// It writes nothing and holds an iteration back only when every kind is full.

import { type AttemptId, OPEN_STATES, parseAttemptId } from "../attempts/record.ts";
import type { ReconcileData } from "../attempts/reconcile.ts";
import { type Dispatched, dispatchedName } from "../dispatch/follow.ts";
import type { RunContext, Step, StepResult } from "../runner.ts";
import { resolveRunnerSettings, type Setting, type SettingSource } from "../runner-settings.ts";
import { renderCapacity } from "./render.ts";

interface DispatchedSlot extends Dispatched {
    host: string;
}

export interface KindCapacity {
    occupied: number;
    limit: number;
    source: SettingSource;
    attempts: AttemptId[]; // the open attempts of this machine that occupy slots, in id order
    outsideLoop?: AttemptId[]; // those of `attempts` that a run without --task launched; absent when none
    dispatched?: DispatchedSlot[]; // the ones on other hosts that occupy slots too; absent when none
    named: AttemptId[]; // open attempts of named launches, not counted, in id order
    dispatchedHere?: ReconcileData["dispatchedHere"]; // open ones a loop on another machine launched here, not counted; absent when none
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
    dispatched: DispatchedSlot[],
    {
        named = [],
        dispatchedHere = [],
        outsideLoop = [],
    }: Pick<ReconcileData, "named" | "dispatchedHere" | "outsideLoop">,
    { value, source }: Setting,
): KindCapacity {
    const forOthers = dispatchedHere.filter(({ attempt }) => ids.includes(attempt));
    const here = ids.filter((id) => !forOthers.some(({ attempt }) => attempt === id));
    const counted = here.filter((id) => !named.includes(id));
    const outside = counted.filter((id) => outsideLoop.includes(id));
    const occupied = counted.length + dispatched.length;
    return {
        occupied,
        limit: value,
        source,
        attempts: counted,
        ...(outside.length === 0 ? {} : { outsideLoop: outside }),
        ...(dispatched.length === 0 ? {} : { dispatched }),
        named: here.filter((id) => named.includes(id)),
        ...(forOthers.length === 0 ? {} : { dispatchedHere: forOthers }),
        full: occupied >= value,
    };
}

// Spec "What occupies a slot": the open states, and a completed attempt whose cleanup is owed.
// Without --apply `reconcile` leaves the state as it was, so its action tells which
// attempts the real iteration would no longer find open.
const LEAVING: ReadonlySet<string> = new Set(["finalised", "aborted"]);

// Attempts `reconcile` left to another runner are taken as open (design D10 of add-task-loop).
function openIds({ attempts, cleanups, leftOpen = [] }: ReconcileData): AttemptId[] {
    const taken = attempts
        .filter(({ action, host }) => host === undefined && !LEAVING.has(action))
        .filter(({ id, state }) => OPEN_STATES.includes(state) || cleanups.includes(id))
        .map(({ id }) => id);
    return [...taken, ...leftOpen].sort();
}

// A launch whose attempt no host has named yet is one of them: it occupies a slot by its stage.
function openElsewhere({ hosts = [] }: ReconcileData): DispatchedSlot[] {
    return hosts
        .flatMap(({ host, open }) => open.map((each) => ({ host, ...each })))
        .sort((a, b) => dispatchedName(a).localeCompare(dispatchedName(b)));
}

type Kind = keyof CapacityData;

// Spec "Kinds of slot": grill-me is a grill slot, ready-to-merge a merge slot, any other a work slot.
function kindOfStage(stage: string | undefined): Kind {
    if (stage === "grill-me") {
        return "grill";
    }
    return stage === "ready-to-merge" ? "merge" : "work";
}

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
        const elsewhere = openElsewhere(reconciled);
        const capacityOf = (kind: Kind, setting: Setting) =>
            kindOf(
                open.filter((id) => kindOfStage(parseAttemptId(id)?.stage) === kind),
                elsewhere.filter(({ stage }) => kindOfStage(stage) === kind),
                reconciled,
                setting,
            );
        const settings = resolveRunnerSettings(ctx.args, ctx.config);
        const data = {
            grill: capacityOf("grill", settings.grills),
            work: capacityOf("work", settings.parallel),
            merge: capacityOf("merge", settings.merges),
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
