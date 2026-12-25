## Context

See proposal.md for the problem. The stonks engine reads Simply Wall St pages through thin collectors: JavaScript source strings in `plugins/stonks/src/browser/` that gather links and counters and leave every decision to the engine (archived design `2026-10-06-add-stonks-plugin`, D8 to D10). One parser, `listingFromHref` in `plugins/stonks/src/inputs/sws-portfolio.ts`, turns a link into a listing. The SWS portfolio parser uses it, and the watchlist parser falls back to it when a row embeds no `uniqueSymbol`. Four selectors decide which anchors are links at all, all `a[href*="/stocks/"]`:

- the SWS portfolio collector (`browser/sws-portfolio.ts`);
- the watchlist's shared `ROWS` definition;
- the per-row link in its `COLLECT`;
- the row-menu path guard (`browser/watchlist.ts`).

`guards.test.ts` runs these sources on a fake page whose queries answer by exact selector string, so its pinned selector is part of the contract.

Facts from the grill:

- Live ETF pages have the shape `/etfs/<country>/<exchange>-<ticker>`, for example `/etfs/us/nysearca-spy`. Adding a slug returns 404.
- `/etfs/us` is a country index page.
- SWS still links some ETF listings under the old `/stocks/` shape, so both shapes are live at the same time.

## Goals / Non-Goals

**Goals:** an ETF holding or watchlist item linked under `/etfs/` is collected and read like a stock. Every other link still fails loudly.

**Non-Goals:** the non-goals of proposal.md. Also no new exchange spellings: an ETF exchange slug such as `nysearca` keeps its slug spelling, as any exchange outside `KNOWN_EXCHANGES` already does.

## Decisions

### D1. The shared parser picks the listing segment by prefix

`listingFromHref` splits the path into segments as it does today and picks the listing segment by the first segment:

| First segment | Segments needed | Listing segment |
| --- | --- | --- |
| `stocks` | 4 or more | the 4th (unchanged) |
| `etfs` | 3 or more | the 3rd |
| anything else | none | `null` (not a listing) |

The dash split, the `KNOWN_EXCHANGES` spellings and `normaliseTicker` stay shared. `/etfs/us` has 2 segments, so it is not a listing.

The rule accepts trailing segments under `/etfs/` even though live ETF pages carry no slug (human decision). It matches the `/stocks/` rule, and a slug added later would not stop the run again.

Alternatives considered:

- A second, ETF-only parser. It would duplicate the exchange and ticker rules, and the watchlist fallback would need to call both parsers.
- An exact 3-segment rule for `/etfs/`. It was rejected for the reason above.

### D2. Both link shapes stay accepted

`/stocks/` links stay valid for ETFs (human decision): SWS links both shapes today. The existing fixture holding `lse-ffix` under `/stocks/` and its assertion in `inputs/browser.test.ts` stay unchanged, and act as the regression guard for this decision.

### D3. One link selector shared by every collector and row action

All four selectors become `a[href*="/stocks/"], a[href*="/etfs/"]`, defined once as a constant in `plugins/stonks/src/browser/` and interpolated into each source string. `guards.test.ts` pins that exact string in place of `STOCK_LINKS`.

The match stays a substring match (`*=`), not a prefix match (`^=`), because pages may carry absolute hrefs (`guards.test.ts` already uses one). The footer, navigation and header exclusion does not change.

The watchlist is extended as well (human decision). The watchlist parser accepts `/etfs/` through D1 anyway, and collectors that match only stocks would leave the same failure waiting in phase 2.

`rowMenuRefusal` (`steps/watchlist.ts`) and `rowArgs` (`browser/index.ts`) compare the path verbatim and never inspect its shape, so they do not change.

### D4. The unreadable message names both shapes

The message for a link that is not a listing becomes `SWS portfolio link <href> is not a /stocks/ or /etfs/ listing path`. The watchlist's message (`… no listing in its link …`) does not name a shape, so it stays as it is. The header comment of `inputs/sws-portfolio.ts`, the JSDoc of `listingFromHref` and the doc of `absoluteHref` name both shapes. `absoluteHref` already resolves any path, so the report's ETF link opens the `/etfs/` page.

### D5. No glossary or ADR change

This is an agent decision. **Position** and **Excluded ticker** already cover an ETF, and the link shape is an implementation detail. The plugin README does not mention link shapes.

## Assumptions

No human was available in this stage (AFK). Where the definition left a gap, I assumed the following:

- **A1.** I merged `origin/main` into the task branch before writing the spec delta. `main` had split the "Watchlist read" requirement, so the delta modifies "Watchlist items and capacity", as it reads on `main`. A delta written against the branch's older text would have failed at archive.
- **A2.** The spec states the link shapes once, as a new requirement ("Simply Wall St listing links"). The SWS portfolio read and the watchlist items requirement each gain a sentence and ETF scenarios. The alternative, putting the shapes in both requirements, would repeat them and push the SWS portfolio read past 500 characters.
- **A3.** One selector constant serves all four places (D3), so the collectors and the row actions cannot drift apart. The definition asks only that they "recognise `/etfs/` links".
- **A4.** The new parser cases live in `inputs/browser.test.ts`, as inline envelopes or a new fixture file. The existing fixtures stay byte-for-byte unchanged, so the old-shape test passes unchanged, as the acceptance criteria require.
- **A5.** (implement stage) The shared selector is `LISTING_LINKS`, exported from the existing `plugins/stonks/src/browser/envelope.ts`, which both collectors already import, instead of a new module. The new parser cases are inline envelopes in `inputs/browser.test.ts`; no fixture file was added.

## Risks / Trade-offs

- **A link under `/etfs/` that is not a listing now stops the read.** Inside the holdings scope, such a link (a country index, a discovery link) makes the SWS portfolio unreadable instead of being skipped. → This is accepted. It is the same loud failure a stray `/stocks/` link causes today, and the message names the href.
- **Substring matching also matches `/etfs/` deeper in a path**, such as `/discover/etfs/…`. → It fails loudly the same way, never silently.
- **ETF row removal on the live watchlist page stays unverified.** This is a non-goal. → The guard tests cover the row-menu path check with an `/etfs/` row. The live `stonks:sync` run after release covers phase 1.

## Migration Plan

None. The change is a patch release of the stonks plugin with no configuration change. Rolling back means reverting the commit.
