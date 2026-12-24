import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decode } from '@toon-format/toon';
import { digest, screeningPacket } from '../../dist/index.js';
import type { CompactPacket, FullPacket, Host, PacketInput } from '../../dist/index.js';
import { wire } from '../../dist/src/output.js';
import { npmEnvironment, testEnvironment } from '../../scripts/environment.ts';
import { testTime } from './depth.ts';

export const formats = ['json', 'toon'] as const;
export type Format = typeof formats[number];

/** Install the built extension in a caller-owned disposable project for real CLI reads. */
export function packetCli(root: string) {
  const project = fileURLToPath(new URL('../../', import.meta.url));
  const stage = join(root, 'extension');
  for (const path of ['manifest.json', 'package.json', 'dist/index.js', 'dist/src']) cpSync(join(project, path), join(stage, path), { recursive: true });
  symlinkSync(join(project, 'node_modules'), join(root, 'node_modules'), 'junction');
  const home = join(root, 'isolated-home');
  mkdirSync(home);
  const env = {
    ...testEnvironment(npmEnvironment(process.env)),
    HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home, XDG_DATA_HOME: home,
    PM_PATH: join(root, '.agents', 'pm'), PM_TELEMETRY_DISABLED: '1', PM_SENTRY_DISABLED: '1',
    GIT_CEILING_DIRECTORIES: root,
  };
  const pm = join(project, 'node_modules', '@unbrained', 'pm-cli', 'dist', 'cli.js');
  /** Run native dispatch with exact output bytes and a bounded child lifetime. */
  function run(args: string[], status = 0) {
    const result = spawnSync(process.execPath, [pm, ...args], { cwd: root, env, encoding: 'utf8', timeout: testTime(60_000), maxBuffer: 2 ** 20 });
    assert.ifError(result.error);
    assert.equal(result.status, status, result.stderr + result.stdout);
    return result.stdout;
  }
  run(['package', 'install', './extension', '--project']);
  return run;
}

/** Read a wire page and independently verify corruption detection and final budgeting. */
export function decodePage(text: string, format: Format): CompactPacket {
  const page = (format === 'toon' ? decode(text) : JSON.parse(text)) as CompactPacket;
  const { page_digest, output_fit, ...body } = page;
  assert.equal(page.schema_version, 2);
  assert.equal(page.ok, true);
  assert.equal(digest(body), page_digest, 'Page payload digest differs');
  assert.equal(digest(page.protocol), page.protocol_digest, 'Page protocol digest differs');
  assert.deepEqual(page.judgment_axes, ['reviewer_slots (judgments only)', 'criteria', 'value', 'reason_index'], 'Unknown judgment layout');
  assert.equal(page.output_complete, page.offset === 0 && page.rows.length === page.total);
  assert.equal(page.next_cursor === null, page.offset + page.rows.length === page.total);
  const maximum = Math.max(...formats.map(encoding => Buffer.byteLength(wire(page, encoding))));
  assert.equal(output_fit.output_bytes, maximum);
  assert.equal(output_fit.estimated_tokens, Math.ceil(maximum / 4));
  assert.deepEqual(output_fit.included_indices, Array.from({ length: page.rows.length - 1 }, (_, index) => index));
  assert.equal(output_fit.total_candidates, output_fit.included_indices.length + output_fit.omitted_count);
  assert.ok(Buffer.byteLength(text) <= maximum);
  assert.ok(maximum <= Math.min(output_fit.token_budget * 4, 32768));
  assert.equal(page.omission_receipt.has_omissions, true);
  assert.equal(page.omission_receipt.omitted_field_group_count, 1);
  assert.deepEqual(page.omission_receipt.omitted_field_groups, [{ name: 'audit_vectors', restore_with: `pm screen packet ${page.owner_id} --candidate <id> --budget 8192` }]);
  return page;
}

