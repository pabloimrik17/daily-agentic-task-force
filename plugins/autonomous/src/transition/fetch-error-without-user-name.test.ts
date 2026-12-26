import { rmSync } from "node:fs";

import { afterEach, expect, it } from "vitest";

import type { TaskRef } from "../attempts/record.ts";
import { type Exec, toExecResult } from "../exec.ts";
import { pushed } from "../publish/prepare.ts";
import type { PullRequests } from "../pull-request/port.ts";
import { originGit, readBranchChange } from "../stages/openspec-change.ts";
import { guardsOnLeaving } from "./guards.ts";
import { BRANCH, stateWithWorkspace, workTools } from "./test-fixtures.ts";

const TASK: TaskRef = { source: "linear", id: "DOT-121" };
const HOST = "git.example.com";

// What git prints for a fetch over HTTPS with a user name in the URL and nobody to ask.
const STDERR = `fatal: could not read Password for 'https://someone@${HOST}': terminal prompts disabled\n`;

const kept: string[] = [];

afterEach(() => {
    for (const directory of kept.splice(0)) {
        rmSync(directory, { recursive: true, force: true });
    }
});

const failingFetch: Exec = (args, input) =>
    args.includes("fetch")
        ? Promise.resolve(
              toExecResult(
                  "git",
                  1_000,
                  Object.assign(new Error("Command failed"), { code: 128, cmd: "git fetch" }),
                  "",
                  STDERR,
              ),
          )
        : workTools().git(args, input);

function expectNoUserName(text: string): void {
    expect(text).toContain(HOST);
    expect(text).not.toContain("someone");
}

it("leaving a stage reports a failed fetch without the user name of the remote URL", async () => {
    const { state, workspace } = await stateWithWorkspace(TASK);
    kept.push(state, workspace);
    const tools = { ...workTools(), git: failingFetch };

    expectNoUserName((await guardsOnLeaving("implement", TASK, state, tools)).join("\n"));
});

it("the check of the pushed commits reports a failed fetch without the user name of the remote URL", async () => {
    expectNoUserName((await pushed("/work/tree", BRANCH, failingFetch)) ?? "");
});

it.each([
    ["the default branch", { ok: false, error: "no network" }],
    ["the branch of the task alone", { ok: true, value: undefined }],
])(
    "reading the change of a branch reports a failed fetch of %s without the user name of the remote URL",
    async (_case, fetchedBase) => {
        const pullRequests = {
            fetchBase: () => Promise.resolve(fetchedBase),
        } as unknown as PullRequests;
        const read = await readBranchChange(originGit({ git: failingFetch, pullRequests }), {
            directory: "/work/tree",
            base: "main",
            ref: BRANCH,
        });

        expectNoUserName(read.ok ? "" : read.error);
    },
);
