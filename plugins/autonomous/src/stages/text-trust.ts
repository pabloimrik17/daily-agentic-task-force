// Who wrote the title and the description a stage would work from. Every stage after the grill stops
// on text that is not trusted; the grill takes it, and its prompt marks it.

import { whyNotTrusted, type TextTrust } from "../trust.ts";
import type { ReadResult, StageContext, StageEnv } from "./stage.ts";

export const TEXT_TRUST_KEY = "textTrust"; // a TextTrust, as JSON

const readTextTrust = async ({ task, readers }: StageEnv): Promise<ReadResult<TextTrust>> => {
    const read = await readers.textTrust.read(task);
    return read.ok
        ? read
        : {
              ok: false,
              error: `cannot read who wrote the text of ${task.source} ${task.id}: ${read.error}`,
              unreadable: true,
          };
};

const contextOf = (trust: TextTrust): { ok: true; value: StageContext } => ({
    ok: true,
    value: { [TEXT_TRUST_KEY]: JSON.stringify(trust) },
});

// Only a GitHub task is ever not trusted, so the fallback is an issue's.
const issueUrl = ({ id, url }: StageEnv["task"]): string =>
    url ?? `https://github.com/${id.replace("#", "/issues/")}`;

export const textTrustFacts = async (env: StageEnv): Promise<ReadResult<StageContext>> => {
    const trust = await readTextTrust(env);
    return trust.ok ? contextOf(trust.value) : trust;
};

// The way to clear it names the description, whose edit also clears a title last changed before it;
// a rename alone would leave the description as it was.
export const trustedText = async (env: StageEnv): Promise<ReadResult<StageContext>> => {
    const trust = await readTextTrust(env);
    if (!trust.ok) {
        return trust;
    }
    const why = whyNotTrusted(trust.value);
    return why === null
        ? contextOf(trust.value)
        : {
              ok: false,
              error: `${why}. See ${issueUrl(env.task)} to clear it: review the text and edit the description, or grill the task again`,
          };
};
