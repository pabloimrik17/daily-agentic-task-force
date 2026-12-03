// A QA's logbook entry links to its QA comment (spec qa-evidence, "The logbook entry links to the QA
// comment"): log mode publishes the entry of a `qa` or `wrap-up` attempt only with the URL `qa-published.json`
// names. With no receipt, it refuses the entry of an attempt whose transition is recorded, and
// publishes that of a blocked attempt whose QA comment mode failed, which has neither (design D6).

import { join } from "node:path";

import type { AttemptRecord } from "../attempts/record.ts";
import { QA_RECEIPT_FILE, readQaReceipt } from "../qa-comment/receipt.ts";
import { readTransitioned } from "../transition/transitioned.ts";

type Linked = { ok: true } | { ok: false; reasons: string[] };

export async function checkQaLink(
    record: AttemptRecord,
    dir: string,
    body: string,
): Promise<Linked> {
    if (record.stage !== "qa" && record.stage !== "wrap-up") {
        return { ok: true };
    }
    const receipt = await readQaReceipt(dir);
    if (!receipt.ok) {
        return { ok: false, reasons: [receipt.error] };
    }
    if (receipt.value === null) {
        // A wrap-up that skipped its replay has no QA comment, whatever its transition.
        return record.stage === "qa" ? checkUnpublished(record, dir) : { ok: true };
    }
    const { comment } = receipt.value;
    return body.includes(comment)
        ? { ok: true }
        : {
              ok: false,
              reasons: [
                  `the logbook entry of a ${record.stage} attempt must hold the URL of its QA comment, ${comment}, and this one does not`,
              ],
          };
}

// An unreadable transition record refuses the entry: it cannot tell whether the attempt blocked.
async function checkUnpublished(record: AttemptRecord, dir: string): Promise<Linked> {
    const transitioned = await readTransitioned(dir);
    if (!transitioned.ok) {
        return { ok: false, reasons: [transitioned.error] };
    }
    if (transitioned.value === null) {
        return { ok: true };
    }
    return {
        ok: false,
        reasons: [
            `${join(dir, QA_RECEIPT_FILE)} is missing: the QA comment of ${record.id} is not published, so its logbook entry cannot link to it; publish it with --apply --qa-comment ${record.id} first`,
        ],
    };
}
