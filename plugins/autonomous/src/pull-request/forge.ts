// Which forge holds a repository, read from the URL of its `origin` remote with local commands only.

import { basename, resolve } from "node:path";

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
    | { kind: "unknown"; reason: string } // no `origin`, another host, or a URL that cannot be read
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

function splitUrl(url: string): { ssh: boolean; host: string; path: string } | null {
    if (url.includes("://")) {
        const parsed = URL.parse(url);
        if (parsed === null || !["https:", "ssh:"].includes(parsed.protocol)) {
            return null;
        }
        return { ssh: parsed.protocol === "ssh:", host: parsed.hostname, path: parsed.pathname };
    }
    const [, login, path] = SCP_LIKE.exec(url) ?? [];
    if (login === undefined || path === undefined) {
        return null;
    }
    return { ssh: true, host: login.slice(login.lastIndexOf("@") + 1), path };
}

function parseRemoteUrl(url: string): RemoteUrl | null {
    const parts = splitUrl(url);
    if (parts === null || !HOST.test(parts.host)) {
        return null;
    }
    const path = parts.path
        .replace(/^\/+|\/+$/g, "")
        .replace(/\.git$/, "")
        .split("/");
    if (path.length < 2 || !path.every((segment) => SEGMENT.test(segment))) {
        return null;
    }
    return { ssh: parts.ssh, host: parts.host, path };
}

const NO_SUCH_REMOTE = 2; // the exit status of `git remote` for a remote the repository lacks

async function forgeOf(ssh: Exec, remote: RemoteUrl): Promise<ForgeName | undefined> {
    const known = FORGE_OF_HOST.get(remote.host.toLowerCase());
    if (known !== undefined || !remote.ssh) {
        return known;
    }
    const settings = await ssh(["-G", remote.host]);
    const hostName = settings.ok ? /^hostname (\S+)/im.exec(settings.stdout)?.[1] : undefined;
    return hostName === undefined ? undefined : FORGE_OF_HOST.get(hostName.toLowerCase());
}

async function resolveUrl(ssh: Exec, url: string, repository: string): Promise<ForgeResolution> {
    const unreadableUrl: ForgeResolution = {
        kind: "unknown",
        reason: `the URL of the \`origin\` remote of the repository ${repository} cannot be read`,
    };
    const remote = parseRemoteUrl(url);
    if (remote === null) {
        return unreadableUrl;
    }
    const forge = await forgeOf(ssh, remote);
    if (forge === undefined) {
        const address = [remote.host, ...remote.path].join("/");
        return {
            kind: "unknown",
            reason: `the \`origin\` remote of the repository ${repository} is ${address}, and only github.com and bitbucket.org are supported`,
        };
    }
    const [owner, name, ...rest] = remote.path;
    if (owner === undefined || name === undefined || rest.length > 0) {
        return unreadableUrl;
    }
    return { kind: "known", repository: { forge, owner, name } };
}

export async function resolveForge(execs: ForgeExecs, directory: string): Promise<ForgeResolution> {
    // Listed first: a missing `origin` is then told from a failed command without reading Git's
    // text, which is translated.
    const remotes = await execs.git(["-C", directory, "remote"]);
    if (!remotes.ok) {
        return { kind: "unreadable", error: withoutUserInfo(remotes.error) };
    }
    // The base name only: a reason can reach a public tracker, and a path tells of the machine.
    const repository = basename(resolve(directory));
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
}
