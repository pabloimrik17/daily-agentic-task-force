import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it, onTestFinished, vi, type Mock } from "vitest";

import { execCommand, type Exec } from "../exec.ts";
import { gitSync, isolatedGit } from "../stages/test-fixtures.ts";
import { resolveForge, type ForgeResolution } from "./forge.ts";

const DIR = "/work/scratch";
const UNREADABLE_URL = "the URL of the `origin` remote of the repository scratch cannot be read";

const ALIASES: Record<string, string> = {
    "github-work": "github.com",
    "github-443": "ssh.github.com",
    "bitbucket-work": "bitbucket.org",
    "example-work": "git.example.com",
};

// As `ssh -G`: it answers for any host, with the host itself when nothing is configured.
const fakeSsh = (): Mock<Exec> =>
    vi.fn<Exec>(async (args) => {
        const host = args[1] ?? "";
        const stdout = `host ${host}\nuser someone\nhostname ${ALIASES[host] ?? host}\nport 22\n`;
        return Promise.resolve({ ok: true, stdout });
    });

const setup = (
    url: string,
    ssh = fakeSsh(),
): { git: Mock<Exec>; ssh: Mock<Exec>; resolution: Promise<ForgeResolution> } => {
    const git = vi.fn<Exec>(async (args) =>
        Promise.resolve({
            ok: true,
            stdout: args.includes("get-url") ? `${url}\n` : "origin\nupstream\n",
        }),
    );
    return { git, ssh, resolution: resolveForge({ git, ssh }, DIR) };
};

const known = (
    forge: string,
): {
    kind: string;
    repository: { forge: string; owner: string; name: string };
} => ({ kind: "known", repository: { forge, owner: "acme", name: "widgets" } });

const otherHost = (address: string): { kind: string; reason: string } => ({
    kind: "unknown",
    reason: `the \`origin\` remote of the repository scratch is ${address}, and only github.com and bitbucket.org are supported`,
});

describe.each([
    ["github", "github.com", "ssh.github.com"],
    ["bitbucket", "bitbucket.org", "altssh.bitbucket.org"],
    ["bitbucket", "bitbucket.org", "ssh.bitbucket.org"],
])("%s at %s and %s", (forge, host, sshHost) => {
    it.each([
        `https://${host}/acme/widgets.git`,
        `https://${host}/acme/widgets`,
        `https://${host}/acme/widgets.git/`,
        `https://someone@${host}/acme/widgets.git`,
        `https://someone:s3cret@${host}/acme/widgets.git`,
        `https://someone:s3cret@${host}:8443/acme/widgets`,
        `https://${host.toUpperCase()}/acme/widgets.git`,
        `ssh://git@${host}/acme/widgets.git`,
        `ssh://git@${host}/acme/widgets`,
        `ssh://${host}:22/acme/widgets.git`,
        `ssh://git:s3cret@${host.toUpperCase()}/acme/widgets.git`,
        `ssh://git@${sshHost}:443/acme/widgets.git`,
        `git@${host}:acme/widgets.git`,
        `git@${host}:acme/widgets`,
        `git@${host}:/acme/widgets/`,
        `${host}:acme/widgets.git`,
    ])("knows %s without asking ssh", async (url) => {
        const { ssh, resolution } = setup(url);
        expect(await resolution).toEqual(known(forge));
        expect(ssh).not.toHaveBeenCalled();
    });
});

it("strips only one final .git", async () => {
    expect(await setup("git@github.com:acme/widgets.git.git").resolution).toEqual({
        kind: "known",
        repository: { forge: "github", owner: "acme", name: "widgets.git" },
    });
});

it("names the directory in every git command", async () => {
    const { git, resolution } = setup("git@github.com:acme/widgets.git");
    await resolution;
    expect(git.mock.calls).toEqual([
        [["-C", DIR, "remote"]],
        [["-C", DIR, "remote", "get-url", "origin"]],
    ]);
});

it.each([
    ["git@github-work:acme/widgets.git", "github-work", "github"],
    ["ssh://git@github-443/acme/widgets.git", "github-443", "github"],
    ["git@bitbucket-work:acme/widgets.git", "bitbucket-work", "bitbucket"],
])("resolves the alias of %s", async (url, alias, forge) => {
    const { ssh, resolution } = setup(url);
    expect(await resolution).toEqual(known(forge));
    expect(ssh.mock.calls).toEqual([[["-G", alias]]]);
});

it.each([
    ["git@git.example.com:acme/widgets.git", "git.example.com/acme/widgets"],
    ["ssh://git:s3cret@git.example.com:22/acme/widgets", "git.example.com/acme/widgets"],
    ["git@example-work:acme/widgets.git", "example-work/acme/widgets"],
])("does not know the host of %s after asking ssh once", async (url, address) => {
    const { ssh, resolution } = setup(url);
    expect(await resolution).toEqual(otherHost(address));
    expect(ssh).toHaveBeenCalledTimes(1);
});

it.each([
    "ssh CLI not found on PATH",
    "ssh timed out after 120 s",
    "ssh failed: terminating, 1 bad configuration options",
])("names ssh as what failed when an SSH host cannot be resolved: %s", async (error) => {
    const ssh = vi.fn<Exec>().mockResolvedValue({ ok: false, error });
    const resolution = await setup("git@github-work:acme/widgets.git", ssh).resolution;
    expect(resolution.kind).not.toBe("known");
    expect(JSON.stringify(resolution)).toMatch(/\bssh\b/);
});

