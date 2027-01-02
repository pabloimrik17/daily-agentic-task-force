import type { RunContext, Step, StepResult } from "../runner.ts";
import { beadsPullReason, pullBeads } from "./pull.ts";
import { BEADS_PULL, type BeadsPullData } from "./result.ts";

// The step must end within 120 s: 30 s remote list, this pull, 30 s conflict check, 5 s of grace.
const PULL_TIMEOUT_MS = 55_000;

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
