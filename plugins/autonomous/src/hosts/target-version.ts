// The version the host inventory brings every host to (spec host-inventory, "The target
// version"). Holds are never read here: a held release is not the target, because a check
// that reports it as held leaves the target at the version of the copy that runs.

import type { UpdateCheck } from "../update/types.ts";

// check is null until the loop has run its first update check. A current or installed check
// moves the target to the install it read; every other outcome, and a check that read no
// install, keeps the version of the copy that runs.
export function targetVersion(check: UpdateCheck | null, running: string): string {
    if (check === null) return running;
    if (check.outcome === "current" || check.outcome === "installed") {
        return check.installed?.version ?? running;
    }
    return running;
}
