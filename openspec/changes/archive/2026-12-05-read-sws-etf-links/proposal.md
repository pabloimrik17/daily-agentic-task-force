## Why

Simply Wall St now links ETF holdings under `/etfs/<country>/<exchange>-<ticker>` instead of `/stocks/<country>/<industry>/<exchange>-<ticker>/<slug>`. The stonks engine reads only `/stocks/` links. The ETF holding is never collected, the holdings count check fails ("SWS portfolio shows 27 holdings but 26 tickers were derived"), and every `stonks:sync` run stops in phase 1 while an ETF is in the portfolio. `excludedTickers` cannot help: the count check runs before any check. An ETF on the watchlist would stop phase 2 the same way. Task: [pabloimrik17/daily-agentic-task-force#89](https://github.com/pabloimrik17/daily-agentic-task-force/issues/89).

## What Changes

- **Listing links have two shapes.** A link is a listing when its path is a stock listing, `/stocks/<country>/<industry>/<exchange>-<ticker>/…` (4 or more segments, read from the 4th), or an ETF listing, `/etfs/<country>/<exchange>-<ticker>` (3 or more segments, read from the 3rd). Anything else is not a listing. The exchange spelling rules and the ticker normalisation are shared by both shapes.
- **The old ETF shape keeps working.** SWS still links some ETF listings under `/stocks/`, so that shape stays accepted for ETFs.
- **The SWS portfolio collector gathers `/stocks/` and `/etfs/` holding links.** Links in the footer, navigation and header are still left out.
- **The watchlist collector and its row actions recognise `/etfs/` links too.** This covers the shared row definition, the per-row link and the row-menu path guard, so an ETF item is read, and can be removed, like a stock item.
- **The unreadable message names both shapes**, e.g. `SWS portfolio link <href> is not a /stocks/ or /etfs/ listing path`.
- Committed as `fix(stonks)`: a patch release of the stonks plugin. There are no configuration or migration steps.

**Non-goals** (from the task's definition):

- Naming the holding rows the collector skipped in the count-mismatch stop reason.
- Verifying ETF row removal on the live watchlist page.
- Any change to `excludedTickers` or to check A's treatment of excluded tickers.
- Glossary or ADR changes.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `stonks-inputs`: a new requirement defines the two listing-link shapes and the unreadable case. The SWS portfolio read and the watchlist items requirement say that a holding or an item links to a stock or ETF listing, and gain ETF scenarios.

## Impact

- `plugins/stonks/src/inputs/sws-portfolio.ts`: `listingFromHref`, its comments and the unreadable message. `plugins/stonks/src/inputs/watchlist.ts` reuses `listingFromHref` and changes with it, with no edit.
- `plugins/stonks/src/browser/sws-portfolio.ts` and `plugins/stonks/src/browser/watchlist.ts`: the link selectors.
- Tests: `plugins/stonks/src/inputs/browser.test.ts`, `plugins/stonks/src/browser/guards.test.ts` (including its pinned selector) and possibly `plugins/stonks/src/browser/syntax.test.ts`.
- `openspec/specs/stonks-inputs/spec.md`, on archive.
