// Holds are never read here: a held release is not the target, because a check that reports it as
// held leaves the target at the version of the copy that runs.

import type { UpdateCheck } from "../update/types.ts";

export function targetVersion(check: UpdateCheck | null, running: string): string {
    if (check === null) return running;
    if (check.outcome === "current" || check.outcome === "installed") {
        return check.installed?.version ?? running;
    }
    return running;
}
