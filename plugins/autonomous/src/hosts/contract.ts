// The host contract (spec host-contract; design D1): the only way the plugin reaches a host other
// than the local one, named by its Rex label. It is separate from the session manager's contract
// and never creates, observes or removes the loop's sessions. Every operation is bounded by a
// limit its caller sets.

// Why an operation gave no answer. Each reason names the host.
export type HostFailure =
    | { kind: "unreachable"; reason: string } // Rex could not reach the host or its server
    | { kind: "timed-out"; reason: string } // names the operation and the caller's limit
    | { kind: "error"; reason: string }; // any other failure, such as a missing exit code file

export type HostRunResult =
    | { kind: "succeeded"; stdout: string; stderr: string } // the command exited 0
    | { kind: "failed"; code: number; stdout: string; stderr: string } // it exited non-zero
    | HostFailure;

export type CopyResult = { kind: "succeeded" } | HostFailure;

// A path on the host is relative to its home directory unless it is absolute.
export interface HostContract {
    run(label: string, argv: readonly string[], limitMs: number): Promise<HostRunResult>;
    copyTo(label: string, local: string, remote: string, limitMs: number): Promise<CopyResult>;
    copyFrom(label: string, remote: string, local: string, limitMs: number): Promise<CopyResult>;
}
