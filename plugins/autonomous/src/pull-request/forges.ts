// The pull requests of a directory, on whichever forge holds its repository (design D1 of
// choose-forge-per-repository). One object lives as long as one run of the pipeline, and so do the
// origins it read and the failures it met.

import { tmpdir } from "node:os";

import { CLI_TIMEOUT_MS, execCommand, type Exec } from "../exec.ts";
import type { Wait } from "../read-back.ts";
import type { Result } from "../result.ts";
import { bitbucketPullRequests } from "./bitbucket.ts";
import { isOlder, versionFailure, versionIn } from "./cli-version.ts";
import {
    causeOf,
    createForgeFailures,
    GH,
    reasonOf,
    TWG,
    type ForgeCli,
    type ForgeFailure,
} from "./failures.ts";
import { forgeCalls, type ForgeCalls, type ReadLog } from "./forge-calls.ts";
import {
    resolveForge,
    type ForgeName,
    type ForgeRepository,
    type ForgeResolution,
} from "./forge.ts";
import { gitHubPullRequests } from "./github.ts";
import { gitOperations, hookedGit } from "./git-operations.ts";
import { answeredBy, CORE_OPERATIONS, perform, REVIEW_OPERATIONS } from "./operations.ts";
import type { ForgePullRequests, PullRequestsFactory } from "./port.ts";

interface ForgeTraits {
    label: "GitHub" | "Bitbucket";
    supports: (stage: string) => boolean;
    labels: boolean; // whether its pull requests have labels
}

export interface Forges {
    pullRequests: PullRequestsFactory;
    // The same, but a read of a forge or a repository that has already failed fails again at once,
    // with no command. Writes and local Git commands run as ever.
    selecting: PullRequestsFactory;
    resolve: (directory: string) => Promise<ForgeResolution>;
    failureOf: (directory: string) => Promise<ForgeFailure | null>; // null for an origin on no known forge
    failures: () => ForgeFailure[];
    traits: (forge: ForgeName) => ForgeTraits;
}

interface ForgeExecs {
    git: Exec; // run with `-C <directory>`
    hooked: Exec;
    ssh: Exec;
    gh: (directory: string) => Exec; // `gh` reads its repository from its working directory
    twg: (directory: string) => Exec;
    wait?: Wait; // between the reads of a merge state that is still UNKNOWN
}

const BITBUCKET_STAGES: ReadonlySet<string> = new Set([
    "grill-me",
    "proposal",
    "implement",
    "verify",
]);

const TRAITS: Record<ForgeName, ForgeTraits> = {
    github: { label: "GitHub", supports: () => true, labels: true },
    bitbucket: {
        label: "Bitbucket",
        supports: (stage) => BITBUCKET_STAGES.has(stage),
        labels: false,
    },
};

const cliExecs = (): ForgeExecs => ({
    git: execCommand("git"),
    hooked: hookedGit(),
    ssh: execCommand("ssh"),
    gh: (directory) => execCommand("gh", CLI_TIMEOUT_MS, { cwd: directory }),
    twg: (directory) => execCommand("twg", CLI_TIMEOUT_MS, { cwd: directory }),
});

// The version of a CLI that is too old, or null; read once, however often it is asked for. The
// temporary directory, because that of a failed read may be gone.
const outdated = (cli: ForgeCli, exec: () => Exec): (() => Promise<string | null>) => {
    const read = async (): Promise<string | null> => {
        const printed = await exec()(["--version"]);
        const found = printed.ok ? versionIn(printed.stdout, cli.version) : null;
        return found !== null && isOlder(found, cli.oldest) ? found : null;
    };
    let version: Promise<string | null> | undefined;
    return async () => (version ??= read());
};

// A directory, and the repository that its origin names. `selecting`: a known failure is final.
interface Site {
    directory: string;
    repository: ForgeRepository;
    selecting: boolean;
}

