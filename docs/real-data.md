# Public screening proof

The fixture freezes three separate candidate frames. Domain commands read none of the source candidates; the acquisition script is a separate, explicitly invoked test utility. It checks public repository metadata, downloads only pinned public tracker snapshots into disposable copies, certifies complete SDK lists, and selects the first 20 IDs per tracker. No canonical source tracker or private repository is read or modified.

The four public snapshots contain 138 pm-csv, 119 pm-beads, 163 pm-ops and 103 pm-brief items. Their commit IDs, selected IDs and artifact digests are in `test/fixtures/public-corpus.json`. Public issues are all open non-PR issues from pm-csv, pm-beads and pm-brief, with REST pagination exhausted. Search hits retain the exact submitted query; search engine recall is unknown.

Criteria were recorded in `docs/policy-examples.md` before acquisition. Each frozen row has a source digest, bounded label, criterion vector and recorded reason. Native reference content digests hash the exact complete JSON item projection; the empty JSON pointer identifies that snapshot. Original raw candidate byte counts are retained without copying authors or full tracker bodies into public fixtures.

| Frame | Candidates | Included | Excluded | Unresolved |
| --- | ---: | ---: | ---: | ---: |
| Open issues: release-workflow failures | 5 | 3 | 2 | 0 |
| Four public trackers: explicit SDK capability gaps | 80 | 2 | 74 | 4 uncertain |
| Search hits: lost or omitted context | 2 | 1 | 1 | 0 |

Every imported real candidate has one canonical identity; real alias count is zero. For every report, imported equals canonical plus aliases, and canonical equals included plus excluded plus pending plus uncertain plus conflict. All candidates are accounted for. The 80-item frame remains incomplete as a screening decision because four candidates are explicitly uncertain; that is distinct from complete accounting.

The tracker frame's primary exclusion counts are 10 under the release/version-only criterion and 64 under the inclusion criterion. Both open-issue exclusions use the package-behavior criterion. The excluded search hit fails the context-loss inclusion criterion. All witnessed secondary reasons remain available and may overlap. Reasons and unresolved identities are in the machine receipt and fixture.

## Mechanical correctness and reviewer limits

All 87 submitted real criterion vectors match the independent mechanical truth table and explicit expected-ID sets. The oracle does not call the production reducer. This checks implementation consistency, not the scientific or domain accuracy of the submitted judgments.

One implementing recorder prepared the public judgments. No second independent reviewer or maintainer protocol approval was supplied. Agreement, blinding and independent adjudication are therefore **not measured**. A package Feature retains that acceptance work for the orchestrator. Two named slots alone would not establish independence; no second pass has been fabricated.

The synthetic controls are separate: five exact aliases, ten unavailable-source candidates, three criterion disagreements and one changed source. Counts remain 15 imported = 10 canonical + 5 aliases. Before disagreement, all ten canonical candidates are uncertain and none excluded. After disagreement, seven are uncertain and three conflict. A changed-source adapter yields changed freshness without rewriting historical decisions.

## Full streams

The v1 baseline was reproduced at main commit `4d584f495363b31532752fad83abcf93cb449640`. All pages use the default 1,600-token budget. Each cell reports complete UTF-8 bytes followed by estimated tokens, calculated as `ceil(bytes / 4)` for the whole stream. The totals include every envelope, fit and omission receipt, protocol, cursor and newline. Compact CLI output is checked byte for byte against the fitted SDK renderings.

| Frame | Encoding | Raw bytes / tokens | v1 bytes / tokens | v2 bytes / tokens | v1 → v2 pages |
| --- | --- | ---: | ---: | ---: | ---: |
| Open issues | JSON | 7,459 / 1,865 | 15,432 / 3,858 | 3,727 / 932 | 3 → 1 |
| Open issues | TOON | 7,459 / 1,865 | 16,992 / 4,248 | 3,711 / 928 | 3 → 1 |
| Tracker items | JSON | 414,644 / 103,661 | 368,045 / 92,012 | 57,914 / 14,479 | 80 → 10 |
| Tracker items | TOON | 414,644 / 103,661 | 391,811 / 97,953 | 58,966 / 14,742 | 80 → 10 |
| Search hits | JSON | 6,555 / 1,639 | 5,422 / 1,356 | 2,855 / 714 | 1 → 1 |
| Search hits | TOON | 6,555 / 1,639 | 6,066 / 1,517 | 2,778 / 695 | 1 → 1 |

### Where v1 spends its bytes

Each group is the incremental wire size after adding its fields to the preceding groups, summed over all pages. Envelope includes the outer and inner owner/revision fields. Source identity includes the candidate entry, label and source pin. The decisions group includes criterion reasons, evidence references, and the non-digest audit payload. Digests are the report and assessment pins added after receipts.

| Field group | Issues JSON | Issues TOON | Tracker JSON | Tracker TOON | Search JSON | Search TOON |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Envelope | 1,653 | 1,581 | 44,400 | 42,480 | 549 | 525 |
| Protocol, question and scope | 1,905 | 1,794 | 52,960 | 50,000 | 664 | 629 |
| Source identity and labels | 1,727 | 1,385 | 34,176 | 31,480 | 745 | 587 |
| Decisions, criterion reasons and audit payload | 4,406 | 6,124 | 81,875 | 106,413 | 1,791 | 2,500 |
| Fit and accounting receipts | 2,541 | 2,742 | 71,200 | 75,120 | 812 | 897 |
| Digests | 2,067 | 2,229 | 41,520 | 44,400 | 774 | 837 |
| Continuation | 1,133 | 1,137 | 41,914 | 41,918 | 87 | 91 |
| Total | 15,432 | 16,992 | 368,045 | 391,811 | 5,422 | 6,066 |

