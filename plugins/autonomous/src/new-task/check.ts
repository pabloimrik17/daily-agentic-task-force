import type { AutonomousConfig, Scope, Source } from "../config.ts";
import type { Exec } from "../exec.ts";
import { whyNotRead } from "../hosts/why-not-read.ts";
import { repositoryChecks } from "../select/candidates.ts";
import { acceptedScopes, readMachineScope } from "../select/machine-scope.ts";
import type { WorkTask } from "../select/types.ts";
import { inferRepository, listRepositories } from "../workspace/infer.ts";

export const NEW_TASK_STAGES = ["grill-me", "proposal"] as const;

interface Destination {
    source: Source;
    project: string | null; // Linear
    labels: string[]; // Beads
    repository: string | null; // GitHub "owner/name"
}

export interface CheckInput {
    destination: Destination;
    stage?: (typeof NEW_TASK_STAGES)[number];
    scope?: Scope;
}

type CheckResult =
    | { ok: true; repository: string; inferredFrom: string }
    | { ok: false; reasons: string[] };

// The task as `launch` would read it once created, so its own functions can judge it.
const taskAt = ({ source, project, labels, repository }: Destination): WorkTask => ({
    source,
    id: repository === null ? "new" : `${repository}#0`,
    title: "",
    description: null,
    labels,
    status: "",
    updatedAt: "",
    closed: false,
    priority: null,
    blocks: [],
    blockedBy: [],
    children: null,
    childCount: null,
    project,
    repository,
    bug: false,
});

const scopeRefusal = async (scope: Scope, chezmoi: Exec): Promise<string | null> => {
    const machine = await readMachineScope(chezmoi);
    if (!machine.ok) {
        return machine.error;
    }
    const accepted = acceptedScopes(machine.scope);
    return accepted.includes(scope)
        ? null
        : `this machine does not accept ${scope}, only ${accepted.join(", ")}`;
};

// Every refusal is reported at once. Throws when the workspace root cannot be read.
export const checkNewTask = async (
    { destination, stage, scope }: CheckInput,
    config: AutonomousConfig,
    chezmoi: Exec,
): Promise<CheckResult> => {
    const task = taskAt(destination);
    const repositories = await listRepositories(config.workspace.root);
    const inferred = inferRepository(task, repositories);
    const reasons: string[] = [];

    const unread = whyNotRead(config, task);
    if (unread !== null) {
        reasons.push(unread);
    }
    if (!inferred.ok) {
        reasons.push(inferred.reason);
    } else if (stage !== undefined) {
        const held = await repositoryChecks(repositories).prerequisites(stage, inferred.repository);
        if (!held.ok) {
            reasons.push(held.reason);
        }
    }
    const refused = scope === undefined ? null : await scopeRefusal(scope, chezmoi);
    if (refused !== null) {
        reasons.push(refused);
    }

    return inferred.ok && reasons.length === 0 ? inferred : { ok: false, reasons };
};
