import path from "node:path";

import type { AutonomousConfig, Scope } from "../config.ts";
import type { Exec } from "../exec.ts";
import { acceptedScopes, readMachineScope } from "../select/machine-scope.ts";
import { listRepositories } from "../workspace/infer.ts";

interface Facts {
    threshold: number;
    scopes: { accepted: readonly Scope[] } | { error: string };
    sources: {
        linear: { enabled: boolean };
        beads: { enabled: boolean; directory: string };
        github: { enabled: boolean; repos: readonly string[] };
    };
    repositories: string[]; // folder names, so no path of the machine reaches a task's text
}

// Throws when the workspace root cannot be read. An unreadable machine scope is part of the facts:
// the preview still needs the rest.
export const readFacts = async (
    { judgement, sources, workspace }: AutonomousConfig,
    chezmoi: Exec,
): Promise<Facts> => {
    const repositories = await listRepositories(workspace.root);
    const machine = await readMachineScope(chezmoi);
    const { linear, beads, github } = sources;
    return {
        threshold: judgement.threshold,
        scopes: machine.ok ? { accepted: acceptedScopes(machine.scope) } : { error: machine.error },
        sources: {
            linear: { enabled: linear.enabled },
            beads: { enabled: beads.enabled, directory: beads.directory },
            github: { enabled: github.enabled, repos: github.repos },
        },
        repositories: repositories.map((repository) => path.basename(repository)),
    };
};
