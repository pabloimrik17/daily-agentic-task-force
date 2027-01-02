// The push of what a host wrote to Beads, and the line a command run there ends with.

import { pushBeads } from "../label-triage/trackers/beads-push.ts";
import type { BeadsSync } from "../label-triage/trackers/beads-sync.ts";
import { oneLine } from "../update/install.ts";
import { clearUnpushedIf, readUnpushedNote } from "./record.ts";

export type UnpushedPush =
    | { outcome: "nothing to push" }
    // `uncleared`: why the record could not be cleared, so the next push is made again.
    | { outcome: "pushed"; retried: boolean; uncleared?: string }
    | { outcome: "failed"; reason: string };

const messageOf = (error: unknown): string =>
    Error.isError(error) ? error.message : String(error);

const clearFailure = async (state: string, token: string): Promise<string | undefined> => {
    try {
        await clearUnpushedIf(state, token);
        return undefined;
    } catch (error) {
        return messageOf(error);
    }
};

// The note is read before the push, so a write made during it keeps its record, and so does one that
// may have been running when it started. A `sync` of null stands for Beads not enabled, or no sync
// wired.
const pushRecorded = async (
    state: string,
    sync: BeadsSync | null,
    left: () => number,
    now: () => Date,
): Promise<UnpushedPush> => {
    const note = await readUnpushedNote(state, now);
    if (note === null) {
        return { outcome: "nothing to push" };
    }
    if (sync === null) {
        return { outcome: "failed", reason: "Beads is not enabled on this machine" };
    }
    const pushed = await pushBeads(sync, { left });
    if (pushed.result === "failed") {
        return { outcome: "failed", reason: pushed.error };
    }
    const uncleared = note.isWriting ? undefined : await clearFailure(state, note.token);
    return pushed.result === "no-remote"
        ? { outcome: "nothing to push" }
        : {
              outcome: "pushed",
              retried: pushed.retried,
              ...(uncleared !== undefined && { uncleared }),
          };
};

export const pushUnpushed = async (
    state: string,
    sync: BeadsSync | null,
    left: () => number,
    now: () => Date = () => new Date(),
): Promise<UnpushedPush> => {
    try {
        return await pushRecorded(state, sync, left, now);
    } catch (error) {
        return { outcome: "failed", reason: messageOf(error) };
    }
};

// Null when there is nothing to tell.
export const pushLine = (push: UnpushedPush): string | null => {
    if (push.outcome === "nothing to push") {
        return null;
    }
    if (push.outcome === "failed") {
        return oneLine(
            `Beads: the push failed: ${push.reason} · the loop does not see this change yet; the next command or iteration pushes again`,
        );
    }
    return push.uncleared === undefined
        ? "Beads: pushed from this machine"
        : oneLine(
              `Beads: pushed from this machine · the record of it could not be cleared, so the next push is made again: ${push.uncleared}`,
          );
};
