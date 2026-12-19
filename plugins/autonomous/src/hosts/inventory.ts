// The host inventory (spec host-inventory; design D4 to D6): every listed host probed at once,
// each within 5 minutes, through the checks in the spec's order, and in or out with one reason.
// It writes nothing anywhere: the loop keeps what it returns in its memory, the hosts kept out for
// a status schema it cannot read among it.

import type { Scope } from "../config.ts";
import { errorText } from "../update/copy.ts";
import { oneLine } from "../update/install.ts";
import type { CopyResult, HostContract, HostFailure, HostRunResult } from "./contract.ts";
import { bringHostToTarget, type HostLimits } from "./host-install.ts";
import { type HostStatus, parseHostStatus } from "./host-status.ts";

const PROBE_MS = 300_000;
const READ_MS = 30_000; // a listing, a file copied back, the status command
const CHANGE_MS = 180_000; // the marketplace refresh and the update

// The one reason a host is out, in the order its checks run (spec "The reasons a host is left out").
type OutReason =
    | "unreachable"
    | "plugin install failed"
    | "version unreadable"
    | "not logged in"
    | "scope unreadable"
    | "no quota";

export type HostState =
    | { label: string; state: "in"; version: string; scope: Scope; email: string }
    | { label: string; state: "out"; reason: OutReason; detail: string }; // detail: one plain line

// The hosts kept out until the loop's process ends, each with the status schema it answered.
export type StickyHosts = ReadonlyMap<string, string>;

// A stop aborts the probes, and the inventory then has nothing for the loop to record.
export type Inventory =
    | { kind: "done"; hosts: HostState[]; sticky: StickyHosts } // hosts in configuration order
    | { kind: "aborted" };

interface Clock {
    now(): number;
}

const CLOCK: Clock = { now: () => Date.now() };

export interface InventoryInput {
    hosts: readonly { label: string }[];
    target: string; // the version every host is brought to (design D3)
    marketplace: string | null; // of the loop's own install; null when it runs from no installed copy
    sticky: StickyHosts; // as the previous inventory of this process returned it
    runner: string | null; // AUTONOMOUS_HOST_RUNNER, a step runner path on each host
    contract: HostContract;
    signal: AbortSignal;
    clock?: Clock;
}

// The variable is for testing a branch before its release; the shipped commands never set it.
export function hostRunner(env: Readonly<Record<string, string | undefined>>): string | null {
    const path = env.AUTONOMOUS_HOST_RUNNER?.trim() ?? "";
    return path === "" ? null : path;
}

interface Probed {
    state: HostState;
    schema: string | null; // a status schema the loop cannot read
}

interface Probe {
    input: InventoryInput;
    label: string;
    clock: Clock;
    deadline: number;
    contract: HostContract; // bounded by the stop and the deadline
    limits: HostLimits;
    reached: boolean; // a call got an answer from the host
    step: OutReason; // the reason of the step the probe is on
}

function out(label: string, reason: OutReason, detail: string): HostState {
    return { label, state: "out", reason, detail: oneLine(detail) };
}

function left(probe: Probe): number {
    return probe.deadline - probe.clock.now();
}

// Design D5: a failure before the host answered anything is `unreachable`, a later one the step's.
function reasonNow(probe: Probe): OutReason {
    return probe.reached ? probe.step : "unreachable";
}

function refusal(probe: Probe): HostFailure | null {
    if (probe.input.signal.aborted) {
        return { kind: "error", reason: `${probe.label}: the inventory was stopped` };
    }
    if (left(probe) <= 0) {
        return { kind: "timed-out", reason: `${probe.label}: the probe's 5 minutes have passed` };
    }
    return null;
}

function isAnswer(result: HostRunResult | CopyResult): boolean {
    return result.kind === "succeeded" || result.kind === "failed";
}

// No call starts after a stop or once the deadline has passed.
async function guarded<T extends HostRunResult | CopyResult>(
    probe: Probe,
    call: () => Promise<T>,
): Promise<T | HostFailure> {
    const refused = refusal(probe);
    if (refused !== null) {
        return refused;
    }
    const result = await call();
    probe.reached ||= isAnswer(result);
    return result;
}

function bounded(probe: Probe, contract: HostContract): HostContract {
    return {
        run: (label, argv, limitMs) => guarded(probe, () => contract.run(label, argv, limitMs)),
        copyTo: (label, local, remote, limitMs) =>
            guarded(probe, () => contract.copyTo(label, local, remote, limitMs)),
        copyFrom: (label, remote, local, limitMs) =>
            guarded(probe, () => contract.copyFrom(label, remote, local, limitMs)),
    };
}

function newProbe(input: InventoryInput, label: string): Probe {
    const clock = input.clock ?? CLOCK;
    const probe: Probe = {
        input,
        label,
        clock,
        deadline: clock.now() + PROBE_MS,
        contract: input.contract,
        limits: {
            read: () => Math.min(READ_MS, left(probe)),
            change: () => Math.min(CHANGE_MS, left(probe)),
        },
        reached: false,
        step: "plugin install failed",
    };
    probe.contract = bounded(probe, input.contract);
    return probe;
}

// `~` is the host's home, which a shell-quoted word never expands, so a path under it is passed
// to a shell as an argument and joined to `$HOME` there.
function runnerCommand(path: string): string[] {
    const relative = path.startsWith("~/") ? path.slice(2) : path;
    return relative.startsWith("/")
        ? ["bun", relative, "--host-status"]
        : ["sh", "-c", 'exec bun "$HOME/$1" --host-status', "sh", relative];
}

