// The dispatch order: among the hosts that can take a task, the one with the fewest open attempts
// that this loop launched, and on a tie the first given.

import type { CapacityData } from "../capacity/step.ts";
import type { StepResult } from "../runner.ts";
import { isSameHost } from "./eligible.ts";
import type { HostRef } from "./pointers.ts";

// As the `capacity` step counted them, by host; an attempt of a run outside the loop is not one.
export function openAttempts(results: readonly StepResult[]): (host: HostRef) => number {
    const capacity = results.find(({ step }) => step === "capacity")?.data as
        | CapacityData
        | null
        | undefined;
    const kinds = capacity ? [capacity.grill, capacity.work, capacity.merge] : [];
    const here = kinds.flatMap(({ attempts, outsideLoop = [] }) =>
        attempts.filter((id) => !outsideLoop.includes(id)),
    ).length;
    const elsewhere = kinds.flatMap(({ dispatched = [] }) => dispatched);
    return (host) =>
        host.kind === "local"
            ? here
            : elsewhere.filter(({ host: label }) => isSameHost(host, { kind: "host", label }))
                  .length;
}

// `able` as `eligibleHosts` gives it: this machine first, then the order of the `hosts` block.
export function firstInOrder(
    able: readonly HostRef[],
    open: (host: HostRef) => number,
): HostRef | null {
    const fewest = Math.min(...able.map(open));
    return able.find((host) => open(host) === fewest) ?? null;
}
