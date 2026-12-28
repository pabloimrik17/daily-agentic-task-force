// The one wait for the run lock (spec stage-sessions, "The wait for the run lock"), shared by every
// caller that waits; each brings its own limit.

import type { LockWait } from "../loop/notices.ts";
import type { Wait } from "../loop/signals.ts";
import { acquireLock } from "./lock.ts";

export interface LockWaitOptions {
    limitMs: number;
    heldAs: string; // written into the lock once it is taken
    stop?: AbortSignal; // ends the wait at once
    onBusy?: (wait: LockWait) => Promise<void>; // told once, at the first refusal from BUSY_AFTER_MS on
}

// `waited` is false when the first try took the lock. `stopped` tells a wait that its stop signal
// ended from a refusal.
type WaitedLock =
    | { ok: true; release: () => Promise<void>; waited: boolean }
    | { ok: false; error: string; stopped: boolean };

const LOCK_POLL_MS = 250;
const BUSY_AFTER_MS = 60_000;

// Stop, try, sleep, in that order, so no lock is taken after a stop was seen. Only a held lock is
// waited for. The time waited is the polls' or the clock's, whichever is longer; the last try is at
// the full wait, and its refusal is the one returned.
export async function lockWhenFree(
    state: string,
    io: { now: () => Date; wait: Wait },
    { limitMs, heldAs, stop, onBusy }: LockWaitOptions,
): Promise<WaitedLock> {
    const started = io.now().getTime();
    let isTold = false;
    for (let polled = 0; ; polled += LOCK_POLL_MS) {
        if (stop?.aborted) {
            return { ok: false, error: "stopped while waiting for the run lock", stopped: true };
        }
        const lock = await acquireLock(state, undefined, undefined, heldAs);
        if (lock.ok) {
            return { ...lock, waited: polled > 0 };
        }
        const waited = Math.max(polled, io.now().getTime() - started);
        if (lock.held === null || waited >= limitMs) {
            return { ok: false, error: lock.error, stopped: false };
        }
        if (!isTold && waited >= BUSY_AFTER_MS) {
            isTold = true;
            const { name, since } = lock.held;
            await onBusy?.({ holder: name, since, until: new Date(started + limitMs) });
        }
        await io.wait(LOCK_POLL_MS, stop);
    }
}
