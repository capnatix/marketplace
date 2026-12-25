# Capnatix report marketplace

Ready-made reports for Capnatix. Each report is a small file that describes a report design: which
data model it reads, which columns it shows, and how it groups, filters and sorts. A report file never
holds your data, SQL or code. A Capnatix instance reads `https://templates.capnatix.com` and lets people
import a report into their own fund.

Licence: Apache-2.0 (see `LICENSE`). Every report file carries `"license": "Apache-2.0"`. This repository
does not take outside contributions; only collaborators open pull requests.

## How publishing works

`main` holds sources only. It never contains `index.json`. When a change merges to `main`, the
`publish` workflow:

1. checks out the Capnatix app validator from the latest `capnatix/capnatix` `main`,
2. runs the tests and validates every report file with the same code the app runs on import,
3. builds `dist/` (`index.json` with the SHA-256 of every file, the report files unchanged, `CNAME`, `.nojekyll`),
4. deploys `dist/` to GitHub Pages, and
5. tags the commit `pub-<date>-<short sha>`.

The pull request check (`validate` workflow) runs the same tests and validation, so a problem shows
before merge. A `sign` job then signs `dist/index.json` (Ed25519, detached `index.json.sig`) with the
`MARKETPLACE_SIGNING_KEY` secret of the `marketplace-signing` environment and checks the result against
`keys/marketplace-public-keys.json`. While that list is empty and no secret is set, the index is published
unsigned; setting the repository variable `REQUIRE_SIGNING` to `true` makes a missing key fail the job.

An instance can take up to 24 hours plus about 10 minutes to show a new or yanked report, because it
caches the list.

## Layout

```
reports/<key>/<version>.json   one report file per version (the Capnatix report file format: v1, or v2 when the report chooses an aggregate per column)
yanked.json                    versions withdrawn from the index
scripts/                       validate, build and tests (Node, no dependencies of their own)
.github/                       the workflows and the validator checkout step
CNAME                          templates.capnatix.com
LICENSE
```

## Add a report

1. Create a branch and add `reports/<key>/<version>.json`. Copy an existing file as a start.
2. Open a pull request. The `validate` check must pass. One reviewer approves.
3. Merge. The publish runs by itself.

### Publishing an exported report

A report exported from the Report Builder has no `version`, `license` or `publisher`; the helper adds them.

1. In Capnatix, open the report in the Report Builder and export it (JSON or YAML). The file may hold several reports.
2. Check out this repository and `capnatix/capnatix` (see below), then run:
   `CAPNATIX_DIR=/path/to/capnatix npm run add-report -- path/to/export.json`
   Options: `--version X.Y.Z` (default `1.0.0` for a new key, else the next patch above the highest existing version), `--publisher` (default `Capnatix`), `--license` (default `Apache-2.0`), `--category`, `--dry-run`.
3. Review the new `reports/<key>/<version>.json` file(s) and any warnings (a filter value that looks like an email address or URL). The helper validates them with the same check as CI and refuses to overwrite an existing version.
4. Create a branch, `git add reports/`, and open a pull request.

To change a report, add a new version (`1.0.1`, `1.1.0`) in a new file. To run the checks locally, check out
`capnatix/capnatix` (current `main`), run `npm ci --omit=dev --ignore-scripts` in its
`app/backend`, then:

```
CAPNATIX_DIR=/path/to/capnatix npm test
CAPNATIX_DIR=/path/to/capnatix npm run validate
```

## Rules

A report file fails the check if any of these is not true:

- It is valid for the app: known data model, columns, filters and sort; `minAppVersion` is a version such as `1.0.0`. The check does not compare `minAppVersion` with an app version; the app does that when a report is imported.
- It holds exactly one report. `key` and `version` match the folder and file name (`reports/<key>/<version>.json`). No two files have the same `key@version`.
- It sets `key`, `version`, `name`, `category`, `description`, `minAppVersion`, `license` (`Apache-2.0`) and `publisher`.
- `category` is exactly one of the six below.
- The file is UTF-8, no byte-order mark, LF line endings, at most 256 KB.
- Nothing else sits under `reports/`, and there is no `index.json` anywhere in the repository.
- A published version is never edited or removed. A change is a new version. The check compares each file with the live `index.json`.

A filter value that looks like an email address or a URL only produces a warning; read it before you merge.
Reports are designs, not data: no customer, investor or company names, no figures. Reports built for
one customer are not published here; they are handed over as a file.

### Withdraw a version

Add an entry to `yanked.json` with the file's SHA-256 (from the live `index.json`):

```
{ "yanked": [ { "key": "sample-report", "version": "1.0.0", "reason": "Wrong dataset", "sha256": "<64 hex>" } ] }
```

The version leaves the index and is not published. Copies already imported stay as they are. The file may stay in
`reports/` or be deleted; if it stays it must keep the same bytes.

## Categories

| Category | For reports about |
|---|---|
| Pipeline | Deals, sourcing and dealflow stages |
| Transactions | Rounds, allotments and amounts invested |
| Investors | Commitments, calls for money and investor positions |
| Portfolio | Holdings, valuations and returns |
| Funds | Fund-level figures |
| Other | Anything that fits none of the above |

## The validator version

There is no pin. Every check and publish uses the latest `capnatix/capnatix` `main`, so a change to the app's report
rules can start failing existing files without a change here. The published `index.json` records the commit used in
`build.validatedAgainst`; for a local run it is the `HEAD` of `CAPNATIX_DIR` unless `CAPNATIX_COMMIT` is set.

## Public logs

This repository is public, so workflow logs are too. The scripts print file names and validator messages only,
never file contents, platform source or secrets.

## Repository settings (owner)

- Pages: source = GitHub Actions; custom domain `templates.capnatix.com`, HTTPS enforced.
- Secret `CAPNATIX_READ_KEY`: a read-only deploy key on `capnatix/capnatix` (its private half here, public half in that repo's deploy keys).
- Branch protection on `main`: pull request required, the `validate` check required, one approval, code owners on `reports/`, `scripts/`, `.github/` and `yanked.json` (fill in `.github/CODEOWNERS` first).
- A tag ruleset on `pub-*` that blocks updates and deletes.
- Actions: restrict workflows to this repository's own and pinned third-party actions; do not run workflows from fork pull requests with secrets.
