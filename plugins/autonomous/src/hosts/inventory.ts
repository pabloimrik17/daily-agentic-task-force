// It writes nothing anywhere: the loop keeps what it returns in its memory.

import type { Scope } from "../config.ts";
import { errorText } from "../update/copy.ts";
import { oneLine } from "../update/install.ts";
import { takeComputer, TELL_COMPUTER } from "./computer.ts";
import type { CopyResult, HostContract, HostFailure, HostRunResult } from "./contract.ts";
import { bringHostToTarget, type HostLimits } from "./host-install.ts";
import { parseHostStatus, type HostStatus } from "./host-status.ts";

const PROBE_MS = 300_000;
const READ_MS = 30_000; // a listing, a file copied back, the status command
const CHANGE_MS = 180_000; // the marketplace refresh and the update

// In the order its checks run; no check gives the last one, a launch that failed since then.
type OutReason =
    | "unreachable"
    | "plugin install failed"
    | "version unreadable"
    | "not logged in"
    | "scope unreadable"
    | "no quota"
    | "launch failed";

export type HostState = (
    | { state: "in"; version: string; scope: Scope; email: string }
    | { state: "out"; reason: OutReason; detail: string } // detail: one plain line
) & {
    label: string;
    runner?: string; // the path on the host of the runner that gave a status the loop could read
    // The loop's own machine, or the computer of a host listed before it; absent when neither is known.
    computer?: "own" | { sameAs: string };
};

// The hosts kept out until the loop's process ends, each with the status schema it answered.
export type StickyHosts = ReadonlyMap<string, string>;

export type Inventory =
    | { kind: "done"; hosts: HostState[]; sticky: StickyHosts } // hosts in configuration order
    | { kind: "aborted" };

interface Clock {
    now: () => number;
}

const CLOCK: Clock = { now: () => Date.now() };

export interface InventoryInput {
    hosts: readonly { label: string }[];
    target: string;
    marketplace: string | null; // of the loop's own install; null when it runs from no installed copy
    sticky: StickyHosts; // as the previous inventory of this process returned it
    runner: string | null; // AUTONOMOUS_HOST_RUNNER, a step runner path on each host
    contract: HostContract;
    own?: string | null; // the loop's own computer; null when it cannot be read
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
    computer?: string | null; // as `takeComputer` gives it
}

interface Probe {
    input: InventoryInput;
    label: string;
    clock: Clock;
    deadline: number;
    contract: HostContract; // bounded by the stop and the deadline
    limits: HostLimits;
    reached: boolean; // a call got an answer from the host
    step: OutReason;
}

function out(label: string, reason: OutReason, detail: string): HostState {
    return { label, state: "out", reason, detail: oneLine(detail) };
}

function left(probe: Probe): number {
    return probe.deadline - probe.clock.now();
}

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
        run: async (label, argv, limitMs) =>
            guarded(probe, async () => contract.run(label, argv, limitMs)),
        copyTo: async (label, local, remote, limitMs) =>
            guarded(probe, async () => contract.copyTo(label, local, remote, limitMs)),
        copyFrom: async (label, remote, local, limitMs) =>
            guarded(probe, async () => contract.copyFrom(label, remote, local, limitMs)),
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
export function underHome(path: string): string {
    return path.startsWith("~/") ? path.slice(2) : path;
}

function runnerCommand(path: string): string[] {
    const relative = underHome(path);
    const file = relative.startsWith("/") ? "$1" : "$HOME/$1";
    return ["sh", "-c", `${TELL_COMPUTER}; exec bun "${file}" --host-status`, "sh", relative];
}

