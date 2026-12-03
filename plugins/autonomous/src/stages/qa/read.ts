// Spec qa-stage, "QA prerequisites" and "Only the transition marks the pull request ready": QA runs
// on the draft. The check only reads: it never converts a pull request to a draft, and never marks
// one ready.

import { type Check, contextValue, requiredPullRequest } from "../openspec-stage.ts";
import type { StageContext } from "../stage.ts";

export const QA_PULL_REQUEST_KEY = "qaPullRequest";

const STAGE = "qa";

// What the prompt names of the pull request besides its number: the base the change is compared
// with, and the head commit when the attempt launched.
export interface QaPullRequest {
    base: string; // the pull request's base branch, which need not be the default branch
    head: string; // the head commit's id
}

export const draftCheck: Check = async ({ readers }, read) => {
    const { number } = requiredPullRequest(read, STAGE);
    const state = await readers.pullRequests.state(number);
    if (!state.ok) {
        return {
            ok: false,
            error: `cannot read the state of pull request #${number}: ${state.error}`,
            unreadable: true,
        };
    }
    if (!state.value.draft) {
        return {
            ok: false,
            error: `pull request #${number} is ready for review: QA runs on a draft, so it is left as it is`,
        };
    }
    const value: QaPullRequest = { base: state.value.base, head: state.value.head.sha };
    return { ok: true, value: { [QA_PULL_REQUEST_KEY]: JSON.stringify(value) } };
};

export function qaPullRequestOf(context: StageContext): QaPullRequest {
    return JSON.parse(contextValue(context, STAGE, QA_PULL_REQUEST_KEY)) as QaPullRequest;
}
