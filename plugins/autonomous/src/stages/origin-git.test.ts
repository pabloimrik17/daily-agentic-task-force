// Spec repository-forges, "Failure of a forge and of a repository": a fetch from `origin`.

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { ExecResult } from "../exec.ts";
import { forgeWorkspace, type ForgeWorkspace } from "../select/forge-fixtures.ts";
import { originGit, readBranchChange, type BranchChange } from "./openspec-change.ts";
import type { ReadResult } from "./stage.ts";
import type { Forges } from "../pull-request/forges.ts";

let workspace: ForgeWorkspace;

beforeEach(() => {
    workspace = forgeWorkspace();
});

afterEach(async () => workspace.remove());

const DENIED: ExecResult = { ok: false, error: "git failed: Permission denied (publickey)" };

const readChange = async (
    answer: (command: string) => ExecResult,
): Promise<{ read: ReadResult<BranchChange | null>; fetches: string[]; forges: Forges }> => {
    const directory = workspace.path("widgets");
    const commands: string[] = [];
    const git = async (args: string[]): Promise<ExecResult> => {
        const command = args.slice(2).join(" ");
        commands.push(command);
        return Promise.resolve(answer(command));
    };
    const { forges } = workspace.forges({ git });
    const readers = { git, pullRequests: forges.pullRequests(directory) };
    const read = await readBranchChange(originGit(readers), {
        directory,
        base: "main",
        ref: "feature/x",
    });
    return { read, fetches: commands.filter((command) => command.startsWith("fetch")), forges };
};

describe("originGit", () => {
    it("fetches once when the fetch succeeds", async () => {
        const { read, fetches, forges } = await readChange(() => ({ ok: true, stdout: "" }));

        expect(read).toEqual({ ok: true, value: null });
        expect(fetches).toEqual(["fetch origin main feature/x"]);
        expect(forges.failures()).toEqual([]);
    });

    it("records a fetch that fails as a failure of the repository", async () => {
        const { read, fetches, forges } = await readChange((command) =>
            command.startsWith("fetch") ? DENIED : { ok: true, stdout: "" },
        );

        expect(read).toMatchObject({ ok: false, unreadable: true });
        expect(fetches).toEqual(["fetch origin main feature/x", "fetch origin main"]);
        expect(forges.failures()).toMatchObject([
            { forge: "github", repository: { owner: "acme", name: "widgets" } },
        ]);
    });

    it("keeps a branch that origin lacks as a failure of its task alone", async () => {
        const { read, fetches, forges } = await readChange((command) =>
            command.startsWith("fetch") && command.endsWith("feature/x")
                ? { ok: false, error: "git failed: couldn't find remote ref feature/x" }
                : { ok: true, stdout: "" },
        );

        expect(read).toMatchObject({ ok: false, unreadable: true });
        expect(fetches.slice(1)).toEqual(["fetch origin main", "fetch origin feature/x"]);
        expect(forges.failures()).toEqual([]);
    });

    it("goes on when the second try succeeds", async () => {
        const { read, fetches, forges } = await readChange((command) =>
            command === "fetch origin main feature/x" ? DENIED : { ok: true, stdout: "" },
        );

        expect(read).toEqual({ ok: true, value: null });
        expect(fetches.slice(1)).toEqual(["fetch origin main", "fetch origin feature/x"]);
        expect(forges.failures()).toEqual([]);
    });

    it("runs any other command as it is, whether or not it fails", async () => {
        const { read, forges } = await readChange((command) =>
            command.startsWith("diff") ? DENIED : { ok: true, stdout: "" },
        );

        expect(read).toMatchObject({ ok: false, unreadable: true });
        expect(forges.failures()).toEqual([]);
    });
});
