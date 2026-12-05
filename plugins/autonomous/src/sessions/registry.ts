// The session managers a run can drive (spec stage-sessions, "Supported session managers",
// "An attempt keeps its session manager"; design D1, D2 of rex-session-manager). The only
// module that maps a manager's name to its adapter.

import type { RunArgs } from "../args.ts";
import type { AutonomousConfig } from "../config.ts";
import { aoeSessions } from "./aoe.ts";
import type {
    SessionManager,
    SessionManagerFactory,
    SessionManagerResolver,
    SessionResolverFactory,
} from "./manager.ts";
import type { SessionManagerName } from "./names.ts";
import { rexSessions } from "./rex.ts";

export const SESSION_MANAGERS: Record<SessionManagerName, SessionManagerFactory> = {
    rex: rexSessions,
    aoe: aoeSessions,
};

// Each manager is built the first time it is asked for and never again, so a run that neither
// launches in a manager nor holds an attempt recorded in it never builds that manager.
export function sessionResolver(
    config: AutonomousConfig,
    factories: Record<SessionManagerName, SessionManagerFactory> = SESSION_MANAGERS,
): SessionManagerResolver {
    const built: Partial<Record<SessionManagerName, SessionManager>> = {};
    return (name) => (built[name] ??= factories[name](config));
}

// One resolver per configuration object, so the reconcile and the launch of a run share the
// managers they build (design D1).
export function sharedSessionResolver(
    factories: Record<SessionManagerName, SessionManagerFactory> = SESSION_MANAGERS,
): SessionResolverFactory {
    const resolvers = new WeakMap<AutonomousConfig, SessionManagerResolver>();
    return (config) => {
        let resolver = resolvers.get(config);
        if (resolver === undefined) {
            resolver = sessionResolver(config, factories);
            resolvers.set(config, resolver);
        }
        return resolver;
    };
}

// The flag, else the file, whose loading fills the shipped default (design D2).
export function selectedManager(
    args: Pick<RunArgs, "sessionManager">,
    config: Pick<AutonomousConfig, "sessions">,
): SessionManagerName {
    return args.sessionManager ?? config.sessions.manager;
}
