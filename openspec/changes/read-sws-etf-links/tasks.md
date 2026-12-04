## 1. Parse both listing-link shapes

- [x] 1.1 In `plugins/stonks/src/inputs/sws-portfolio.ts`, make `listingFromHref` pick the listing segment by prefix: `stocks` with 4 or more segments uses the 4th, `etfs` with 3 or more uses the 3rd, and anything else is `null` (design D1). Change the unreadable message to `SWS portfolio link <href> is not a /stocks/ or /etfs/ listing path` (D4). Update the header comment, the `listingFromHref` JSDoc and the `absoluteHref` doc so they name both shapes. Verify in `plugins/stonks/src/inputs/browser.test.ts`, without editing the existing fixtures (design A4):
    - a holding linked as `/etfs/gb/lse-ffix` reads as `{ exchange: "lse", ticker: "FFIX" }`, and the count matches;
    - `/etfs/gb/lse-ffix/fixture-funds` reads the same;
    - a holding linked as `/etfs/us` makes the read unreadable;
    - a `/news/…` link is unreadable, and the message names the href and both shapes;
    - the same ticker under both shapes counts once;
    - the existing "derives tickers from the holding links only" test passes unchanged.
- [x] 1.2 Verify in `plugins/stonks/src/inputs/browser.test.ts` that a watchlist row with no `uniqueSymbol`, linked as `/etfs/gb/lse-ffix`, reads as an item with exchange `lse` and ticker `FFIX`. No code change is expected in `plugins/stonks/src/inputs/watchlist.ts`.

## 2. Collect /etfs/ links in the browser

- [x] 2.1 Define one link selector, `a[href*="/stocks/"], a[href*="/etfs/"]`, as a constant in `plugins/stonks/src/browser/`, and use it in the SWS portfolio collector (`plugins/stonks/src/browser/sws-portfolio.ts`), keeping the footer, nav and header exclusion (design D3). Update the collector's header comment. In `plugins/stonks/src/browser/guards.test.ts`, replace the pinned `STOCK_LINKS` with the new string, and add an `/etfs/` holding to `swsPortfolioPage` and an `/etfs/` link to its footer. Verify that the `sws-portfolio` describe block collects the `/etfs/` holding and not the footer's `/etfs/` link.
- [x] 2.2 Use the same constant in `plugins/stonks/src/browser/watchlist.ts`, in the shared `ROWS` definition, the per-row link in `COLLECT` and the row-menu path guard, and update the `ROWS` doc comment ("each stock link"). Verify in `plugins/stonks/src/browser/guards.test.ts`:
    - the watchlist collector returns a row linked under `/etfs/` with its href;
    - `watchlist-row-menu` opens the menu of a row linked to an `/etfs/` path, and dispatches nothing when that row links elsewhere.

    Run `plugins/stonks/src/browser/syntax.test.ts` to confirm that every source still compiles.

## 3. Checks

- [ ] 3.1 Run `bun run test`, `bun run typecheck`, `bun run lint:eslint`, `bun run lint:oxfmt`, `bun run lint:knip` and `bun run lint:fallow`, and confirm all pass. Confirm that `openspec validate read-sws-etf-links --strict` passes.

## Workflow follow-up

- After release, the user runs `stonks:sync` against the live portfolio. Phase 1 should derive every holding, the ETF included, and check A should compare the ETF with IBKR.
- Archive the change once it is merged.
