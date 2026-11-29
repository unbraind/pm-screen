import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createExtensionTestHarness, decodeToon } from '@unbrained/pm-cli/sdk/testing';
import extension, { digest, reviewTrackerFrame, TrackerReviewInputSchema } from '../dist/index.js';
import type { ScreeningEnvelope, TrackerReviewInput } from '../dist/index.js';
import { firstPass } from '../dist/src/tracker-frame.js';
import type { CorpusSet } from './corpus.ts';
import { fixture, hasCode, source } from './helpers.ts';

const corpus = JSON.parse(await readFile('test/fixtures/public-corpus.json', 'utf8')) as {
  sets: CorpusSet[]; policy_digest: string; review: { recorder: string };
};
const rows = corpus.sets.find(set => set.key === 'tracker-items')!.rows;
const policy_sha256 = reviewTrackerFrame().policy_sha256;
const record = source('synthetic-attestation');
const approval = { author: 'fixture-maintainer', role: 'maintainer' as const, record, policy_sha256 };
const empty: TrackerReviewInput = { protocol_approval: null, second_pass: null, adjudication: null };

/** Synthetic comparisons exercise the real frozen IDs without supplying public review evidence. */
function syntheticPass(): NonNullable<TrackerReviewInput['second_pass']> {
  return {
    author: 'fixture-reviewer', independently_prepared: true, record, policy_sha256,
    assessments: rows.map(row => ({
      candidate: row.id, source_sha256: row.source_ref.content_digest, inclusion: row.assessment.inclusion,
      exclusion: row.assessment.exclusion, reason: 'Synthetic comparison control',
    })),
  };
}

test('published comparison pins every original source and preserves missing external evidence', async () => {
  const report = reviewTrackerFrame();
  assert.equal(policy_sha256, createHash('sha256').update(await readFile('docs/policy-examples.md')).digest('hex'));
  assert.equal(policy_sha256, corpus.policy_digest);
  assert.deepEqual(firstPass, rows.map(row => [row.id, row.source_ref.content_digest, row.assessment.inclusion, row.assessment.exclusion]));
  assert.equal(new Set(rows.map(row => row.id)).size, 80);
  assert.equal(report.evidence_origin, 'published');
  assert.equal(report.candidates, 80);
  const frame = corpus.sets.find(set => set.key === report.frame)!;
  assert.equal(report.source_completeness, frame.complete ? 'declared_complete' : 'declared_partial', 'Preserve the original sampling qualification');
  assert.equal(report.protocol_approval, null, 'No supplied approval must remain absent');
  assert.equal(report.reviewer_agreement, null, 'Missing second pass must remain unmeasured');
  assert.equal(report.second_pass, null);
  assert.equal(report.adjudication, null);
  const approved = reviewTrackerFrame({ ...empty, protocol_approval: approval });
  assert.deepEqual(approved.protocol_approval, approval, 'A supplied approval must retain its policy and evidence pin');
  assert.equal(approved.evidence_origin, 'caller_supplied');
  assert.equal(approved.reviewer_agreement, null);
  assert.equal(TrackerReviewInputSchema.safeParse({ ...empty, protocol_approval: { ...approval, role: 'reviewer' } }).success, false);
  assert.throws(() => reviewTrackerFrame({ ...empty, protocol_approval: { ...approval, policy_sha256: '1'.repeat(64) as typeof policy_sha256 } }), hasCode('invalid_input'), 'Another policy must refuse');
});

