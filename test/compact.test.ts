import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { createExtensionCommandSdk, decodeQueryCursorEnvelope, encodeQueryCursor } from '@unbrained/pm-cli/sdk';
import { assessCandidate, digest, envelope, fitEnvelope, readScreening, resolveScreening, screeningPacket } from '../dist/index.js';
import { runCommand } from '../dist/src/commands.js';
import { wire } from '../dist/src/output.js';
import { definition, fixture, hasCode, request, source, vector } from './helpers.ts';
import { compactStream, comparableFullRows, compareReport, decodePage, formats, packetCli, rebuildStream } from './support/packet.ts';

test('compact pages preserve opposed, stale, unresolved and alias records without audit vectors', async t => {
  const spec = definition(4, ['second', 'first']);
  const first = spec.population.entries[0];
  const alias = { ...first, entry_id: 'entry-0-alias', label: 'Alias label', source_ref: { public_uri: 'https://example.org/alias', content_digest: first.source_ref.content_digest } };
  const secondTarget = spec.population.entries[2];
  const secondAlias = { ...secondTarget, entry_id: 'entry-2-alias' };
  const aliasReasons = ['Identical version in a second location.', 'Identical snapshot imported twice.'];
  const aliasEvidence = [[source('alias-proof')], [secondAlias.source_ref]];
  for (const [index, { entry, target }] of [{ entry: alias, target: first }, { entry: secondAlias, target: secondTarget }].entries()) {
    spec.population.entries.push(entry);
    spec.population.alias_witnesses.push({ entry_id: entry.entry_id, canonical_entry_id: target.entry_id, reason: aliasReasons[index], evidence_refs: aliasEvidence[index] });
  }
  spec.population.entries[1].source_ref = { item_id: 'source-item', item_hash: digest('native revision'), field_pointer: '/body', content_digest: digest('body snapshot'), citation_id: 'public-citation' };
  spec.population.entries[3].entry_id = spec.population.entries[3].canonical_candidate_id;
  spec.protocol.criteria.reverse();
  const { root, host, id } = await fixture(t, true, spec);
  const cli = packetCli(root);
  assert.match(cli(['screen', 'packet', '--help']), /--compact[ ]+Return v2 decisions and source pointers/);
  const assess = async (index: number, reviewer: string, values = vector()) => assessCandidate(host, await request(host, id, `candidate-${index}`, reviewer, undefined, values));
  await assess(0, 'first');
  await assess(0, 'second', vector('not_met', 'met'));
  let owner = await readScreening(host, id);
  await resolveScreening(host, { id, revision: owner.revision, op: 'resolution', candidate: 'candidate-0',
    assessment_digests: owner.state.assessments.map(row => row.assessment_digest), vector: vector(), rationale: 'I compared the conflicting reasons.' });
  const resolved = await screeningPacket(host, { id, compact: true, candidate: 'candidate-0' });
  assert.equal('adjudication' in resolved.rows[0] && resolved.rows[0].adjudication?.stale, false);
  owner = await readScreening(host, id);
  const prior = owner.state.assessments.find(row => row.reviewer === 'second')!;
  await assessCandidate(host, {
    ...await request(host, id, 'candidate-0', 'second', 'amendment', vector('not_met', 'not_met')),
    previous_digest: prior.assessment_digest, amendment_reason: 'Updated my exclusion judgment.',
  });
  for (const reviewer of ['second', 'first']) await assess(1, reviewer, vector('unknown', 'unknown'));
  await assess(2, 'first');
  for (const reviewer of ['second', 'first']) await assess(3, reviewer, vector('not_met', 'met'));
  const before = await readScreening(host, id);
  const expected = await screeningPacket(host, { id }, { budget: 8192 });
  assert.deepEqual(expected.report.counts, { included: 0, excluded: 1, pending: 1, uncertain: 1, conflict: 1 });
  const texts = await compactStream(host, { id, limit: 2 }, cli);
  const candidate = await compactStream(host, { id, candidate: 'candidate-0', limit: 1 });
  const withoutAlias = await screeningPacket(host, { id, candidate: 'candidate-1', compact: true });
  assert.equal(withoutAlias.total, 1);
  assert.equal(withoutAlias.output_complete, true);
  for (const format of formats) {
    const restored = rebuildStream(texts[format], format);
    assert.deepEqual(restored.decisions, comparableFullRows(expected.rows), 'Decoded judgments must match full packet criterion and reviewer identities');
    assert.deepEqual(restored.aliases, [
      { entry: alias, canonical_entry_id: first.entry_id, reason: aliasReasons[0], evidence_refs: aliasEvidence[0] },
      { entry: secondAlias, canonical_entry_id: secondTarget.entry_id, reason: aliasReasons[1], evidence_refs: aliasEvidence[1] },
    ]);
    compareReport(restored.first, expected.report);
    const cold = rebuildStream(candidate[format], format);
    assert.deepEqual(cold.decisions, restored.decisions.slice(0, 1));
    assert.deepEqual(cold.aliases, restored.aliases.slice(0, 1));
    compareReport(cold.first, expected.report);
    const tail = decodePage(texts[format].at(-1)!, format);
    assert.equal(tail.offset, 4);
    assert.equal(tail.next_cursor, null);
    assert.equal(tail.output_complete, false);
    assert.equal(tail.revision, restored.first.revision);
    assert.deepEqual(tail.protocol, restored.first.protocol);
    const modified = structuredClone(restored.first);
    const [reason] = modified.reasons;
    modified.reasons[0] = (reason[0] === 'X' ? 'Y' : 'X') + reason.slice(1);
    assert.equal(Buffer.byteLength(wire(modified, format)), Buffer.byteLength(texts[format][0]));
    assert.throws(() => rebuildStream([wire(modified, format), ...texts[format].slice(1)], format), /Page payload digest differs/);
    assert.throws(() => rebuildStream([texts[format][0], texts[format][2]], format), /Missing, duplicate or reordered page/);
    assert.throws(() => rebuildStream(texts[format].slice(0, -1), format), /Missing last page/);
    const { page_digest: _digest, output_fit, ...body } = restored.first;
    const unknown = { ...body, judgment_axes: [...body.judgment_axes].reverse() };
    assert.throws(() => decodePage(wire({ ...unknown, page_digest: digest(unknown), output_fit }, format), format), /Unknown judgment layout/);
    for (const axis of ['criteria', 'reviewer_slots'] as const) {
      const swapped = structuredClone(body);
      swapped.protocol[axis].reverse();
      assert.throws(() => decodePage(wire({ ...swapped, page_digest: digest(swapped), output_fit }, format), format), /Page protocol digest differs/);
    }
  }
  const audit = await screeningPacket(host, { id, candidate: 'candidate-0' }, { budget: 8192 });
  assert.deepEqual(audit.rows, expected.rows.slice(0, 1));
  const fitted = fitEnvelope(host, envelope(audit), 8192);
  for (const format of formats) {
    assert.equal(cli(['screen', 'packet', id, '--candidate', 'candidate-0', '--budget', '8192', ...(format === 'json' ? ['--json'] : [])]), wire(fitted, format));
  }
  const snapshot = JSON.parse(cli(['get', id, '--output-include', 'full', '--output-budget', 'unbounded', '--output-limit', 'unbounded', '--json']));
  assert.equal(snapshot.item_hash, decodePage(texts.json[0], 'json').revision);
  assert.deepEqual(snapshot.item.screen_state.assessments.filter((row: { candidate: string }) => row.candidate === 'candidate-0').sort((a: { reviewer: string }, b: { reviewer: string }) => a.reviewer.localeCompare(b.reviewer)), audit.rows[0].decision.assessments);
  assert.ok(texts.json.every(text => !/recorded_at|assessment_digest/.test(text)));
  assert.ok(texts.json.flatMap(text => decodePage(text, 'json').rows).filter(row => 'judgments' in row).every(row => !('evidence_refs' in row)));
  assert.deepEqual(await readScreening(host, id), before);
});

