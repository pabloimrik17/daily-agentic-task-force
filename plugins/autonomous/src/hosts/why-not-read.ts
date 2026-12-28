import type { TaskRef } from "../attempts/record.ts";
import type { AutonomousConfig } from "../config.ts";
import { splitId } from "../select/readers/github.ts";

// Why this host's readers would not list the task, whether or not it is open: its configuration
// leaves it out. Null when it does not.
export function whyNotRead({ sources }: AutonomousConfig, { source, id }: TaskRef): string | null {
    if (!sources[source].enabled) {
        return `${source} is not enabled`;
    }
    if (source !== "github") {
        return null;
    }
    const { repository } = splitId(id);
    return sources.github.repos.includes(repository)
        ? null
        : `sources.github.repos does not list ${repository}`;
}
