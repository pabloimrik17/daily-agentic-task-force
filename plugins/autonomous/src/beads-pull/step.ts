// The beads-pull step (spec autonomous-run, "The Beads pull step"; design D1, D2, D5): pulls the
// Beads database once per run, before any step reads a Beads task to choose or launch it. A
// failure costs only the Beads tasks, unless the run names one: then nothing can be launched.

import type { RunContext, Step, StepResult } from "../runner.ts";
import { beadsPullReason, pullBeads } from "./pull.ts";
import { BEADS_PULL, type BeadsPullData } from "./result.ts";

// With the 30 s of each of the other two calls and the 5 s of grace of a stopped call, which
// fails and so is the last one, the step ends within the 120 s of the spec.
const PULL_TIMEOUT_MS = 55_000;

// Whether the run has the step at all.
export const doesPullBeads = ({ args, config, io }: RunContext): boolean =>
    args.apply &&
    config.ok &&
    config.config.sources.beads.enabled &&
    io.beadsSync !== undefined &&
    (args.task === undefined || args.task.source === "beads");

const UNFAILED_REASONS: Record<Exclude<BeadsPullData["result"], "failed">, string> = {
    pulled: "Beads pulled",
    "no-remote": "nothing to pull: the Beads database has no remote",
};

const reasonFor = (data: BeadsPullData): string =>
    data.result === "failed" ? beadsPullReason(data) : UNFAILED_REASONS[data.result];

const renderBeadsPull = (result: StepResult<BeadsPullData>): string =>
    [
        `[${result.step}] ${result.outcome} (${result.tier})`,
        "  reasons:",
        ...result.reasons.map((reason) => `    - ${reason}`),
    ].join("\n");

export const beadsPullStep: Step<BeadsPullData> = {
    id: BEADS_PULL,
    async run({ args, config, io }) {
        if (!config.ok || io.beadsSync === undefined) {
            throw new Error("beads-pull needs a configuration and a Beads sync");
        }
        const sync = io.beadsSync(config.config.sources.beads, { failOnLateExit: true });
        const data = await pullBeads(sync, PULL_TIMEOUT_MS);
        const isStopped = data.result === "failed" && args.task !== undefined;
        return {
            step: BEADS_PULL,
            tier: "code",
            outcome: isStopped ? "not-evaluable" : "advance",
            reasons: [reasonFor(data)],
            data,
        };
    },
    render: renderBeadsPull,
};