it.each([
    ["https://gitlab.com/acme/widgets.git", "gitlab.com/acme/widgets"],
    ["https://gitlab.com/acme/tools/widgets.git", "gitlab.com/acme/tools/widgets"],
    ["https://user:s3cret@git.example.com/acme/widgets.git", "git.example.com/acme/widgets"],
    ["https://git.example.com/acme/widgets?token=s3cret", "git.example.com/acme/widgets"],
    ["https://github-work/acme/widgets.git", "github-work/acme/widgets"],
])("names the host of %s without asking ssh", async (url, address) => {
    const { ssh, resolution } = setup(url);
    expect(await resolution).toEqual(otherHost(address));
    expect(ssh).not.toHaveBeenCalled();
});

it.each([
    "https://github.com",
    "https://github.com/widgets.git",
    "https://github.com/acme/.git",
    "https://github.com//widgets.git",
    "https://github.com/acme/tools/widgets.git",
    "https://someone:s3/cret@github.com/acme/widgets.git",
    "git@github.com:widgets.git",
    "git@github.com:",
    "git@github.com:../widgets",
    "user:s3cret@git.example.com:acme/widgets",
    "user:s3cret@git.example.com/acme/widgets",
    "git@-oProxyCommand=s3cret:acme/widgets",
    "ssh://-oProxyCommand=s3cret/acme/widgets",
    // Joined, as the lint would make it https.
    ["http", "//github.com/acme/widgets.git"].join(":"),
    "git://github.com/acme/widgets.git",
    "file:///srv/acme/widgets.git",
    "/srv/acme/widgets.git",
    "/a:b/widgets",
    "./a:b/widgets",
    "../widgets",
    "",
])("cannot read %j, does not quote it and does not ask ssh", async (url) => {
    const { ssh, resolution } = setup(url);
    expect(await resolution).toEqual({ kind: "unknown", reason: UNREADABLE_URL });
    expect(ssh).not.toHaveBeenCalled();
});

it.each(["remote", "get-url"])(
    "reports a failed git %s without its credentials",
    async (failing) => {
        const git = vi.fn<Exec>(async (args) =>
            Promise.resolve(
                failing !== "remote" && args.at(-1) === "remote"
                    ? { ok: true, stdout: "origin\n" }
                    : { ok: false, error: "git failed: 'https://user:s3cret@example.com/a/b'" },
            ),
        );
        expect(await resolveForge({ git, ssh: fakeSsh() }, DIR)).toEqual({
            kind: "unreadable",
            error: "git failed: 'https://example.com/a/b'",
        });
    },
);

const temporaryDirectory = (): string => {
    const directory = mkdtempSync(path.join(tmpdir(), "forge-"));
    onTestFinished(() => {
        rmSync(directory, { recursive: true, force: true });
    });
    return directory;
};

const repositoryIn = (root: string, ...remotes: [name: string, url: string][]): string => {
    const repository = path.join(root, "scratch");
    gitSync(["init", "-q", repository]);
    for (const [name, url] of remotes) {
        gitSync(["-C", repository, "remote", "add", name, url]);
    }
    return repository;
};

describe("with a real git", () => {
    it("gives the same answer from the repository and from a worktree, whatever other remotes say", async () => {
        const root = temporaryDirectory();
        const repository = repositoryIn(
            root,
            ["origin", "git@bitbucket.org:acme/widgets.git"],
            ["upstream", "git@github.com:acme/gadgets.git"],
        );
        const worktree = path.join(root, "tree");
        gitSync(["-C", repository, "commit", "-q", "--allow-empty", "-m", "first"]);
        gitSync(["-C", repository, "worktree", "add", "-q", worktree]);

        const execs = { git: isolatedGit, ssh: fakeSsh() };
        expect(await resolveForge(execs, repository)).toEqual(known("bitbucket"));
        expect(await resolveForge(execs, worktree)).toEqual(known("bitbucket"));
    });

    it("says that origin is missing in any language of git", async () => {
        const repository = repositoryIn(temporaryDirectory(), [
            "upstream",
            "git@github.com:acme/widgets.git",
        ]);
        for (const name of Object.keys(process.env)) {
            if (name.startsWith("GIT_")) {
                vi.stubEnv(name, undefined);
            }
        }
        onTestFinished(() => {
            vi.unstubAllEnvs();
        });
        const git = execCommand("git", undefined, {
            env: {
                LC_ALL: "de_DE.UTF-8",
                LANGUAGE: "de",
                GIT_CONFIG_GLOBAL: "/dev/null",
                GIT_CONFIG_NOSYSTEM: "1",
            },
        });

        expect(await resolveForge({ git, ssh: fakeSsh() }, repository)).toEqual({
            kind: "unknown",
            reason: "the repository scratch has no remote named `origin`",
        });
    });

    it("reports a directory that is not a repository as a failed read", async () => {
        const resolution = await resolveForge(
            { git: isolatedGit, ssh: fakeSsh() },
            temporaryDirectory(),
        );
        expect(resolution.kind).toBe("unreadable");
    });
});
