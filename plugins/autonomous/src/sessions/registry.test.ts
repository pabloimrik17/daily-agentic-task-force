import { describe, expect, it } from "vitest";

import { fakeSessions } from "../attempts/test-fixtures.ts";
import type { AutonomousConfig } from "../config.ts";
import { config } from "../label-triage/test-fixtures.ts";
import { aoeSessions } from "./aoe.ts";
import type { SessionManager, SessionManagerFactory } from "./manager.ts";
import type { SessionManagerName } from "./names.ts";
import { rexSessions } from "./rex.ts";
import {
    SESSION_MANAGERS,
    selectedManager,
    sessionResolver,
    sharedSessionResolver,
} from "./registry.ts";

// Factories that log the name of each manager they build and the configuration they got.
function counting() {
    const built: SessionManagerName[] = [];
    const configs: AutonomousConfig[] = [];
    const managers: Record<SessionManagerName, SessionManager> = {
        rex: fakeSessions({}),
        aoe: fakeSessions({}),
    };
    const factory =
        (name: SessionManagerName): SessionManagerFactory =>
        (given) => {
            built.push(name);
            configs.push(given);
            return managers[name];
        };
    return { built, configs, managers, factories: { rex: factory("rex"), aoe: factory("aoe") } };
}

describe("SESSION_MANAGERS", () => {
    it("maps each supported name to its adapter", () => {
        expect(Object.keys(SESSION_MANAGERS)).toEqual(["rex", "aoe"]);
        expect(SESSION_MANAGERS.rex).toBe(rexSessions);
        expect(SESSION_MANAGERS.aoe).toBe(aoeSessions);
    });
});

describe("sessionResolver", () => {
    it.each(["rex", "aoe"] as const)("resolves %s to its own manager", (name) => {
        const { factories, managers } = counting();

        expect(sessionResolver(config(), factories)(name)).toBe(managers[name]);
    });

    it("builds a manager once, however often it is asked for", () => {
        const { built, factories } = counting();
        const resolve = sessionResolver(config(), factories);

        const first = resolve("rex");
        const second = resolve("rex");

        expect(second).toBe(first);
        expect(built).toEqual(["rex"]);
    });

    it("never builds a manager it is not asked for", () => {
        const { built, factories } = counting();
        const resolve = sessionResolver(config(), factories);

        expect(built).toEqual([]);
        resolve("aoe");
        expect(built).toEqual(["aoe"]);
    });

    it("builds each manager with the run's configuration", () => {
        const { configs, factories } = counting();
        const settings = config();
        const resolve = sessionResolver(settings, factories);

        resolve("aoe");
        resolve("rex");

        expect(configs).toEqual([settings, settings]);
        expect(configs[0]).toBe(settings);
    });

    it("builds a manager once per profile, and takes null as no profile", () => {
        const { configs, factories } = counting();
        const base = config();
        const settings = { ...base, sessions: { ...base.sessions, profile: "work" } };
        const resolve = sessionResolver(settings, factories);

        resolve("aoe");
        resolve("aoe", "work");
        resolve("aoe", "main");
        resolve("aoe", "main");
        resolve("aoe", null);

        expect(configs.map(({ sessions }) => sessions.profile)).toEqual(["work", "main", null]);
    });
});

describe("selectedManager", () => {
    const sessions = (manager: SessionManagerName) => ({
        sessions: { ...config().sessions, manager },
    });

    it("takes the flag over the file", () => {
        expect(selectedManager({ sessionManager: "aoe" }, sessions("rex"))).toBe("aoe");
        expect(selectedManager({ sessionManager: "rex" }, sessions("aoe"))).toBe("rex");
    });

    it.each(["rex", "aoe"] as const)("takes the file's %s without the flag", (manager) => {
        expect(selectedManager({}, sessions(manager))).toBe(manager);
    });
});

describe("sharedSessionResolver", () => {
    it("hands back one resolver for one configuration object, building a manager once", () => {
        const { built, factories } = counting();
        const sessions = sharedSessionResolver(factories);
        const given = config();

        const first = sessions(given);
        const second = sessions(given);

        expect(second).toBe(first);
        expect(first("rex")).toBe(second("rex"));
        expect(built).toEqual(["rex"]);
    });

    it("gives another configuration object its own resolver", () => {
        const { built, factories } = counting();
        const sessions = sharedSessionResolver(factories);

        const first = sessions(config());
        const second = sessions(config());

        expect(second).not.toBe(first);
        first("rex");
        second("rex");
        expect(built).toEqual(["rex", "rex"]);
    });
});
