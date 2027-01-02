// The detail lines of a machine whose Beads push starts to fail, or works again: one of each, with
// nothing in between.

import type { HostMemory } from "./host-inventory.ts";
import { DETAIL, shortDetail } from "./notices.ts";

type Failing = Pick<HostMemory, "pushFailures" | "ownPushFailure">;

// The machines told as failing. The memory of an iteration that heard nothing of a machine's push
// stays as it was, so nothing is told of it either.
export interface ToldPushes {
    hosts: HostMemory["pushFailures"];
    isOwnTold: boolean;
}

export const NO_PUSH_TOLD: ToldPushes = { hosts: new Map(), isOwnTold: false };

const hostNotices = (failing: Failing["pushFailures"], told: Failing["pushFailures"]): string[] => [
    ...[...failing]
        .filter(([key]) => !told.has(key))
        .map(
            ([, { host, reason }]) =>
                `${DETAIL}⚠ ${host} cannot push Beads: ${shortDetail(reason)} · the loop does not see its changes yet`,
        ),
    ...[...told]
        .filter(([key]) => !failing.has(key))
        .map(([, { host }]) => `${DETAIL}⌂ ${host} pushes Beads again`),
];

const ownNotices = (failure: string | null, isTold: boolean): string[] => {
    if (failure === null) {
        return isTold ? [`${DETAIL}⌂ this machine pushes Beads again`] : [];
    }
    return isTold
        ? []
        : [
              `${DETAIL}⚠ this machine cannot push Beads: ${shortDetail(failure)} · Beads tasks stay on it`,
          ];
};

export const beadsPushNotices = (
    { pushFailures, ownPushFailure }: Failing,
    told: ToldPushes,
): { notices: string[]; told: ToldPushes } => ({
    notices: [
        ...hostNotices(pushFailures, told.hosts),
        ...ownNotices(ownPushFailure, told.isOwnTold),
    ],
    told: { hosts: pushFailures, isOwnTold: ownPushFailure !== null },
});