/** Read stable contiguous pages and reconstruct decisions from wire data alone. */
export function rebuildStream(texts: string[], format: Format) {
  let offset = 0;
  const decisions = [];
  const aliases = [];
  const pages = texts.map(text => decodePage(text, format));
  const shared = pages.map(({ rows: _rows, page_digest: _hash, output_fit: _fit, reasons: _reasons, labels: _labels,
    next_cursor: _cursor, offset: _offset, output_complete: _complete, ...header }) => header);
  const first = pages[0];
  assert.ok(first, 'Missing first page');

  for (const [index, page] of pages.entries()) {
    assert.equal(page.offset, offset, 'Missing, duplicate or reordered page');
    assert.deepEqual(shared[index], shared[0], 'Page headers differ');
    assert.ok(page.rows.length > 0 && page.offset + page.rows.length <= page.total);
    offset += page.rows.length;
    const [reviewerAxis, criterionAxis, ...columns] = page.judgment_axes;
    const [reviewerKey] = reviewerAxis.split(' ');
    assert.equal(reviewerKey, 'reviewer_slots');
    const reviewers = page.protocol[reviewerKey];
    const criteria = page.protocol[criterionAxis];
    /** Decode the declared vector axes and explicitly verify every reference. */
    function reasons(judgment: (string | number)[]) {
      assert.equal(judgment.length, criteria.length * columns.length);
      return Object.fromEntries(criteria.map(({ criterion_id }, i) => {
        const base = i * columns.length;
        const value = judgment[base + columns.indexOf('value')];
        const pointer = judgment[base + columns.indexOf('reason_index')];
        assert.ok(['met', 'not_met', 'unknown'].includes(String(value)));
        assert.ok(typeof pointer === 'number' && Number.isInteger(pointer) && pointer >= 0);
        const reason = page.reasons[pointer];
        assert.equal(typeof reason, 'string', 'Missing reason text');
        return [criterion_id, { value, reason }];
      }));
    }

    for (const row of page.rows) {
      const { candidate, label_index, source } = row;
      assert.ok(Number.isInteger(label_index) && label_index >= 0);
      const label = page.labels[label_index];
      assert.equal(typeof label, 'string', 'Missing label');
      if ('alias' in row) {
        aliases.push({ entry: { entry_id: row.alias, canonical_candidate_id: candidate, label, source_ref: source }, canonical_entry_id: row.canonical_entry_id, reason: row.reason, evidence_refs: row.evidence_refs });
        continue;
      }
      assert.equal(row.judgments.length, reviewers.length);
      const judgments = reviewers.map((reviewer, i) => [reviewer, row.judgments[i] === null ? null : reasons(row.judgments[i]!)] as const);
      const exclusion_reasons = row.exclusion_reasons ?? [];
      decisions.push({
        entry: { entry_id: row.entry_id ?? candidate, canonical_candidate_id: candidate, label, source_ref: source },
        decision: {
          candidate, disposition: row.disposition, primary_reason: exclusion_reasons[0] ?? null, exclusion_reasons,
          unknown_criteria: row.unknown_criteria ?? [], missing_reviewers: judgments.filter(([, judgment]) => judgment === null).map(([reviewer]) => reviewer),
          judgments: Object.fromEntries(judgments.filter(([, judgment]) => judgment !== null)),
          amendment_reasons: row.amendment_reasons ?? [],
          stale_adjudication: row.adjudication?.stale ?? false,
          adjudication: row.adjudication ? { reasons: reasons(row.adjudication.judgment), rationale: row.adjudication.rationale } : null,
        },
      });
    }
  }
  assert.equal(offset, first.total, 'Missing last page');
  assert.equal(new Set([...decisions, ...aliases].map(row => row.entry.entry_id)).size, first.total, 'Repeated entry');
  assert.ok(first.imported >= first.canonical);
  assert.equal(first.canonical, Object.values(first.counts).reduce((sum, count) => sum + count, 0));
  if (first.query_candidate === undefined) {
    assert.equal(decisions.length, first.canonical);
    assert.equal(aliases.length, first.imported - first.canonical);
    for (const [disposition, count] of Object.entries(first.counts)) assert.equal(decisions.filter(row => row.decision.disposition === disposition).length, count);
  } else {
    assert.deepEqual(decisions.map(row => row.decision.candidate), [first.query_candidate]);
    assert.ok(aliases.every(row => row.entry.canonical_candidate_id === first.query_candidate));
  }
  return { decisions, aliases, first };
}

