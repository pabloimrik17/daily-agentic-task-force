import type { HostContract, HostRunResult } from "../hosts/contract.ts";
import type { HostState } from "../hosts/inventory.ts";
import { parseHostRequest, type HostRequest, type StatusAnswer } from "../hosts/request.ts";
import type { PushReport } from "../hosts/request-beads.ts";
import { answers, ATTEMPT, status, TASK } from "../hosts/request-fixtures.ts";
import type { LaunchStatus } from "../hosts/request-status.ts";
import type { IterationHost, StatusReply } from "./iteration-hosts.ts";
import { createPointer, readPointers, updatePointer, type Pointer } from "./pointers.ts";

export { ATTEMPT };

// Open on `host` for `linear:DOT-9` at `implement`; with `attempt`, as a host that started it left it.
export async function dispatched(
    state: string,
    changes: Partial<
        Pick<Pointer, "launch" | "host" | "task" | "stage" | "attempt" | "state">
    > = {},
): Promise<Pointer> {
    const {
        launch = "launch-1",
        host = "studio",
        stage = "implement",
        attempt = ATTEMPT,
    } = changes;
    const task = changes.task ?? { ...TASK, title: "Dispatch" };
    const created = await createPointer(
        state,
        { host, task, stage },
        { newId: () => launch, now: () => new Date("2026-09-23T11:00:00.000Z") },
    );
    return attempt === null
        ? created
        : updatePointer(state, launch, {
              attempt,
              session: true,
              state: changes.state ?? "started",
          });
}

export async function pointersOf(state: string): Promise<Pointer[]> {
    const read = await readPointers(state);
    if (!read.ok) {
        throw new Error(read.error);
    }
    return read.value;
}

export const hostIn = (label: string): HostState => ({
    label,
    state: "in",
    version: "3.9.0",
    scope: "work",
    email: "person@example.com",
    runner: "/opt/autonomous/src/run.ts",
});

export const hostOut = (
    label: string,
    reason: Extract<HostState, { state: "out" }>["reason"],
): HostState => ({ label, state: "out", reason, detail: "", runner: "/opt/autonomous/src/run.ts" });

export const answered = (changes: Partial<StatusAnswer> = {}): StatusReply => ({
    kind: "answered",
    answer: status(changes),
});

export const asleep = (label: string) =>
    ({ kind: "unreachable", reason: `${label}: no answer within 120 s` }) satisfies StatusReply;

export function iterationHost(
    label: string,
    pointers: readonly Pointer[],
    reply: StatusReply | null,
    inventory: HostState | null = hostIn(label),
): IterationHost {
    return { label, inventory, pointers, status: reply === null ? null : Promise.resolve(reply) };
}

type Told = StatusAnswer | HostRunResult;

const succeeded = (stdout: string): HostRunResult => ({ kind: "succeeded", stdout, stderr: "" });

export const pushAnswer = (report: PushReport): object => ({ ...answers, op: "push", ...report });

const noPush = (): never => {
    throw new Error("no push was expected");
};

// The host contract of hosts that answer `status` requests with what `tell` gives, `push` ones with
// what `push` gives, and the inventory's status command as one that is in.
export function answeringHosts(
    tell: (label: string, launches: string[]) => Told | Promise<Told>,
    push: (label: string) => PushReport | Promise<PushReport> = noPush,
) {
    const requests: { label: string; request: HostRequest }[] = [];
    const unused = async () =>
        Promise.resolve({ kind: "error" as const, reason: "no copies here" });
    const contract: HostContract = {
        run: async (label, argv) => {
            if (argv.every((word) => !word.includes("--host-request"))) {
                return succeeded(HOST_STATUS);
            }
            const parsed = parseHostRequest(argv.at(-1) ?? "");
            if (parsed.kind !== "request") {
                throw new Error(`not a request: ${argv.at(-1)}`);
            }
            const { request } = parsed;
            requests.push({ label, request });
            if (request.op === "push") {
                return succeeded(JSON.stringify(pushAnswer(await push(label))));
            }
            if (request.op !== "status") {
                throw new Error(`not a status request: ${argv.at(-1)}`);
            }
            const told = await tell(label, request.launches);
            return "schema" in told ? succeeded(JSON.stringify(told)) : told;
        },
        copyTo: unused,
        copyFrom: unused,
    };
    return { contract, requests };
}

const HOST_STATUS = JSON.stringify({
    schema: "autonomous.host-status.v1",
    version: "3.9.0",
    login: { ok: true, email: "person@example.com" },
    scope: { ok: true, scope: "work" },
    quota: { outcome: "advance", reason: "" },
});

export const noneOf = (launches: readonly string[]): LaunchStatus[] =>
    launches.map((launch) => ({ launch, kind: "none" }));
