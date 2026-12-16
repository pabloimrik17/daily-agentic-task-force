import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { validateMarketplace } from "./validate-marketplace.ts";

let root: string;
let lockWorkspaces: Record<string, { name: string; version: string }>;

function write(relativePath: string, contents: string): void {
    const absolute = join(root, relativePath);
    mkdirSync(join(absolute, ".."), { recursive: true });
    writeFileSync(absolute, contents, "utf8");
}

function writeJson(relativePath: string, value: unknown): void {
    write(relativePath, JSON.stringify(value, null, 4));
}

function marketplace(plugins: unknown[]): Record<string, unknown> {
    return {
        name: "daily-agentic-task-force",
        owner: { name: "Owner", email: "owner@example.invalid" },
        metadata: { description: "test marketplace", pluginRoot: "./plugins" },
        plugins,
    };
}

function entry(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        name: "datf-lab",
        source: "./plugins/datf-lab",
        version: "0.1.0",
        description: "staging area",
        ...overrides,
    };
}

/** Writes `bun.lock` the way Bun does: JSONC, with a trailing comma after every member. */
function writeLockfile(workspaces: Record<string, { name: string; version: string }>): void {
    const members = Object.entries(workspaces).map(
        ([key, ws]) =>
            `    ${JSON.stringify(key)}: { "name": ${JSON.stringify(ws.name)}, "version": ${JSON.stringify(ws.version)}, },`,
    );
    write(
        "bun.lock",
        [
            "{",
            '  "lockfileVersion": 1,',
            '  "workspaces": {',
            '    "": { "name": "root", },',
            ...members,
            "  },",
            '  "packages": {',
            "  },",
            "}",
            "",
        ].join("\n"),
    );
}

/**
 * Writes a complete, internally consistent plugin at `plugins/<name>`, and its
 * workspace entry in `bun.lock` (`lock` overrides the version recorded there).
 */
function writePlugin(
    name: string,
    versions: { plugin?: string; package?: string; lock?: string } = {},
): void {
    writeJson(`plugins/${name}/.claude-plugin/plugin.json`, {
        name,
        version: versions.plugin ?? "0.1.0",
        description: "staging area",
    });
    writeJson(`plugins/${name}/package.json`, {
        name: `@daily-agentic-task-force/plugin-${name}`,
        version: versions.package ?? "0.1.0",
        private: true,
    });
    lockWorkspaces[`plugins/${name}`] = {
        name: `@daily-agentic-task-force/plugin-${name}`,
        version: versions.lock ?? versions.package ?? "0.1.0",
    };
    writeLockfile(lockWorkspaces);
}

beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "datf-marketplace-"));
    lockWorkspaces = {};
    mkdirSync(join(root, "plugins"), { recursive: true });
});

afterEach(() => {
    rmSync(root, { recursive: true, force: true });
});