test('compact cursors refuse stale revisions, changed modes, queries and invalid positions', async t => {
  const { root, pmRoot, native, host, id } = await fixture(t, true, definition(2));
  const { next_cursor } = await screeningPacket(host, { id, limit: 1, compact: true });
  assert.ok(next_cursor);
  const cursor = decodeQueryCursorEnvelope(next_cursor);
  for (const invalid of ['bad', encodeQueryCursor(cursor.fingerprint, 'entry-0'), encodeQueryCursor(cursor.fingerprint, 'entry-1', 0), encodeQueryCursor(cursor.fingerprint, 'entry-1', 1)]) {
    await assert.rejects(screeningPacket(host, { id, limit: 1, compact: true, cursor: invalid }), hasCode('stale_cursor'));
  }
  const handled = await runCommand('packet', { command: 'screen packet', args: [id], options: { compact: true, limit: '1' }, global: { author: 'fixture' }, pm_root: pmRoot, sdk: createExtensionCommandSdk(pmRoot, native) });
  assert.deepEqual(handled, await screeningPacket(host, { id, limit: 1, compact: true }));
  const v1 = await screeningPacket(host, { id, limit: 1 });
  await assert.rejects(screeningPacket(host, { id, limit: 1, compact: true, cursor: v1.next_cursor! }), hasCode('stale_cursor'));
  await assert.rejects(screeningPacket(host, { id, limit: 1, cursor: next_cursor }), hasCode('stale_cursor'));
  await assert.rejects(screeningPacket(host, { id, limit: 2, compact: true, cursor: next_cursor }), hasCode('stale_cursor'));
  await assert.rejects(screeningPacket(host, { id, limit: 1, compact: true, candidate: 'candidate-0', cursor: next_cursor }), hasCode('stale_cursor'));
  await assessCandidate(host, await request(host, id));
  await assert.rejects(screeningPacket(host, { id, limit: 1, compact: true, cursor: next_cursor }), hasCode('stale_cursor'));
  const cli = packetCli(root);
  const refusal = JSON.parse(cli(['screen', 'packet', id, '--limit', '1', '--compact', '--cursor', next_cursor, '--json'], 4));
  assert.equal(refusal.refusal.code, 'stale_cursor');
});