// The status command of the target copy, or the host out at reach or install.
async function statusCommand(probe: Probe): Promise<string[] | HostState> {
    if (probe.input.runner !== null) {
        return runnerCommand(probe.input.runner);
    }
    const { contract, label, limits, input } = probe;
    const installed = await bringHostToTarget(
        contract,
        label,
        input.marketplace,
        input.target,
        limits,
    );
    if (installed.kind === "ready") {
        return ["bun", `${installed.installPath}/src/run.ts`, "--host-status"];
    }
    const reason = installed.kind === "unreachable" ? "unreachable" : "plugin install failed";
    return out(probe.label, reason, installed.reason);
}

// `wanted` is null in runner mode, where nothing is installed and the host answers from a checkout.
function judge(label: string, status: HostStatus, wanted: string | null): HostState {
    const { login, scope, quota } = status;
    if (wanted !== null && status.version !== wanted) {
        return out(
            label,
            "plugin install failed",
            `--host-status: ${status.version} reported, ${wanted} wanted`,
        );
    }
    if (!login.ok) return out(label, "not logged in", login.reason);
    if (!scope.ok) return out(label, "scope unreadable", scope.reason);
    if (quota.outcome !== "advance") return out(label, "no quota", quota.reason || quota.outcome);
    return { label, state: "in", version: status.version, scope: scope.scope, email: login.email };
}

function otherSchema(label: string, schema: string): HostState {
    return out(
        label,
        "version unreadable",
        `the host answers with ${schema}, which this loop does not read`,
    );
}

function readAnswer(label: string, stdout: string, wanted: string | null): Probed {
    const parsed = parseHostStatus(stdout);
    if (parsed.kind === "other-schema") {
        return { state: otherSchema(label, parsed.schema), schema: parsed.schema };
    }
    const state =
        parsed.kind === "status"
            ? judge(label, parsed.status, wanted)
            : out(label, "version unreadable", `--host-status: ${parsed.error}`);
    return { state, schema: null };
}

function statusFailure(result: Exclude<HostRunResult, { kind: "succeeded" }>): string {
    if (result.kind !== "failed") return result.reason;
    const message = result.stderr.trim() || result.stdout.trim() || `exit code ${result.code}`;
    return `--host-status failed: ${message}`;
}

// In runner mode the status command is the host's first call, so a connection failure or a time
// limit there is `unreachable` (design D5).
function statusReason(probe: Probe, result: HostRunResult): OutReason {
    const noAnswer = result.kind === "unreachable" || result.kind === "timed-out";
    return noAnswer && !probe.reached ? "unreachable" : "version unreadable";
}

async function readStatus(probe: Probe, argv: string[]): Promise<Probed> {
    probe.step = "version unreadable";
    const result = await probe.contract.run(probe.label, argv, probe.limits.read());
    if (result.kind === "succeeded") {
        const wanted = probe.input.runner === null ? probe.input.target : null;
        return readAnswer(probe.label, result.stdout, wanted);
    }
    return {
        state: out(probe.label, statusReason(probe, result), statusFailure(result)),
        schema: null,
    };
}

async function probeSteps(probe: Probe): Promise<Probed> {
    const command = await statusCommand(probe);
    return Array.isArray(command) ? readStatus(probe, command) : { state: command, schema: null };
}

// The step the probe is on when its 5 minutes pass fails, which gives the host's reason. A stop
// settles it too; the inventory then drops what it holds.
function withinDeadline(probe: Probe, work: Promise<Probed>): Promise<Probed> {
    const { signal } = probe.input;
    return new Promise((resolve) => {
        const finish = (probed: Probed) => {
            clearTimeout(timer);
            signal.removeEventListener("abort", lapse);
            resolve(probed);
        };
        const lapse = () => {
            finish({
                state: out(probe.label, reasonNow(probe), "the probe did not end within 5 minutes"),
                schema: null,
            });
        };
        const timer = setTimeout(lapse, Math.max(left(probe), 0));
        signal.addEventListener("abort", lapse, { once: true });
        void work.then(finish);
    });
}

// The state of a host held out for its status schema, or null when the host is not held out.
export function stickyState(sticky: StickyHosts, label: string): HostState | null {
    const schema = sticky.get(label.toLowerCase());
    return schema === undefined ? null : otherSchema(label, schema);
}

function probeHost(input: InventoryInput, label: string): Promise<Probed> {
    const schema = input.sticky.get(label.toLowerCase());
    if (schema !== undefined) {
        return Promise.resolve({ state: otherSchema(label, schema), schema });
    }
    const probe = newProbe(input, label);
    const work = probeSteps(probe).catch((error: unknown) => ({
        state: out(label, reasonNow(probe), errorText(error)),
        schema: null,
    }));
    return withinDeadline(probe, work);
}

export function untilStopped<T>(work: Promise<T>, signal: AbortSignal): Promise<T | null> {
    let stop = () => {};
    const stopped = new Promise<null>((resolve) => {
        stop = () => resolve(null);
        signal.addEventListener("abort", stop, { once: true });
    });
    return Promise.race([work, stopped]).finally(() => signal.removeEventListener("abort", stop));
}

function withSchemas(sticky: StickyHosts, probed: readonly Probed[]): StickyHosts {
    const next = new Map(sticky);
    for (const { state, schema } of probed) {
        if (schema !== null) next.set(state.label.toLowerCase(), schema);
    }
    return next;
}

export async function makeInventory(input: InventoryInput): Promise<Inventory> {
    if (input.signal.aborted) {
        return { kind: "aborted" };
    }
    const all = Promise.all(input.hosts.map((host) => probeHost(input, host.label)));
    const probed = await untilStopped(all, input.signal);
    if (probed === null || input.signal.aborted) {
        return { kind: "aborted" };
    }
    return {
        kind: "done",
        hosts: probed.map((entry) => entry.state),
        sticky: withSchemas(input.sticky, probed),
    };
}