test('full vector comparisons precede adjudication and retain the original disagreement', () => {
  const pass = syntheticPass();
  const input = { ...empty, second_pass: pass };
  const allAgreed = reviewTrackerFrame(input);
  assert.deepEqual(allAgreed.reviewer_agreement, { compared: 80, agreed: 80, disagreed: [], awaiting_adjudication: [] });
  assert.equal(allAgreed.protocol_approval, null);
  // Both labels remain excluded on the first changed row. The criterion-level difference still counts.
  const sameLabel = pass.assessments.find(row => row.inclusion === 'not_met' && row.exclusion === 'not_met')!;
  const other = pass.assessments.find(row => row.inclusion === 'unknown')!;
  sameLabel.exclusion = 'met';
  other.inclusion = 'met';
  const opposed = reviewTrackerFrame(input);
  const disputed = rows.filter(row => [sameLabel.candidate, other.candidate].includes(row.id)).map(row => row.id);
  assert.deepEqual(opposed.reviewer_agreement, { compared: 80, agreed: 78, disagreed: disputed, awaiting_adjudication: disputed }, 'Both criteria must count before adjudication');
  assert.notEqual(opposed.second_pass!.digest, allAgreed.second_pass!.digest);
  const reversed = { ...pass, assessments: pass.assessments.toReversed() };
  assert.deepEqual(reviewTrackerFrame({ ...input, second_pass: reversed }).second_pass, opposed.second_pass);
  const decision = { candidate: sameLabel.candidate, inclusion: 'unknown' as const, exclusion: 'met' as const, rationale: 'Synthetic explicit decision' };
  const adjudication = { author: 'fixture-adjudicator', policy_sha256, record, second_pass_digest: opposed.second_pass!.digest, decisions: [decision] };
  const resolved = reviewTrackerFrame({ ...input, adjudication, protocol_approval: approval });
  assert.deepEqual(resolved.reviewer_agreement, { ...opposed.reviewer_agreement, awaiting_adjudication: [other.candidate] }, 'Resolution must remove only its pending candidate');
  assert.deepEqual(resolved.adjudication?.decisions, [{ candidate: decision.candidate, inclusion: 'unknown', exclusion: 'met' }]);
  assert.deepEqual(resolved.adjudication?.record, record);
  for (const invalid of [
    { ...empty, adjudication },
    { ...input, adjudication: { ...adjudication, second_pass_digest: allAgreed.second_pass!.digest } },
    { ...input, adjudication: { ...adjudication, decisions: [decision, decision] } },
    { ...input, adjudication: { ...adjudication, decisions: [{ ...decision, candidate: 'outside' }] } },
  ]) assert.throws(() => reviewTrackerFrame(invalid), hasCode('invalid_input'), 'Stale and unsupported adjudications must refuse');
});

test('independent submissions require distinct attribution and every bound source exactly once', () => {
  const pass = syntheticPass();
  const [first, ...remaining] = pass.assessments;
  for (const changed of [
    { ...pass, author: ' ' + corpus.review.recorder.toUpperCase() + ' ' },
    { ...pass, assessments: remaining },
    { ...pass, assessments: [...pass.assessments, first] },
    { ...pass, assessments: [remaining[0], ...remaining] },
    { ...pass, assessments: [{ ...first, candidate: 'outside' }, ...remaining] },
    { ...pass, assessments: [{ ...first, source_sha256: digest('wrong snapshot') }, ...remaining] },
    { ...pass, assessments: [{ ...first, reason: '' }, ...remaining] },
  ]) assert.throws(() => reviewTrackerFrame({ ...empty, second_pass: changed }), hasCode('invalid_input'), 'Changed attribution or frame must refuse');
  assert.equal(TrackerReviewInputSchema.safeParse({ ...empty, second_pass: { ...pass, independently_prepared: false } }).success, false);
});

test('corpus-review uses the SDK receipt and both CLI formats on a non-git tracker', async t => {
  const { pmRoot } = await fixture(t, false);
  const ext = await createExtensionTestHarness(extension, { capabilities: ['commands', 'schema', 'renderers'] });
  t.after(() => ext.deactivate());
  const command = 'screen corpus-review';
  ext.assertCommandContract({ command });
  for (const input of [undefined, { ...empty, protocol_approval: approval, second_pass: syntheticPass() }]) {
    const options = input ? { input: JSON.stringify(input) } : {};
    const { result } = await ext.runCommand({ command, pmRoot, options });
    const receipt = result as ScreeningEnvelope;
    assert.equal(receipt.ok, true);
    assert.deepEqual(receipt.data, reviewTrackerFrame(input), 'Dispatch must return the frozen-frame SDK comparison');
    for (const format of ['json', 'toon'] as const) {
      const output = await ext.runRendererOverride({ format, command, result });
      assert.deepEqual(format === 'json' ? JSON.parse(String(output.rendered)) : decodeToon(String(output.rendered)), result);
    }
  }
  const refusal = await ext.runCommand({ command, pmRoot, options: { input: '{}' } });
  assert.equal((refusal.result as ScreeningEnvelope).refusal?.code, 'invalid_input');
});
