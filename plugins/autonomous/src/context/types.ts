import type { AutonomousConfig, Source } from "../config.ts";
import type { AuthoredComment } from "../label-triage/trackers/cli-json.ts";
import type { TrackerResult, TrackerTask } from "../label-triage/trackers/tracker.ts";
import type { WorkTask } from "../select/types.ts";
import type { TextTrust } from "../trust.ts";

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
    areTitlesQuoted: boolean; // GitHub only: a stranger may have written a related task's title
}

export interface ContextReader {
    source: Source;
    read: (task: WorkTask) => Promise<TrackerResult<TaskContext>>; // an error names the command that failed
}

type ContextReaders = Record<Source, ContextReader>;

export type ContextReaderFactory = (config: AutonomousConfig) => ContextReaders;

// Who wrote a task's text. The verdict holds for the title and description given: when the tracker
// holds others by now, the read fails.
export interface TextTrustReader {
    read: (
        task: Pick<TrackerTask, "id" | "title" | "description">,
    ) => Promise<TrackerResult<TextTrust>>; // an error names the command that failed
}

export type TextTrustReaders = Record<Source, TextTrustReader>;

export type TextTrustReaderFactory = () => TextTrustReaders;
