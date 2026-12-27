// The status answer fetches only for a task whose branch no attempt record gives: a fetch may take
// as long as the whole answer is given.

import { afterEach, beforeEach, expect, it } from "vitest";

import { writeRecord } from "../attempts/state.ts";
import { fakeSessions, record, resolverOf } from "../attempts/test-fixtures.ts";
import type { Exec } from "../exec.ts";
import { config, trackers } from "../label-triage/test-fixtures.ts";
import { openUsageSource } from "../quota-gate/openusage.ts";
import { ANA, fakeExec, fakeLogin, limits } from "../quota-gate/test-fixtures.ts";
import type { RunContext } from "../runner.ts";
import {
    fakeChezmoi,
    fakePullRequests,
    locatedReader,
    selectContext,
    type SelectWorkspace,
    selectWorkspace,
    workTask,
} from "../select/test-fixtures.ts";
import { writeCopy } from "../update/fixtures/fake-cache.ts";
import { answerHostRequest } from "./answer.ts";
import { ATTEMPT, STATUS, TASK } from "./request-fixtures.ts";

let machine: SelectWorkspace;

beforeEach(() => {
    machine = selectWorkspace();
});

afterEach(() => machine.remove());

it("a task in review with an attempt record: answered with no fetch", async () => {
    const made = record();
    await writeRecord(
        machine.state,
        record({
            id: ATTEMPT,
            task: { ...TASK, title: "A task" },
            stage: "implement",
            state: "completed",
            workspace: { ...made.workspace, branch: "feature/recorded" },
        }),
    );
    const calls: string[] = [];
    const tasks = [
        workTask("linear", TASK.id, ["personal", "AFK", "external-review"], { title: "A task" }),
    ];
    const base = selectContext({
        calls,
        readers: [locatedReader("linear", tasks, calls)],
        workspace: machine,
        trackers: trackers(calls, { linear: tasks }),
        chezmoi: fakeChezmoi({ machineType: "work" }, calls),
        config: config(),
        pullRequests: fakePullRequests(calls),
        git: () => Promise.resolve({ ok: true, stdout: "" }),
        args: { apply: true },
    });
    // Around the context's own git, which answers a fetch without a word.
    const git: Exec = (args, input) => {
        calls.push(`git ${args.join(" ")}`);
        return base.io.git(args, input);
    };
    const ctx: RunContext = {
        ...base,
        io: {
            ...base.io,
            git,
            sessions: () => resolverOf(fakeSessions({ calls })),
            login: fakeLogin(ANA),
            quota: openUsageSource(fakeExec(limits({}))),
        },
    };

    const given = await answerHostRequest(JSON.stringify(STATUS), {
        ctx,
        now: () => ctx.now,
        copyDir: await writeCopy(machine.state, "3.9.0"),
        openspecIn: () => () => Promise.resolve({ ok: false, error: "unused" }),
    });

    expect(given).toMatchObject({ ok: true, tasks: [{ task: { id: TASK.id } }] });
    expect(calls).toContain("pr find feature/recorded");
    expect(calls.filter((call) => /^git .*\bfetch\b/.test(call))).toEqual([]);
});
