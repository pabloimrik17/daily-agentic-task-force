// The only way the plugin reaches a host other than the local one, named by its Rex label. It never
// creates, observes or removes the loop's sessions.

// Each reason names the host.
export type HostFailure = (
    | { kind: "unreachable"; reason: string }
    | { kind: "timed-out"; reason: string } // names the operation and the caller's limit
    | { kind: "error"; reason: string }
) &
    NotStarted;

// `false` when the command certainly never started on the host; absent when it may have.
export interface NotStarted {
    started?: false;
}

export type HostRunResult =
    | HostFailure
    | { kind: "succeeded"; stdout: string; stderr: string }
    | { kind: "failed"; code: number; stdout: string; stderr: string };

export type CopyResult = HostFailure | { kind: "succeeded" };

// A path on the host is relative to its home directory unless it is absolute.
export interface HostContract {
    run: (label: string, argv: readonly string[], limitMs: number) => Promise<HostRunResult>;
    copyTo: (label: string, local: string, remote: string, limitMs: number) => Promise<CopyResult>;
    copyFrom: (
        label: string,
        remote: string,
        local: string,
        limitMs: number,
    ) => Promise<CopyResult>;
}
