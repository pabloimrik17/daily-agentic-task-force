import path from "node:path";

import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { execCommand, type Exec } from "../exec.ts";
import { gitSync, temporaryDirectories } from "../stages/test-fixtures.ts";
import { resolveForge } from "./forge.ts";

const directories = temporaryDirectories("forge-global-origin");

beforeEach(() => {
    for (const name of Object.keys(process.env)) {
        if (name.startsWith("GIT_")) {
            vi.stubEnv(name, undefined);
        }
    }
});

afterEach(async () => {
    vi.unstubAllEnvs();
    await directories.removeAll();
});

const ssh: Exec = async () => Promise.reject(new Error("no host to ask ssh about"));

// `git remote` lists a remote that only the global configuration mentions, with no URL.
it("says that origin is missing when only the global configuration mentions it", async () => {
    const root = directories.make("root");
    const global = path.join(root, "gitconfig");
    const repository = path.join(root, "scratch");
    gitSync(["init", "-q", repository]);
    gitSync(["config", "--file", global, "remote.origin.prune", "true"]);
    const git = execCommand("git", undefined, {
        env: { GIT_CONFIG_GLOBAL: global, GIT_CONFIG_NOSYSTEM: "1" },
    });

    expect(await resolveForge({ git, ssh }, repository)).toEqual({
        kind: "unknown",
        reason: "the repository scratch has no remote named `origin`",
    });
});