export const createForges = (execs: ForgeExecs = cliExecs()): Forges => {
    const failures = createForgeFailures();
    const resolutions = new Map<string, Promise<ForgeResolution>>();
    const outdatedGh = outdated(GH, () => execs.gh(tmpdir()));
    let twgVersion: ReturnType<typeof versionFailure> | undefined;

    const resolve = async (directory: string): Promise<ForgeResolution> => {
        const resolution = resolutions.get(directory) ?? resolveForge(execs, directory);
        resolutions.set(directory, resolution);
        return resolution;
    };

    const recordedFailure = ({ repository, selecting }: Site): string | null =>
        selecting ? (failures.of(repository)?.reason ?? null) : null;

    const gitHubReads = (site: Site): ReadLog => ({
        failure: () => recordedFailure(site),
        async failed(read, error): Promise<string> {
            const cause = causeOf(GH, read);
            const old = cause === "repository" ? await outdatedGh() : null;
            const failure =
                old === null
                    ? { cause, reason: reasonOf(GH, cause, error) }
                    : {
                          cause: "cli-version" as const,
                          reason: reasonOf(
                              GH,
                              "cli-version",
                              `${error}; gh ${old} is older than ${GH.oldest}`,
                          ),
                      };
            failures.record(site.repository, failure);
            return failure.reason;
        },
    });

    // Outside every checkout, so that there is no repository for `twg` to infer.
    const twg = (site: Site): ForgeCalls => {
        const { repository } = site;
        const exec = execs.twg(tmpdir());
        return forgeCalls({
            cli: TWG,
            exec,
            // Whatever command met it, a write included, no other one can run.
            async unusable() {
                const failure = await (twgVersion ??= versionFailure(TWG, exec));
                if (failure !== null) {
                    failures.record(repository, failure);
                }
                return failure?.reason ?? null;
            },
            reads: {
                failure: () => recordedFailure(site),
                failed(read, error): string {
                    const cause = causeOf(TWG, read);
                    const reason = reasonOf(TWG, cause, error);
                    failures.record(repository, { cause, reason });
                    return reason;
                },
            },
        });
    };

    const adapters: Record<ForgeName, (site: Site) => ForgePullRequests> = {
        github: (site) => {
            const exec = execs.gh(site.directory);
            return gitHubPullRequests(
                forgeCalls({ cli: GH, exec, reads: gitHubReads(site) }),
                execs.wait,
            );
        },
        bitbucket: (site) => bitbucketPullRequests(twg(site), site),
    };

    // A fetch talks to the repository's origin, so its failure is one of that repository. With no
    // known forge there is nobody to set aside, and it stays a plain Git command.
    const fetching =
        (directory: string, isSelecting: boolean) =>
        async (fetch: () => Promise<Result<void>>): Promise<Result<void>> => {
            const origin = await resolve(directory);
            if (origin.kind !== "known") {
                return fetch();
            }
            const { repository } = origin;
            const failure = recordedFailure({ directory, repository, selecting: isSelecting });
            if (failure !== null) {
                return { ok: false, error: failure };
            }
            const fetched = await fetch();
            if (!fetched.ok) {
                failures.record(repository, { cause: "repository", reason: fetched.error });
            }
            return fetched;
        };

    const adapterOf = async (
        directory: string,
        isSelecting: boolean,
    ): Promise<Result<ForgePullRequests>> => {
        const origin = await resolve(directory);
        if (origin.kind !== "known") {
            return { ok: false, error: origin.kind === "unknown" ? origin.reason : origin.error };
        }
        const { repository } = origin;
        return {
            ok: true,
            value: adapters[repository.forge]({ directory, repository, selecting: isSelecting }),
        };
    };

    const factory =
        (isSelecting: boolean): PullRequestsFactory =>
        (directory) => ({
            ...gitOperations(execs, directory, fetching(directory, isSelecting)),
            ...answeredBy([...CORE_OPERATIONS, ...REVIEW_OPERATIONS], async (name, args) => {
                const adapter = await adapterOf(directory, isSelecting);
                return adapter.ok ? perform(adapter.value, name, args) : adapter;
            }),
        });

    return {
        pullRequests: factory(false),
        selecting: factory(true),
        resolve,
        async failureOf(directory): Promise<ForgeFailure | null> {
            const origin = await resolve(directory);
            return origin.kind === "known" ? failures.of(origin.repository) : null;
        },
        failures: failures.all,
        traits: (forge) => TRAITS[forge],
    };
};
