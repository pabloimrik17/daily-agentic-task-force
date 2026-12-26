// The adapter of Bitbucket Cloud. It has no operation yet: each one fails as unsupported.

import { answeredBy, CORE_OPERATIONS, REVIEW_OPERATIONS } from "./operations.ts";
import type { ForgePullRequests } from "./port.ts";

const unsupported = (name: string) =>
    Promise.resolve({
        ok: false as const,
        error: `the operation \`${name}\` is not supported on Bitbucket yet`,
    });

const unsupportedOnBitbucket = answeredBy(REVIEW_OPERATIONS, unsupported);

export function bitbucketPullRequests(): ForgePullRequests {
    return { ...answeredBy(CORE_OPERATIONS, unsupported), ...unsupportedOnBitbucket };
}
