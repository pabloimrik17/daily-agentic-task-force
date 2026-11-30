// The `--update-check` output: its outcome line and root, or the whole document.

import type { UpdateCheck } from "./types.ts";

export function renderUpdateText(check: UpdateCheck): string {
    return `${check.line}\nroot: ${check.root}`;
}

export function renderUpdateJson(check: UpdateCheck): string {
    return JSON.stringify(check, null, 2);
}
