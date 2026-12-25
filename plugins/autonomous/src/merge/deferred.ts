// Whether an attempt's directory holds the record of the answer `later` (spec stage-sessions, "A
// deferred merge completes its attempt"; design D6): what answer mode writes in the open
// ready-to-merge attempt, and what a deferred marker needs besides the tracker check.

import type { Result } from "../result.ts";
import { readTransitioned } from "../transition/transitioned.ts";
import { LATER } from "./value.ts";

export async function answeredLater(dir: string): Promise<Result<boolean>> {
    const read = await readTransitioned(dir);
    if (!read.ok) {
        return read;
    }
    const { answer } = read.value ?? { answer: [] };
    return { ok: true, value: answer.length === 1 && answer[0] === LATER };
}