describe("validateMarketplace", () => {
    it("succeeds when every version agrees across all three manifests", () => {
        writeJson(".claude-plugin/marketplace.json", marketplace([entry()]));
        writePlugin("datf-lab");

        expect(validateMarketplace(root)).toEqual([]);
    });

    it("fails when the marketplace manifest is missing", () => {
        const problems = validateMarketplace(root);

        expect(problems).toHaveLength(1);
        expect(problems[0]).toMatch(/marketplace manifest is missing/i);
    });

    it("fails when the marketplace manifest is not parseable", () => {
        write(".claude-plugin/marketplace.json", "{ not json");

        const problems = validateMarketplace(root);

        expect(problems).toHaveLength(1);
        expect(problems[0]).toMatch(/not valid JSON/i);
    });

    it("fails when a listed plugin's source does not resolve", () => {
        writeJson(
            ".claude-plugin/marketplace.json",
            marketplace([entry({ source: "./plugins/missing" })]),
        );

        const problems = validateMarketplace(root);

        expect(problems.some((p) => /"datf-lab".*does not resolve to a directory/.test(p))).toBe(
            true,
        );
    });

    it("fails when a listed plugin has no plugin manifest", () => {
        writeJson(".claude-plugin/marketplace.json", marketplace([entry()]));
        mkdirSync(join(root, "plugins/datf-lab"), { recursive: true });

        const problems = validateMarketplace(root);

        expect(problems.some((p) => p.includes("has no plugin manifest"))).toBe(true);
    });

    it("fails when a plugin manifest is not parseable", () => {
        writeJson(".claude-plugin/marketplace.json", marketplace([entry()]));
        writePlugin("datf-lab");
        write("plugins/datf-lab/.claude-plugin/plugin.json", "{ not json");

        const problems = validateMarketplace(root);

        expect(problems.some((p) => p.includes("plugin.json is not valid JSON"))).toBe(true);
    });

    it("fails when a plugin manifest omits its name", () => {
        writeJson(".claude-plugin/marketplace.json", marketplace([entry()]));
        writePlugin("datf-lab");
        writeJson("plugins/datf-lab/.claude-plugin/plugin.json", { version: "0.1.0" });

        const problems = validateMarketplace(root);

        expect(problems.some((p) => p.includes('has no "name"'))).toBe(true);
    });

    it("fails when a plugin manifest omits its version", () => {
        writeJson(".claude-plugin/marketplace.json", marketplace([entry()]));
        writePlugin("datf-lab");
        writeJson("plugins/datf-lab/.claude-plugin/plugin.json", { name: "datf-lab" });

        const problems = validateMarketplace(root);

        expect(problems.some((p) => p.includes('plugin.json has no "version"'))).toBe(true);
    });

    it("fails when the manifest name disagrees with the listed name", () => {
        writeJson(".claude-plugin/marketplace.json", marketplace([entry()]));
        writePlugin("datf-lab");
        writeJson("plugins/datf-lab/.claude-plugin/plugin.json", {
            name: "experiments",
            version: "0.1.0",
        });

        const problems = validateMarketplace(root);

        expect(
            problems.some((p) =>
                p.includes('listed as "datf-lab" but its manifest declares "experiments"'),
            ),
        ).toBe(true);
    });

    it("fails when the three recorded versions disagree, naming the plugin and every value", () => {
        writeJson(".claude-plugin/marketplace.json", marketplace([entry({ version: "0.1.0" })]));
        writePlugin("datf-lab", { plugin: "0.2.0", package: "0.3.0" });

        const problems = validateMarketplace(root);
        const disagreement = problems.find((p) => p.includes("disagreeing versions"));

        expect(disagreement).toBeDefined();
        expect(disagreement).toContain("datf-lab");
        expect(disagreement).toContain("0.1.0");
        expect(disagreement).toContain("0.2.0");
        expect(disagreement).toContain("0.3.0");
    });

    it("fails when a plugin directory exists on disk but is unlisted", () => {
        writeJson(".claude-plugin/marketplace.json", marketplace([entry()]));
        writePlugin("datf-lab");
        writePlugin("datf-orphan");

        const problems = validateMarketplace(root);

        expect(
            problems.some((p) => /datf-orphan.*no entry in the marketplace manifest/.test(p)),
        ).toBe(true);
    });

    it.each([
        ["top-level", { version: "0.1.0" }],
        [
            "metadata",
            {
                metadata: {
                    description: "test marketplace",
                    pluginRoot: "./plugins",
                    version: "0.1.0",
                },
            },
        ],
    ])("fails when the marketplace manifest declares a %s version", (_where, extra) => {
        writeJson(".claude-plugin/marketplace.json", { ...marketplace([entry()]), ...extra });
        writePlugin("datf-lab");

        const problems = validateMarketplace(root);

        expect(problems).toHaveLength(1);
        expect(problems[0]).toMatch(/declares a marketplace-level version/);
    });

    it("fails when a listed plugin has no description", () => {
        writeJson(
            ".claude-plugin/marketplace.json",
            marketplace([entry({ description: undefined })]),
        );
        writePlugin("datf-lab");

        const problems = validateMarketplace(root);

        expect(problems).toEqual([
            'Plugin "datf-lab" has no "description" in the marketplace manifest',
        ]);
    });

    it("resolves a bare source name under metadata.pluginRoot", () => {
        writeJson(".claude-plugin/marketplace.json", marketplace([entry({ source: "datf-lab" })]));
        writePlugin("datf-lab");

        expect(validateMarketplace(root)).toEqual([]);
    });

    it("fails when a bare source name is used without metadata.pluginRoot", () => {
        writeJson(".claude-plugin/marketplace.json", {
            ...marketplace([entry({ source: "datf-lab" })]),
            metadata: { description: "test marketplace" },
        });
        writePlugin("datf-lab");

        const problems = validateMarketplace(root);

        expect(
            problems.some((p) => p.includes('"datf-lab" source "datf-lab" must start with')),
        ).toBe(true);
    });

    it("fails when a source path does not start with ./", () => {
        writeJson(
            ".claude-plugin/marketplace.json",
            marketplace([entry({ source: "plugins/datf-lab" })]),
        );
        writePlugin("datf-lab");

        const problems = validateMarketplace(root);

        expect(
            problems.some((p) => p.includes('source "plugins/datf-lab" must start with "./"')),
        ).toBe(true);
    });

    it("ignores directories under the plugin root that carry no plugin manifest", () => {
        writeJson(".claude-plugin/marketplace.json", marketplace([entry()]));
        writePlugin("datf-lab");
        mkdirSync(join(root, "plugins/scratch"), { recursive: true });

        expect(validateMarketplace(root)).toEqual([]);
    });

    it("fails when the lockfile workspace entry is stale, naming the plugin and every value", () => {
        writeJson(".claude-plugin/marketplace.json", marketplace([entry({ version: "0.2.0" })]));
        writePlugin("datf-lab", { plugin: "0.2.0", package: "0.2.0", lock: "0.1.0" });

        expect(validateMarketplace(root)).toEqual([
            'Plugin "datf-lab" has disagreeing versions: marketplace.json=0.2.0, .claude-plugin/plugin.json=0.2.0, package.json=0.2.0, bun.lock=0.1.0',
        ]);
    });

    it("fails when the lockfile has no workspace entry for a listed plugin", () => {
        writeJson(".claude-plugin/marketplace.json", marketplace([entry()]));
        writePlugin("datf-lab");
        writeLockfile({});

        expect(validateMarketplace(root)).toEqual([
            'Plugin "datf-lab" has no workspace entry "plugins/datf-lab" in bun.lock',
        ]);
    });

    it("fails when the lockfile workspace entry has no version", () => {
        writeJson(".claude-plugin/marketplace.json", marketplace([entry()]));
        writePlugin("datf-lab");
        write("bun.lock", '{ "workspaces": { "plugins/datf-lab": { "name": "x", }, }, }');

        expect(validateMarketplace(root)).toEqual([
            'Plugin "datf-lab" workspace entry "plugins/datf-lab" in bun.lock has no "version"',
        ]);
    });

    it("fails once, naming the lockfile, when bun.lock is missing", () => {
        writeJson(".claude-plugin/marketplace.json", marketplace([entry()]));
        writePlugin("datf-lab");
        rmSync(join(root, "bun.lock"));

        expect(validateMarketplace(root)).toEqual(["Lockfile bun.lock could not be read"]);
    });

    it("fails once, naming the lockfile, when bun.lock is not parseable", () => {
        writeJson(".claude-plugin/marketplace.json", marketplace([entry()]));
        writePlugin("datf-lab");
        write("bun.lock", "{ not json");

        const problems = validateMarketplace(root);

        expect(problems).toHaveLength(1);
        expect(problems[0]).toMatch(/^Lockfile bun\.lock is not valid JSON/);
    });

    it("fails once when bun.lock has no workspaces object", () => {
        writeJson(".claude-plugin/marketplace.json", marketplace([entry()]));
        writePlugin("datf-lab");
        write("bun.lock", '{ "lockfileVersion": 1, }');

        expect(validateMarketplace(root)).toEqual(['Lockfile bun.lock has no "workspaces" object']);
    });

    it("reads a lockfile with comments and trailing commas without a problem", () => {
        writeJson(".claude-plugin/marketplace.json", marketplace([entry()]));
        writePlugin("datf-lab");
        write(
            "bun.lock",
            '// generated\n{\n  "workspaces": {\n    "plugins/datf-lab": { "name": "x", "version": "0.1.0", },\n  },\n}\n',
        );

        expect(validateMarketplace(root)).toEqual([]);
    });

    it("reports every problem in a single run", () => {
        writeJson(
            ".claude-plugin/marketplace.json",
            marketplace([
                entry({ version: "0.1.0" }),
                entry({ name: "datf-broken", source: "./plugins/datf-broken" }),
            ]),
        );
        writePlugin("datf-lab", { plugin: "9.9.9" });
        writePlugin("datf-orphan");
        writeLockfile({});

        const problems = validateMarketplace(root);

        expect(problems.some((p) => p.includes("disagreeing versions"))).toBe(true);
        expect(problems.some((p) => p.includes('no workspace entry "plugins/datf-lab"'))).toBe(
            true,
        );
        expect(problems.some((p) => /datf-broken.*does not resolve/.test(p))).toBe(true);
        expect(problems.some((p) => /datf-orphan.*no entry/.test(p))).toBe(true);
        expect(problems.length).toBeGreaterThanOrEqual(4);
    });
});
