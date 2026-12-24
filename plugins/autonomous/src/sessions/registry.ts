// The only module that maps a session manager's name to its adapter.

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

// Each manager is built the first time it is asked for in a profile and never again, so a run that
// neither launches in a manager nor holds an attempt recorded in it never builds that manager.
export function sessionResolver(
    config: AutonomousConfig,
    factories: Record<SessionManagerName, SessionManagerFactory> = SESSION_MANAGERS,
): SessionManagerResolver {
    const built = new Map<string, SessionManager>();
    return (name, profile = config.sessions.profile) => {
        const key = JSON.stringify([name, profile]);
        let manager = built.get(key);
        if (manager === undefined) {
            const own = profile === config.sessions.profile;
            manager = factories[name](
                own ? config : { ...config, sessions: { ...config.sessions, profile } },
            );
            built.set(key, manager);
        }
        return manager;
    };
}

// One resolver per configuration object, so the reconcile and the launch of a run share the
// managers they build.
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

// The flag, else the file, whose loading fills the shipped default.
export function selectedManager(
    args: Pick<RunArgs, "sessionManager">,
    config: Pick<AutonomousConfig, "sessions">,
): SessionManagerName {
    return args.sessionManager ?? config.sessions.manager;
}
