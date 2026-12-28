// Which computer and state directory a runner works on, so that two labels for the same one, or the
// loop's own machine among its hosts, can be told. It is compared in memory and never shown.

import type { Exec } from "../exec.ts";

const MARK = "autonomous-computer:";

// For `sh`, one marked line on stderr: the operating system's own id and the state directory, as
// `resolveStateDir` finds it, with its links resolved. Nothing when either cannot be read.
export const TELL_COMPUTER = [
    `id=$(/usr/sbin/ioreg -rd1 -c IOPlatformExpertDevice 2>/dev/null | sed -n 's/.*"IOPlatformUUID" = "\\([^"]*\\)".*/\\1/p')`,
    `[ -n "$id" ] || id=$(cat /etc/machine-id 2>/dev/null)`,
    `state="\${AUTONOMOUS_STATE:-\${XDG_STATE_HOME:-$HOME/.local/state}/autonomous}"`,
    `real=$(cd "$state" 2>/dev/null && pwd -P)`,
    `[ -n "$id" ] && printf '%s %s %s\\n' '${MARK}' "$id" "\${real:-$state}" >&2`,
].join("; ");

// What the host told of itself, and the rest of its stderr.
export function takeComputer(stderr: string): { computer: string | null; stderr: string } {
    const marked = new RegExp(`${MARK} (.*)\\r?\\n?`, "g");
    const [told] = stderr.matchAll(marked);
    return { computer: told?.[1]?.trim() ?? null, stderr: stderr.replaceAll(marked, "") };
}

export async function ownComputer(sh: Exec): Promise<string | null> {
    const told = await sh(["-c", `exec 2>&1; ${TELL_COMPUTER}`]);
    return told.ok ? takeComputer(told.stdout).computer : null;
}
