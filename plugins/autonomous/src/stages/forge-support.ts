// What every stage but `test` needs of a repository: a known forge that supports the stage. Read
// from the `origin` remote with local commands, so it comes before any read of the forge.

import type { Forges } from "../pull-request/forges.ts";
import type { RepositoryPrerequisites, StageId } from "./stage.ts";

export const forgeSupport = async (
    forges: Pick<Forges, "resolve" | "traits">,
    stage: StageId,
    repository: string,
): Promise<RepositoryPrerequisites> => {
    if (stage === "test") {
        return { ok: true };
    }
    const origin = await forges.resolve(repository);
    if (origin.kind === "unreadable") {
        return { ok: false, reason: origin.error, unreadable: true };
    }
    if (origin.kind === "unknown") {
        return { ok: false, reason: origin.reason };
    }
    const { label, supports } = forges.traits(origin.repository.forge);
    return supports(stage)
        ? { ok: true }
        : { ok: false, reason: `${stage} is not supported on ${label} yet` };
};