async function runnerPath(probe: Probe): Promise<string | HostState> {
    if (probe.input.runner !== null) {
        return probe.input.runner;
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
        return `${installed.installPath}/src/run.ts`;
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

function readAnswer(label: string, stdout: string, wanted: string | null, runner: string): Probed {
    const parsed = parseHostStatus(stdout);
    if (parsed.kind === "other-schema") {
        return { state: otherSchema(label, parsed.schema), schema: parsed.schema };
    }
    const state =
        parsed.kind === "status"
            ? { ...judge(label, parsed.status, wanted), runner }
            : out(label, "version unreadable", `--host-status: ${parsed.error}`);
    return { state, schema: null };
}

function statusFailure(result: Exclude<HostRunResult, { kind: "succeeded" }>): string {
    if (result.kind !== "failed") return result.reason;
    const message = result.stderr.trim() || result.stdout.trim() || `exit code ${result.code}`;
    return `--host-status failed: ${message}`;
}

// In runner mode the status command is the host's first call, so a connection failure or a time
// limit there is `unreachable`.
function statusReason(probe: Probe, result: HostRunResult): OutReason {
    const hasNoAnswer = result.kind === "unreachable" || result.kind === "timed-out";
    return hasNoAnswer && !probe.reached ? "unreachable" : "version unreadable";
}

// The computer goes before anything can print the host's stderr.
function apart(result: HostRunResult): { computer: string | null; result: HostRunResult } {
    if (!("stderr" in result)) {
        return { computer: null, result };
    }
    const { computer, stderr } = takeComputer(result.stderr);
    return { computer, result: { ...result, stderr } };
}

async function readStatus(probe: Probe, runner: string): Promise<Probed> {
    probe.step = "version unreadable";
    const { computer, result } = apart(
        await probe.contract.run(probe.label, runnerCommand(runner), probe.limits.read()),
    );
    if (result.kind === "succeeded") {
        const wanted = probe.input.runner === null ? probe.input.target : null;
        return { ...readAnswer(probe.label, result.stdout, wanted, runner), computer };
    }
    return {
        state: out(probe.label, statusReason(probe, result), statusFailure(result)),
        schema: null,
        computer,
    };
}

async function probeSteps(probe: Probe): Promise<Probed> {
    const runner = await runnerPath(probe);
    return typeof runner === "string" ? readStatus(probe, runner) : { state: runner, schema: null };
}

// The step the probe is on when its 5 minutes pass fails, which gives the host's reason. A stop
// settles it too; the inventory then drops what it holds.
async function withinDeadline(probe: Probe, work: Promise<Probed>): Promise<Probed> {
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

export function stickyState(sticky: StickyHosts, label: string): HostState | null {
    const schema = sticky.get(label.toLowerCase());
    return schema === undefined ? null : otherSchema(label, schema);
}

async function probeHost(input: InventoryInput, label: string): Promise<Probed> {
    const schema = input.sticky.get(label.toLowerCase());
    if (schema !== undefined) {
        return { state: otherSchema(label, schema), schema };
    }
    const probe = newProbe(input, label);
    const work = probeSteps(probe).catch((error: unknown) => ({
        state: out(label, reasonNow(probe), errorText(error)),
        schema: null,
    }));
    return withinDeadline(probe, work);
}

export async function untilStopped<T>(work: Promise<T>, signal: AbortSignal): Promise<T | null> {
    let stop = () => {};
    const stopped = new Promise<null>((resolve) => {
        stop = () => {
            resolve(null);
        };
        signal.addEventListener("abort", stop, { once: true });
    });
    return Promise.race([work, stopped]).finally(() => {
        signal.removeEventListener("abort", stop);
    });
}

function withSchemas(sticky: StickyHosts, probed: readonly Probed[]): StickyHosts {
    const next = new Map(sticky);
    for (const { state, schema } of probed) {
        if (schema !== null) next.set(state.label.toLowerCase(), schema);
    }
    return next;
}

function withComputer(
    { state, computer = null }: Probed,
    probed: readonly Probed[],
    own: string | null,
): HostState {
    if (computer === null) {
        return state;
    }
    if (computer === own) {
        return { ...state, computer: "own" };
    }
    const first = probed.find((entry) => entry.computer === computer)!.state.label;
    return first === state.label ? state : { ...state, computer: { sameAs: first } };
}

export async function makeInventory(input: InventoryInput): Promise<Inventory> {
    if (input.signal.aborted) {
        return { kind: "aborted" };
    }
    const all = Promise.all(input.hosts.map(async (host) => probeHost(input, host.label)));
    const probed = await untilStopped(all, input.signal);
    if (probed === null || input.signal.aborted) {
        return { kind: "aborted" };
    }
    return {
        kind: "done",
        hosts: probed.map((entry) => withComputer(entry, probed, input.own ?? null)),
        sticky: withSchemas(input.sticky, probed),
    };
}
