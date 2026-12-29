// Which forge holds a repository, read from the URL of its `origin` remote with local commands only.

import nodePath from "node:path";

import type { Exec } from "../exec.ts";
import { withoutUserInfo } from "./redact.ts";

export type ForgeName = "github" | "bitbucket";

export interface ForgeRepository {
    forge: ForgeName;
    owner: string; // the workspace on Bitbucket
    name: string;
}

export type ForgeResolution =
    | { kind: "known"; repository: ForgeRepository }
    | { kind: "unknown"; reason: string } // no `origin`, another or an unresolved host, or a URL that cannot be read
    | { kind: "unreadable"; error: string }; // a `git` command failed

interface ForgeExecs {
    git: Exec;
    ssh: Exec;
}

interface RemoteUrl {
    ssh: boolean;
    host: string;
    path: string[];
}

const FORGE_OF_HOST: ReadonlyMap<string, ForgeName> = new Map([
    ["github.com", "github"],
    ["ssh.github.com", "github"],
    ["bitbucket.org", "bitbucket"],
    ["altssh.bitbucket.org", "bitbucket"],
    ["ssh.bitbucket.org", "bitbucket"],
]);

// What a reason may quote and `ssh` may be given. A host cannot begin with "-", which `ssh` would
// read as an option, and a segment cannot hold "@" or ":", which a misread URL with a password has.
const HOST = /^[a-z0-9][\w.-]*$/i;
const SEGMENT = /^(?!\.{1,2}$)[\w.~+-]+$/;

// `[user@]host:path`; with a slash before the first colon, Git reads a local path.
const SCP_LIKE = /^([^:/]+):(.*)$/;

const splitUrl = (url: string): { ssh: boolean; host: string; path: string } | null => {
    if (url.includes("://")) {
        const parsed = URL.parse(url);
        return parsed === null || !["https:", "ssh:"].includes(parsed.protocol)
            ? null
            : { ssh: parsed.protocol === "ssh:", host: parsed.hostname, path: parsed.pathname };
    }
    const [, login, path] = SCP_LIKE.exec(url) ?? [];
    return login === undefined || path === undefined
        ? null
        : { ssh: true, host: login.slice(login.lastIndexOf("@") + 1), path };
};

const OWNER_AND_NAME = 2; // the segments of the shortest path

const parseRemoteUrl = (url: string): RemoteUrl | null => {
    const parts = splitUrl(url);
    if (parts === null || !HOST.test(parts.host)) {
        return null;
    }
    const path = parts.path
        .replaceAll(/^\/+|\/+$/g, "")
        .replace(/\.git$/, "")
        .split("/");
    return path.length < OWNER_AND_NAME || path.some((segment) => !SEGMENT.test(segment))
        ? null
        : { ssh: parts.ssh, host: parts.host, path };
};

const NO_SUCH_REMOTE = 2; // the exit status of `git remote` for a remote the repository lacks

const UNSUPPORTED = { problem: "only github.com and bitbucket.org are supported" };

const forgeOf = async (ssh: Exec, remote: RemoteUrl): Promise<ForgeName | { problem: string }> => {
    const known = FORGE_OF_HOST.get(remote.host.toLowerCase());
    if (known !== undefined || !remote.ssh) {
        return known ?? UNSUPPORTED;
    }
    const settings = await ssh(["-G", remote.host]);
    if (!settings.ok) {
        // Without the text of the error, which can hold the path of the SSH configuration.
        return {
            problem: `the command \`ssh -G ${remote.host}\`, which resolves its host, failed`,
        };
    }
    const hostName = /^hostname (\S+)/im.exec(settings.stdout)?.[1] ?? "";
    return FORGE_OF_HOST.get(hostName.toLowerCase()) ?? UNSUPPORTED;
};

const resolveUrl = async (ssh: Exec, url: string, repository: string): Promise<ForgeResolution> => {
    const unreadableUrl: ForgeResolution = {
        kind: "unknown",
        reason: `the URL of the \`origin\` remote of the repository ${repository} cannot be read`,
    };
    const remote = parseRemoteUrl(url);
    if (remote === null) {
        return unreadableUrl;
    }
    const forge = await forgeOf(ssh, remote);
    if (typeof forge !== "string") {
        const address = [remote.host, ...remote.path].join("/");
        return {
            kind: "unknown",
            reason: `the \`origin\` remote of the repository ${repository} is ${address}, and ${forge.problem}`,
        };
    }
    const [owner, name, ...rest] = remote.path;
    return owner === undefined || name === undefined || rest.length > 0
        ? unreadableUrl
        : { kind: "known", repository: { forge, owner, name } };
};

export const resolveForge = async (
    execs: ForgeExecs,
    directory: string,
): Promise<ForgeResolution> => {
    // Listed first: a missing `origin` is then told from a failed command without reading Git's
    // text, which is translated.
    const remotes = await execs.git(["-C", directory, "remote"]);
    if (!remotes.ok) {
        return { kind: "unreadable", error: withoutUserInfo(remotes.error) };
    }
    // The base name only: a reason can reach a public tracker, and a path tells of the machine.
    const repository = nodePath.basename(nodePath.resolve(directory));
    const missing: ForgeResolution = {
        kind: "unknown",
        reason: `the repository ${repository} has no remote named \`origin\``,
    };
    if (!remotes.stdout.split(/\r?\n/).includes("origin")) {
        return missing;
    }
    const url = await execs.git(["-C", directory, "remote", "get-url", "origin"]);
    if (!url.ok) {
        // The listing also holds a remote that only the global configuration mentions.
        return url.failure?.code === NO_SUCH_REMOTE
            ? missing
            : { kind: "unreadable", error: withoutUserInfo(url.error) };
    }
    return resolveUrl(execs.ssh, url.stdout.trim(), repository);
};
