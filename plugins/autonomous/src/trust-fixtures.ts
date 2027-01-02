import type { TextTrustReader, TextTrustReaders } from "./context/types.ts";
import { TRUSTED_TEXT, type TextTrust } from "./trust.ts";

// Answers the same for every source, or fails with `answer` when it is a string. Each read goes to
// `calls`.
export const fakeTextTrust = (
    answer: TextTrust | string = TRUSTED_TEXT,
    calls: string[] = [],
): TextTrustReaders => {
    const reader: TextTrustReader = {
        read: async ({ id }) => {
            calls.push(`textTrust:${id}`);
            return Promise.resolve(
                typeof answer === "string"
                    ? { ok: false, error: answer }
                    : { ok: true, value: answer },
            );
        },
    };
    return { beads: reader, github: reader, linear: reader };
};