test('compact budgets fit complete rows at 1600 tokens and the hard 32 KiB ceiling', async t => {
  const spec = definition(60);
  for (const entry of spec.population.entries) entry.label = '📄'.repeat(160);
  const { root, host, id } = await fixture(t, true, spec);
  const cli = packetCli(root);
  const input = { id, limit: 60, compact: true } as const;
  const normal = await screeningPacket(host, input);
  const maximum = await screeningPacket(host, input, { budget: 100_000 });
  assert.equal(normal.output_fit.token_budget, 1600);
  assert.equal(maximum.output_fit.token_budget, 8192);
  assert.ok(normal.rows.length < maximum.rows.length && maximum.rows.length < spec.population.entries.length);
  assert.ok(maximum.output_fit.output_bytes > 31_000);
  for (const format of formats) {
    const text = wire(maximum, format);
    assert.deepEqual(decodePage(text, format), maximum);
    assert.equal(cli(['screen', 'packet', id, '--compact', '--limit', '60', '--output-budget', 'unbounded', ...(format === 'json' ? ['--json'] : [])]), text);
  }
  const refusal = JSON.parse(cli(['screen', 'packet', id, '--compact', '--budget', '1', '--json'], 2));
  assert.equal(refusal.refusal.code, 'output_budget');
  const minimum = refusal.refusal.details.minimum_usable_budget;
  assert.ok(minimum > 1);
  assert.equal((await screeningPacket(host, { id, compact: true }, { budget: minimum })).rows.length, 1);
});

test('default full packet bytes match the main baseline for a fixed snapshot', async t => {
  const { host, id } = await fixture(t, true, definition(2));
  const found = await host.client.get(id, { outputInclude: 'full', outputBudget: 'unbounded', outputLimit: 'unbounded' });
  const pinned = { ...host, client: { ...host.client, get: (async () => ({ ...found, item_hash: 'a'.repeat(64) })) as typeof host.client.get } };
  const page = await screeningPacket(pinned, { id, limit: 1 });
  assert.deepEqual(await screeningPacket(pinned, { id, limit: 1, compact: false }), page);
  const fitted = fitEnvelope(host, envelope(page));
  const hashes = formats.map(format => createHash('sha256').update(wire(fitted, format)).digest('hex'));
  assert.deepEqual(hashes, ['92d9262729d37e45382aa0db08cd508f7edf4024c689fbcb837ba53e12028155', '936944efeed0ce887c6b1ef5ace5efa5e135fa091e54848d63c442bb787865dc']);
});
