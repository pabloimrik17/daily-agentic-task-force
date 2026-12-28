import { execFileSync } from "node:child_process";
import {
    chmodSync,
    mkdirSync,
    mkdtempSync,
    realpathSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { Exec } from "../exec.ts";
import { ownComputer, takeComputer, TELL_COMPUTER } from "./computer.ts";

let dir: string;

beforeEach(() => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), "computer-")));
});

afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
});

const IOREG = `echo '    "IOPlatformUUID" = "ID-1"'`;

interface Os {
    ioreg?: string; // the script that stands for it; absent, there is none
    machineId?: string;
}

// The line as a host or the loop's machine runs it, with its operating system faked.
async function computerOf(
    env: Record<string, string>,
    os: Os = { ioreg: IOREG },
): Promise<string | null> {
    const ioreg = join(dir, "ioreg");
    const machineId = join(dir, "machine-id");
    rmSync(ioreg, { force: true });
    rmSync(machineId, { force: true });
    if (os.ioreg !== undefined) {
        writeFileSync(ioreg, `#!/bin/sh\n${os.ioreg}\n`);
        chmodSync(ioreg, 0o755);
    }
    if (os.machineId !== undefined) {
        writeFileSync(machineId, `${os.machineId}\n`);
    }
    const sh: Exec = async (args) => {
        const faked = args.map((arg) =>
            arg.replace("/usr/sbin/ioreg", ioreg).replace("/etc/machine-id", machineId),
        );
        try {
            const stdout = execFileSync("sh", faked, {
                env: { PATH: "/usr/bin:/bin", ...env },
                encoding: "utf8",
            });
            return await Promise.resolve({ ok: true, stdout });
        } catch (error) {
            return Promise.resolve({ ok: false, error: String(error) });
        }
    };
    return ownComputer(sh);
}

const homeOf = (name: string) => {
    const home = join(dir, name);
    mkdirSync(join(home, ".local", "state", "autonomous"), { recursive: true });
    return home;
};

describe("The computer a runner works on", () => {
    it("two state directories with one OS id are different computers, and one is the same", async () => {
        const laptop = await computerOf({ HOME: homeOf("laptop") });
        const studio = await computerOf({ HOME: homeOf("studio") });
        expect(laptop).toBe(`ID-1 ${dir}/laptop/.local/state/autonomous`);
        expect(studio).not.toBe(laptop);
        expect(await computerOf({ HOME: homeOf("studio") })).toBe(studio);
    });

    it("resolves the links of the state directory", async () => {
        const home = homeOf("studio");
        symlinkSync(home, join(dir, "twin"));
        expect(await computerOf({ HOME: join(dir, "twin") })).toBe(
            await computerOf({ HOME: home }),
        );
    });

    it("takes the state directory as the runner does", async () => {
        const HOME = homeOf("studio");
        const state = `${HOME}/.local/state/autonomous`;
        const told = await Promise.all([
            computerOf({ HOME, AUTONOMOUS_STATE: state, XDG_STATE_HOME: "/elsewhere" }),
            computerOf({ HOME, AUTONOMOUS_STATE: "", XDG_STATE_HOME: `${HOME}/.local/state` }),
            computerOf({ HOME, AUTONOMOUS_STATE: "", XDG_STATE_HOME: "" }),
        ]);
        expect(told).toEqual([`ID-1 ${state}`, `ID-1 ${state}`, `ID-1 ${state}`]);
        expect(await computerOf({ HOME: "/none" })).toBe("ID-1 /none/.local/state/autonomous");
    });

    it("reads /etc/machine-id without ioreg", async () => {
        const HOME = homeOf("studio");
        expect(await computerOf({ HOME }, { machineId: "ID-2" })).toMatch(/^ID-2 /);
    });

    it.each<[string, Os]>([
        ["both are missing", {}],
        ["ioreg refuses", { ioreg: "echo refused >&2; exit 1" }],
    ])("is not known when %s", async (_name, os) => {
        expect(await computerOf({ HOME: homeOf("studio") }, os)).toBeNull();
    });
});

it("takes the marked line out of the host's stderr, wherever it is", () => {
    const line = "autonomous-computer: ID-1 /home/me/state";
    expect(takeComputer(`motd${line}\nerror: broke\n`)).toEqual({
        computer: "ID-1 /home/me/state",
        stderr: "motderror: broke\n",
    });
    expect(takeComputer("error: broke")).toEqual({ computer: null, stderr: "error: broke" });
    expect(TELL_COMPUTER).toContain("autonomous-computer:");
});