### Cold resume

Each question asks for one candidate's decision, criterion reasons and the full population counts. The cold baseline rereads the entire raw frame plus its screening notes for each question. The ten tracker questions are the original resume set. The five issues and two search hits are each queried once to extend the comparison to those frames. The decoder compares the restored decisions, full criterion reasons and counts with the v1 answers.

| Frame | Questions | Encoding | Reread bytes / tokens | v1 bytes / tokens | v2 bytes / tokens |
| --- | ---: | --- | ---: | ---: | ---: |
| Open issues | 5 | JSON | 40,300 / 10,075 | 19,341 / 4,836 | 11,813 / 2,954 |
| Open issues | 5 | TOON | 40,300 / 10,075 | 20,951 / 5,238 | 11,293 / 2,824 |
| Tracker items | 10 | JSON | 4,265,430 / 1,066,358 | 40,804 / 10,201 | 25,061 / 6,266 |
| Tracker items | 10 | TOON | 4,265,430 / 1,066,358 | 43,812 / 10,953 | 24,097 / 6,025 |
| Search hits | 2 | JSON | 13,670 / 3,418 | 7,807 / 1,952 | 4,871 / 1,218 |
| Search hits | 2 | TOON | 13,670 / 3,418 | 8,492 / 2,123 | 4,669 / 1,168 |

## Compact page layout

- Each v2 page identifies the owner, revision, full protocol, protocol/population/source manifest digests, frozen scope and source and review qualifications. All pages carry full population disposition counts. Aliases equal `imported - canonical`. Accounted-for candidates equal `canonical`, which equals the sum of the five dispositions. Screening is complete when pending, uncertain and conflict are all zero. Primary reasons count once per excluded candidate. Counts across all witnessed exclusion reasons can overlap.
- Canonical rows give the decision, a zero-based `label_index` into that page's `labels`, and the original source descriptor. The entry ID equals `candidate` when `entry_id` is absent. The first `exclusion_reasons` entry supplies the primary reason. Absent reason or unknown-criterion lists are empty. Each page declares `judgment_axes: ["reviewer_slots (judgments only)", "criteria", "value", "reason_index"]`. The outer `judgments` list follows `protocol.reviewer_slots`, with `null` for a pending slot. Each reviewer's judgment and `adjudication.judgment` is a flat list of consecutive `[value, reason_index]` pairs in `protocol.criteria` order. Each reason index is zero-based into the page's `reasons`. Amendments retain their rationale. Adjudication also carries its rationale and stale status when present.
- Alias rows follow canonical rows and retain the alias ID, canonical candidate and entry IDs, alias label, exact source, reason and identity evidence references. A candidate query includes that candidate and its aliases. `offset` and `total` count query rows including aliases. `output_complete` is true when the page contains the whole query. Walk `next_cursor` until null with the same mode, candidate and limit. For a full stream, verify that offsets run contiguously from zero to `total` at the same owner revision. `page_digest` is the canonical SHA-256 digest of the page body with `page_digest` and `output_fit` excluded. It provides a corruption check for the received data.
- The SDK's `output_fit.total_candidates` and `included_indices` refer to the rows offered after the mandatory first row. Use the page's `total` for the query denominator and `rows.length` for the page size.
- The stream restores decisions and recorded reasons, unresolved identities, source version pointers, aliases and accounting. Source contents, live freshness, reviewer independence, assessment evidence references, recorder/timestamp metadata and adjudication pins require the corresponding source or audit read.

Use the omission receipt's single-candidate command to read the audit vectors.

```sh
pm screen packet proof-open-issues --candidate pm-beads-192 --budget 8192
```

For an oversized v1 witness, use the authorized native owner read and select the candidate. Verify `item_hash` against the page revision before using current data for a historical answer. For an older revision, use `pm history <owner> --full --output-limit unbounded --output-budget unbounded --json` to locate the corresponding history version by its `after_hash`, then use `pm get <owner> --at <version>`.

```sh
pm get proof-open-issues --output-include full --output-budget unbounded --output-limit unbounded --json |
  jq --arg candidate pm-beads-192 '
    .item.screen_state |
    {assessments: [.assessments[] | select(.candidate == $candidate)],
     adjudications: [.adjudications[] | select(.candidate == $candidate)]}'
```

Regenerate the recorded numbers with `npm run test:real-data`. Normal release tests regenerate all receipt fields from the frozen public fixtures without network access and compare them with the committed receipt, including counts, byte measurements and digests. Resume packets are independently checked against the 6400-byte default ceiling, and freshness inspection must preserve the stored state and revision. The explicit `node scripts/acquire-corpus.ts` command only prepares an ignored review file; it never changes the submitted judgments automatically. Corpus policy and read-boundary canaries reject private repositories, new unreviewed read roots and credential-shaped content.

New issue acquisitions record `body_state` as `missing` for a null body and `present` for every string, including an empty body or the word `null`. Content digests bind the exact JSON title/body pair. Existing frozen snapshots retain their original representation and digests. Public web URI paths are preserved during text minimization; surrounding local paths are omitted.
