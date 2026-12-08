## ADDED Requirements

### Requirement: Simply Wall St listing links

A Simply Wall St listing link SHALL be read in either of two shapes. One is a stock listing, `/stocks/<country>/<industry>/<exchange>-<ticker>/…`, under which SWS still links some ETFs. The other is an ETF listing, `/etfs/<country>/<exchange>-<ticker>`, whose further segments are ignored. The listing SHALL be the exchange and ticker of the `<exchange>-<ticker>` segment. A holding link in neither shape SHALL make the SWS portfolio unreadable, naming the link and both shapes.

#### Scenario: ETF linked under /etfs/

- **WHEN** a holding links to `/etfs/gb/lse-ffix`
- **THEN** its listing is exchange `lse` and ticker `FFIX`

#### Scenario: ETF linked under /stocks/

- **WHEN** a holding links to `/stocks/gb/diversified-financials/lse-ffix/fixture-funds-world-ucits-etf-shares`
- **THEN** its listing is exchange `lse` and ticker `FFIX`

#### Scenario: ETF link with further segments

- **WHEN** a holding links to `/etfs/gb/lse-ffix/fixture-funds`
- **THEN** its listing is exchange `lse` and ticker `FFIX`

#### Scenario: ETF country index

- **WHEN** a holding links to `/etfs/us`, which has no listing segment
- **THEN** the SWS portfolio is reported as unreadable, naming `/etfs/us` and both listing shapes

#### Scenario: Link in neither shape

- **WHEN** a holding links to `/news/us/acme-quarterly-results`
- **THEN** the SWS portfolio is reported as unreadable, naming `/news/us/acme-quarterly-results` and both listing shapes

## MODIFIED Requirements

### Requirement: SWS portfolio read

The SWS portfolio SHALL be read in the user's browser, from the URL in the configuration. Its tickers SHALL be derived only from the portfolio's holding entries, not from other text on the page. Each holding entry SHALL be a link to a stock listing or an ETF listing. The number of tickers derived SHALL equal the holdings count the page itself shows; a difference SHALL make the SWS portfolio unreadable.

#### Scenario: Ticker mentioned outside the holdings

- **WHEN** the page footer mentions a ticker that is not a holding
- **THEN** that ticker is not part of the SWS portfolio

#### Scenario: Count disagrees

- **WHEN** the page shows 21 holdings and 20 tickers are derived
- **THEN** the SWS portfolio is reported as unreadable, naming both counts

#### Scenario: ETF holding counts

- **WHEN** the page shows 5 holdings, four of them stocks linked under `/stocks/` and one an ETF linked under `/etfs/`
- **THEN** 5 tickers are derived, the ETF's among them, and the SWS portfolio is read

#### Scenario: ETF linked outside the holdings

- **WHEN** the page footer links an ETF under `/etfs/` that is not a holding
- **THEN** that ETF is not part of the SWS portfolio

### Requirement: Watchlist items and capacity

For every item, the Watchlist read SHALL yield the exact `EXCHANGE:TICKER` listing, taken from the page's embedded data or from the item's link to a stock listing or an ETF listing. It SHALL also yield the watchlist's current count and capacity as the page shows them.

#### Scenario: Exchange-qualified items

- **WHEN** the watchlist holds Acme on NYSE
- **THEN** the read yields `NYSE:ACME` for that item

#### Scenario: Capacity

- **WHEN** the page shows the watchlist at 23 of 50
- **THEN** the read yields count 23 and capacity 50

#### Scenario: ETF item

- **WHEN** a watchlist row links to `/etfs/gb/lse-ffix` and embeds no listing
- **THEN** the row is read as an item with exchange `lse` and ticker `FFIX`, and the row's menu can be opened by its link path like a stock item's
