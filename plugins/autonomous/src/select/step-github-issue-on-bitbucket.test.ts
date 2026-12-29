// Spec repository-forges, "GitHub issue about a Bitbucket repository": the source of a task is its
// tracker and says nothing of the forge, which is that of the repository's `origin`.

import { rmSync } from "node:fs";

import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { tempState as temporaryState } from "../attempts/test-fixtures.ts";
import type { Exec } from "../exec.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { grillMeStage } from "../stages/grill-me/stage.ts";
import { forgeWorkspace, onForges, readsForge, type ForgeWorkspace } from "./forge-fixtures.ts";
import { githubWorkReader } from "./readers/github.ts";
import { selectStep } from "./step.ts";
import { selectContext } from "./test-fixtures.ts";

const REPOSITORY = "acme/scratch";

let workspace: ForgeWorkspace;
let state: string;

beforeEach(() => {
    workspace = forgeWorkspace();
    state = temporaryState();
    vi.spyOn(grillMeStage, "prerequisites").mockImplementation(readsForge);
});

afterEach(async () => {
    vi.restoreAllMocks();
    rmSync(state, { recursive: true, force: true });
    await workspace.remove();
});

const ISSUE = {
    number: 4,
    title: "Widgets",
    body: "",
    labels: [{ name: "personal" }, { name: "grill-me" }],
    updatedAt: "2026-01-01T00:00:00Z",
    state: "OPEN",
    blockedBy: { nodes: [], totalCount: 0 },
    blocking: { nodes: [], totalCount: 0 },
};

it("reads a GitHub issue with gh and the pull request of its Bitbucket repository with twg", async () => {
    const tracker: string[] = [];
    const gh: Exec = async (args) => {
        tracker.push(args.slice(0, 2).join(" "));
        const listed = args.includes("closed") ? [] : [ISSUE];
        const answer = args[1] === "view" ? { subIssues: { nodes: [] } } : listed;
        return Promise.resolve({ ok: true, stdout: JSON.stringify(answer) });
    };
    // The task has its branch, which changes nothing.
    const git: Exec = async (args) =>
        Promise.resolve({
            ok: true,
            stdout: args.includes("for-each-ref") ? `${args.at(-1)}\n` : "",
        });
    const base = selectContext({
        calls: [],
        readers: [githubWorkReader(gh, { enabled: true, repos: [REPOSITORY] })],
        config: { ...config(), workspace: { root: workspace.root } },
        state,
        git,
    });
    const forge = workspace.forges({ git });

    const result = await selectStep.run(onForges(base, forge.forges));

    expect(result.data.selected).toMatchObject({ source: "github", id: `${REPOSITORY}#4` });
    expect(tracker).toContain("issue view");
    expect(forge.gh).toEqual([]);
    expect(forge.twg).toContain("scratch: pull-requests query");
});
