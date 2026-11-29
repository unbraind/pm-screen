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

One implementing recorder prepared the public judgments. No second independent reviewer or maintainer protocol approval was supplied. Agreement, blinding and independent adjudication are therefore **not measured**. The machine receipt records the outstanding evidence in `public_tracker_review`. Two named slots alone would not establish independence; no second pass has been fabricated.

The synthetic controls are separate: five exact aliases, ten unavailable-source candidates, three criterion disagreements and one changed source. Counts remain 15 imported = 10 canonical + 5 aliases. Before disagreement, all ten canonical candidates are uncertain and none excluded. After disagreement, seven are uncertain and three conflict. A changed-source adapter yields changed freshness without rewriting historical decisions.

## Independent review of the tracker frame

`pm screen corpus-review --json` and the SDK function `reviewTrackerFrame()` return the published evidence. The receipt currently has 80 candidates and null values for approval, second pass, reviewer agreement and adjudication. The 80 selected IDs form a declared subset of the four snapshots. An approval on its own leaves agreement unmeasured. The historical mechanical figure covers all 87 vectors across three frames.

For an independent pass, give the reviewer the predeclared rule in item 2 of [the frozen protocol](policy-examples.md) and an answer-free manifest. The following projection emits only candidate IDs, pinned source locations and snapshot hashes. Run it before handing over the manifest. The original fixture and the mechanical receipt contain the first recorder’s answers.

```sh
jq '{policy_sha256: .policy_digest, candidates: [
  .sets[] | select(.key == "tracker-items") | .rows[] |
  {candidate: .id, public_snapshot, source_ref}
]}' test/fixtures/public-corpus.json > review-manifest.json
```

Assess the title, description, body and comments in each pinned item. For each candidate record `candidate`, `source_sha256` (the manifest’s `source_ref.content_digest`), `inclusion`, `exclusion` and a `reason`. Both criteria accept `met`, `not_met` and `unknown`. Freeze and attribute that review before comparing answers.

The SDK accepts `reviewTrackerFrame(evidence)`. The CLI accepts the same JSON via standard input.

```sh
pm screen corpus-review --input - --json < evidence.json
pm screen corpus-review --input - < evidence.json
```

The top-level input has three nullable fields. Supply null for each missing record. Each supplied record needs an `author` attribution key, the frozen `policy_sha256` and a `record` with an HTTPS `public_uri` and the SHA-256 `content_digest` of the supporting artifact. The policy SHA-256 is `7895972aff12e8ffe8f84c83408208c470c87cecd37a1045c78a243c53f2f1fd`.

| Field | Additional content |
| --- | --- |
| `protocol_approval` | `role: "maintainer"` and an attributable decision approving item 2 of that exact policy |
| `second_pass` | `independently_prepared: true` and `assessments` containing exactly one source-bound row per frozen ID |
| `adjudication` | The returned `second_pass.digest` as `second_pass_digest`, plus one or more disputed `decisions`. Each decision has `candidate`, `inclusion`, `exclusion` and `rationale` |

Agreement counts an item only when both criterion values match, including explicit unknowns. The report gives the original denominator, number agreed, disputed IDs and IDs awaiting adjudication. An adjudication records the chosen vector and points to the attributed rationale. It preserves the original agreement. The secondary pass digest normalizes row order to the frozen manifest.

Caller-supplied records carry `evidence_origin: caller_supplied`. The caller verifies the referenced documents, maintainer authority and independent preparation. Running the comparison reads no external source and makes no change to the published receipt. Published results have `evidence_origin: published`.

## Bytes and resume

| Frame | Raw bytes | Packet bytes (all pages) | Raw estimated tokens | Packet estimated tokens | Pages | Largest page tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Open issues | 7,459 | 16,992 | 1,865 | 4,248 | 3 | 1,587 |
| Tracker items | 414,644 | 391,811 | 103,661 | 97,953 | 80 | 1,251 |
| Search hits | 6,555 | 6,066 | 1,639 | 1,517 | 1 | 1,517 |

`docs/real-data-receipt.json` records exact final envelopes, pages, tokens and ten resume questions. Estimates are ceil(UTF-8 bytes/4), not actual model-token usage. The full packet stream includes repeated population receipts and source witnesses; small corpora can cost more than their raw inputs. This is reported rather than presented as universal compression.

Ten resume questions ask for a named candidate's disposition and exact recorded reason together with the complete population counts. Each answer is checked against the frozen notes and independent expected decisions, and each packet obeys the default 1600-token ceiling. The baseline rereads the same complete raw candidate frame plus screening notes for each question; the packet restores the answer and exact counts directly. This is a cold-resume comparison, not a claim against a cached manual index, a live-agent efficiency measurement or a provider token benchmark.

Regenerate the recorded numbers with `npm run test:real-data`. Normal release tests regenerate all receipt fields from the frozen public fixtures without network access and compare them with the committed receipt, including counts, byte measurements and digests. Resume packets are independently checked against the 6400-byte default ceiling, and freshness inspection must preserve the stored state and revision. The explicit `node scripts/acquire-corpus.ts` command only prepares an ignored review file; it never changes the submitted judgments automatically. Corpus policy and read-boundary canaries reject private repositories, new unreviewed read roots and credential-shaped content.

New issue acquisitions record `body_state` as `missing` for a null body and `present` for every string, including an empty body or the word `null`. Content digests bind the exact JSON title/body pair. Existing frozen snapshots retain their original representation and digests. Public web URI paths are preserved during text minimization; surrounding local paths are omitted.
