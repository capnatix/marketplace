# Capnatix report marketplace

Ready-made reports for Capnatix. Each report is a small file that describes a report design: which
data model it reads, which columns it shows, and how it groups, filters and sorts. A report file never
holds your data, SQL or code. A Capnatix instance reads this repository and lets people import a report
into their own fund.

This repository is a draft. The index is not signed yet, and the app does not read it yet.

## Layout

```
index.json                       what the app reads: one entry per report, with its category
reports/<key>/<version>.json     one report file per version (the Capnatix report file format, v1)
LICENSE                          not added yet (Apache-2.0 is proposed)
```

- `<key>` is the report's stable id: lower case letters, digits, dots, dashes and underscores.
- `<version>` is a three-part version such as `1.0.0`. A published version is never edited; a change is a new version.
- Each file holds exactly one report, in the same `capnatix-report` format that the app exports and imports,
  so a file here can also be downloaded and imported by hand.
- `index.json` lists every report with its name, category, description, data model, minimum app version,
  file path and the SHA-256 of that file. The app checks the hash before it imports anything.

## Categories

Every report has one category, set in its file and repeated in the index. The marketplace page groups by it.

| Category | For reports about |
|---|---|
| Pipeline | Deals, sourcing and dealflow stages |
| Transactions | Rounds, allotments and amounts invested |
| Investors | Commitments, calls for money and investor positions |
| Portfolio | Holdings, valuations and returns |
| Funds | Fund-level figures |
| Other | Anything that fits none of the above |

## Reports in this draft

| Category | Report | Data model |
|---|---|---|
| Pipeline | Dealflow by stage | `dealflow_pipeline` |
| Pipeline | Pipeline by sector | `dealflow_pipeline` |
| Pipeline | Deals by source type | `company_stats` |
| Transactions | Transactions by round type | `transactions` |
| Transactions | Investment by year | `transactions` |
| Transactions | Transaction register | `transactions` |
| Investors | Commitments by investor | `investor_positions` |
| Investors | Commitments by stage | `investor_positions` |
| Portfolio | Holdings by sector | `portfolio_holdings` |
| Portfolio | Top holdings by valuation | `portfolio_holdings` |

There is no report in the Funds category yet.

## Rules for a report

1. It must import cleanly into a current Capnatix instance (the app checks the file before it adds anything).
2. It carries the design only. No customer names, no investor or company names in filters, no figures.
3. It sets `key`, `version`, `name`, `category`, `description`, `minAppVersion`, `license` and `publisher`.
4. Reports built for one customer are not published here; they are handed over as a file.
5. The Capnatix team publishes by pull request. There is no in-app publishing.

## Still to decide

- Who holds the key that signs `index.json`, and whether one approver is enough.
- The licence (Apache-2.0 is proposed).
- The environment setting that tells an instance where this repository is.
