import type { AutonomousConfig, Source } from "../config.ts";
import type { AuthoredComment } from "../label-triage/trackers/cli-json.ts";
import type { TrackerResult } from "../label-triage/trackers/tracker.ts";
import type { WorkTask } from "../select/types.ts";

export interface RelatedTask {
    id: string;
    title: string;
    state: string;
    url: string | null;
}

export interface ContextLink {
    title: string;
    url: string;
}

export interface TaskContext {
    createdAt: string; // as the tracker prints it
    comments: AuthoredComment[]; // oldest first
    leftOut: { comments: number; url: string } | null; // GitHub only: untrusted authors' comments
    parent: (RelatedTask & { description: string | null }) | null;
    children: RelatedTask[];
    blockedBy: RelatedTask[];
    blocks: RelatedTask[];
    related: RelatedTask[];
    duplicates: RelatedTask[];
    project: string | null; // Linear only
    attachments: ContextLink[]; // Linear only
    pullRequests: ContextLink[]; // GitHub only
    notes: string[]; // what was not read, e.g. "github: dependencies were not read"
}

export interface ContextReader {
    source: Source;
    read: (task: WorkTask) => Promise<TrackerResult<TaskContext>>; // an error names the command that failed
}

type ContextReaders = Record<Source, ContextReader>;

export type ContextReaderFactory = (config: AutonomousConfig) => ContextReaders;
