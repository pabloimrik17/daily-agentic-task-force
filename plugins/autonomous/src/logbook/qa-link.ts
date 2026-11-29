// A QA's logbook entry links to its QA comment (spec qa-evidence, "The logbook entry links to the QA
// comment"): log mode publishes the entry of a `qa` attempt only once `qa-published.json` names
// the comment, and only when the body holds that comment's URL.

import { join } from "node:path";

import type { AttemptRecord } from "../attempts/record.ts";
import { QA_RECEIPT_FILE, readQaReceipt } from "../qa-comment/receipt.ts";

type Linked = { ok: true } | { ok: false; reasons: string[] };

export async function checkQaLink(
    record: AttemptRecord,
    dir: string,
    body: string,
): Promise<Linked> {
    if (record.stage !== "qa") {
        return { ok: true };
    }
    const receipt = await readQaReceipt(dir);
    if (!receipt.ok) {
        return { ok: false, reasons: [receipt.error] };
    }
    if (receipt.value === null) {
        return {
            ok: false,
            reasons: [
                `${join(dir, QA_RECEIPT_FILE)} is missing: the QA comment of ${record.id} is not published, so its logbook entry cannot link to it; publish it with --apply --qa-comment ${record.id} first`,
            ],
        };
    }
    const { comment } = receipt.value;
    return body.includes(comment)
        ? { ok: true }
        : {
              ok: false,
              reasons: [
                  `the logbook entry of a qa attempt must hold the URL of its QA comment, ${comment}, and this one does not`,
              ],
          };
}