/** Project v1 decisions onto the public v2 retention contract without using its encoder. */
export function comparableFullRows(rows: FullPacket['rows']) {
  return rows.map(({ entry, decision }) => {
    const { assessments, adjudication, ...rest } = decision;
    /** Keep original ternary values and reasons keyed by criterion identity. */
    const reasons = (vector: (typeof assessments)[number]['vector']) => Object.fromEntries(vector.map(value => [value.criterion_id, { value: value.value, reason: value.reason }]));
    return {
      entry,
      decision: {
        ...rest, judgments: Object.fromEntries(assessments.map(row => [row.reviewer, reasons(row.vector)])),
        amendment_reasons: assessments.filter(row => row.amendment_reason !== undefined).map(row => ({ reviewer: row.reviewer, reason: row.amendment_reason })),
        adjudication: adjudication === null ? null : { reasons: reasons(adjudication.vector), rationale: adjudication.rationale },
      },
    };
  });
}

/** Compare population context and recoverable accounting to the exact v1 report. */
export function compareReport(page: CompactPacket, report: FullPacket['report']) {
  for (const key of ['question', 'protocol', 'scope_description', 'source_completeness', 'current_freshness', 'independent_review_verified', 'imported', 'canonical', 'counts'] as const) {
    assert.deepEqual(page[key], report[key]);
  }
  for (const key of ['population_digest', 'protocol_digest', 'source_manifest_digest'] as const) assert.equal(page[key], report.receipt[key]);
  const { included, excluded, uncertain, pending, conflict } = page.counts;
  assert.equal(page.imported - page.canonical, report.aliases);
  assert.equal(page.imported === page.canonical + report.aliases, report.receipt.imported_equals_canonical_plus_aliases);
  assert.equal(page.canonical === included + excluded + uncertain + pending + conflict, report.receipt.canonical_equals_disposition_sum);
  assert.equal(included + excluded, report.receipt.decisions);
  assert.equal(uncertain + pending + conflict, report.receipt.unresolved);
  assert.equal(uncertain + pending + conflict === 0, report.receipt.screening_complete);
  assert.equal(page.canonical, report.receipt.accounted_for);
  assert.equal(page.canonical === Object.values(page.counts).reduce((sum, count) => sum + count, 0), report.receipt.complete_accounting);
}

/** Rebuild whole-frame reason tallies and unresolved identities from decision rows. */
export function compareReasons(stream: ReturnType<typeof rebuildStream>, report: FullPacket['report'] & { unresolved: { candidate: string; disposition: string }[] }) {
  const { decisions } = stream;
  for (const [field, reasons] of [
    ['primary_reasons', decisions.flatMap(({ decision }) => decision.exclusion_reasons.slice(0, 1))],
    ['all_witnessed_reasons', decisions.flatMap(({ decision }) => decision.exclusion_reasons)],
  ] as const) {
    const counts = [...new Set(reasons)].sort().map(criterion => ({ criterion, count: reasons.filter(reason => reason === criterion).length }));
    assert.deepEqual(counts, report[field]);
  }
  assert.deepEqual(decisions.map(row => row.decision)
    .filter(row => ['pending', 'uncertain', 'conflict'].includes(row.disposition))
    .map(({ candidate, disposition }) => ({ candidate, disposition })), report.unresolved);
}

/** Deliver the SDK stream and verify that real CLI stdout is the same framing and payload. */
export async function compactStream(host: Host, input: PacketInput, cli?: ReturnType<typeof packetCli>) {
  const texts = { json: [] as string[], toon: [] as string[] };
  let cursor: string | undefined;
  do {
    const page = await screeningPacket(host, { ...input, compact: true, cursor });
    assert.equal(page.output_fit.token_budget, 1600);
    for (const format of formats) {
      const output = wire(page, format);
      if (cli) assert.equal(cli(['screen', 'packet', input.id, '--compact',
        ...(input.candidate ? ['--candidate', input.candidate] : []),
        ...(input.limit ? ['--limit', String(input.limit)] : []),
        ...(cursor ? ['--cursor', cursor] : []),
        ...(format === 'json' ? ['--json'] : [])]), output);
      texts[format].push(output);
    }
    cursor = page.next_cursor ?? undefined;
  } while (cursor);
  return texts;
}
