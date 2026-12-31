import { capacityStep } from "../capacity/step.ts";
import { capacityContext } from "../capacity/test-fixtures.ts";
import { config, trackers, triageContext } from "../label-triage/test-fixtures.ts";
import type { RunContext, StepResult } from "../runner.ts";
import type { SelectData, SelectedUnit } from "../select/types.ts";
import type { Asking } from "./ask-for.ts";
import type { HostEligibility } from "./eligible.ts";
import type { DispatchData } from "./step.ts";
import { hostIn, iterationHost } from "./test-fixtures.ts";

export const LOCAL = { kind: "local" } as const;
export const STUDIO = { kind: "host", label: "studio" } as const;
export const LAPTOP = { kind: "host", label: "laptop" } as const;

const UNIT: SelectedUnit = {
    source: "linear",
    id: "DOT-9",
    title: "Dispatch",
    stage: "implement",
    autonomy: "AFK",
    scope: "personal",
    explanation: "the only candidate",
};

export function selecting(
    hostEligibility: HostEligibility | undefined,
    unit: Partial<SelectedUnit> = {},
): StepResult<SelectData> {
    return {
        step: "select",
        tier: "code",
        outcome: "advance",
        reasons: [],
        data: {
            machineScope: "personal",
            selected: { ...UNIT, ...unit },
            ...(hostEligibility !== undefined && { hostEligibility }),
            candidates: [],
            setAside: [],
            excluded: [],
            readyToClose: [],
            comparison: null,
            unreadable: null,
            skipped: [],
        },
    };
}

// `dispatch` sent the unit of `selecting` to `host`.
export function sentTo(host: DispatchData["host"]): StepResult<DispatchData> {
    return {
        step: "dispatch",
        tier: "code",
        outcome: "advance",
        reasons: [],
        data: { task: "linear:DOT-9", host, why: "", others: [] },
    };
}

export async function capacityOf(
    options: Parameters<typeof capacityContext>[0] = {},
): Promise<StepResult> {
    return capacityStep.run(capacityContext(options));
}

// An iteration of the loop with `studio` and `laptop` listed and in. Its trackers, workspace and
// session manager all fail when used, so a step that prepares anything here breaks.
export function loopContext(
    state: string,
    results: StepResult[],
    askHost?: Asking["ask"],
): RunContext & { hosts: NonNullable<RunContext["hosts"]> } {
    const base = triageContext({
        config: { ...config(), hosts: [{ label: "studio" }, { label: "laptop" }] },
        trackers: trackers([], {}),
        args: { apply: true, loop: true },
    });
    return {
        ...base,
        results,
        hosts: ["studio", "laptop"].map((label) => iterationHost(label, [], null, hostIn(label))),
        ...(askHost !== undefined && { askHost }),
        io: { ...base.io, state },
    };
}
