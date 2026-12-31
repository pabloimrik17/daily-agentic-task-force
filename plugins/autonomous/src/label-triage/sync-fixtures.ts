// A fake Beads sync for the triage phase's tests: it records each call, so a test can assert
// that a database with no remote was never pulled, and the order against the tracker's calls.

import type { BeadsSync, PullResult } from "./trackers/beads-sync.ts";
import type { TrackerResult } from "./trackers/tracker.ts";

export interface FakeSyncOptions {
    remotes?: TrackerResult<boolean>; // default: the database has a remote
    pull?: PullResult; // default: the pull succeeds
    onPull?: () => void; // what a pull that succeeds brings, before it answers
}

// `calls` may be the array the fake trackers write to; each call is recorded as `beads-sync:<name>`.
export function fakeBeadsSync(calls: string[], options: FakeSyncOptions = {}): BeadsSync {
    return {
        remotes: async () => {
            calls.push("beads-sync:remotes");
            return Promise.resolve(options.remotes ?? { ok: true, value: true });
        },
        pull: async () => {
            calls.push("beads-sync:pull");
            const pulled = options.pull ?? { ok: true };
            if (pulled.ok) {
                options.onPull?.();
            }
            return Promise.resolve(pulled);
        },
        push: async () => {
            calls.push("beads-sync:push");
            return Promise.resolve({ ok: true });
        },
    };
}
