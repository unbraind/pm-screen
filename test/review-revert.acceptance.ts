import assert from 'node:assert/strict';
import { mkdtempSync, cpSync, symlinkSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { boundedNode, proveMutation, passingCount } from './revert-harness.ts';
import { npmEnvironment, testEnvironment } from '../scripts/environment.ts';
const root = mkdtempSync(join(tmpdir(), 'screen-review-revert-'));
const env = testEnvironment(npmEnvironment(process.env)); const receipts = [];
/** Execute each proof with bounded workers in the disposable copy, never the reviewed checkout. */
const execute = boundedNode(root, env, 600000);
/** Starts the real command line for every recorded page, about 200 seconds on a hosted Node 22 runner. */
const slowest = 'command line pages equal the SDK pages on every recorded frame';
/** Baseline cohorts with a time limit each. The two filters are complements, so a new test always lands in one of them. */
const cohorts = [
  ['edge', 'review', 'corpus-input', 'identity', 'privacy-policy', 'audit', 'corpus-privacy', 'round2', 'revert-harness'].map(name => `test/${name}.test.ts`),
  ['--test-skip-pattern', slowest, 'test/real-data.test.ts'],
  ['--test-name-pattern', slowest, 'test/real-data.test.ts'],
];
const attribution = "const recorder = KeySchema.safeParse(host.author);\n    insist(recorder.success, 'invalid_input', 'Recorder attribution requires a compatible key', 'Select an author key of 1-96 ASCII letters, digits, underscores, periods, colons or hyphens, starting with a letter or digit; reserved prototype names are forbidden');\n    const state = structuredClone(snapshot.state); const result = apply(state, normalized, parse(KeySchema, recorder.data));";
const recorded = JSON.parse(readFileSync('docs/real-data-receipt.json', 'utf8')) as { corpus: { candidates: number; all_packet_bytes: number; completeness_receipt: { source_manifest_digest: string } }[]; synthetic_controls: { changed_sources: number } };
/** Mutate a measured receipt field without baking fixture-specific counts into the proof. */
function fieldValue(name: string, value: string | number): string { return `${JSON.stringify(name)}: ${JSON.stringify(value)}`; }
const first = recorded.corpus[0];
const mutations = [
  { name: 'untouched-before-retry', file: 'src/api.ts', from: 'const next = all.find(entry => !mine.has(entry.canonical_candidate_id)) ?? all.find(entry => deriveEligibility(protocol, mine.get(entry.canonical_candidate_id)!.vector, true).unknown_criteria.length > 0) ?? null;', to: 'const next = all.find(entry => !mine.has(entry.canonical_candidate_id) || deriveEligibility(protocol, mine.get(entry.canonical_candidate_id)!.vector, true).unknown_criteria.length > 0) ?? null;', test: 'test/round2.test.ts', pattern: 'next work reaches', failure: /Untouched work must precede uncertain retries/ },
  { name: 'node-budget', file: 'src/privacy.ts', from: '++nodes <= 262144', to: '++nodes >= 0', test: 'test/round2.test.ts', pattern: 'aggregate node scanning', failure: /Every graph visit must consume a finite budget/ },
  { name: 'ci-repository-isolation', file: 'scripts/environment.ts', from: '!/^(?:GITHUB_|RUNNER_|CI$)/i.test(key)', to: 'Boolean(key)', test: 'test/identity.test.ts', pattern: 'identity gate', failure: /Disposable repositories must exclude parent CI context/ },
  { name: 'privileged-bun', file: '.github/workflows/release.yml', from: '    uses: unbraind/pm-ops/', to: "    steps:\n      - uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6\n        with:\n          bun-version: '1.3.5'\n    uses: unbraind/pm-ops/", test: 'test/audit.test.ts', pattern: 'every CI and release runtime', failure: /Privileged jobs must exclude unused Bun execution/ },
  { name: 'revert-cause-oracle', file: 'test/revert-harness.ts', from: 'assert.match(output, failure);', to: 'void failure;', test: 'test/revert-harness.test.ts', pattern: 'revert evidence refuses', failure: /Unrelated failures must never certify a behavioral revert/ },
  { name: 'null-body', file: 'scripts/corpus-input.ts', from: 'row.body === null ? row.title : `${row.title}\\n${row.body}`', to: '`${row.title}\\n${row.body}`', test: 'test/corpus-input.test.ts', pattern: 'issue acquisition', failure: /Public issue/ },
  { name: 'recorder-remedy', file: 'src/api.ts', from: attribution, to: 'const state = structuredClone(snapshot.state); const result = apply(state, normalized, parse(KeySchema, host.author));', test: 'test/review.test.ts', pattern: 'recorder key', failure: /Recorder attribution/ },
  { name: 'public-uri', file: 'src/privacy.ts', from: 'if (!URL.canParse(match[0])) continue;', to: 'if (Boolean(1)) continue;', test: 'test/privacy-policy.test.ts', pattern: 'shared private path policy', failure: /URI bytes must remain exact/ },
  { name: 'acquisition-uri', file: 'scripts/corpus-input.ts', from: "mapOutsideWebUris(text, part => mapPrivatePaths(part, () => '[local path omitted]'))", to: "text.replace(/\\/(?:home|Users)\\/[^\\s\"'`<>]+/g, '[local path omitted]')", test: 'test/corpus-input.test.ts', pattern: 'acquisition minimization', failure: /local path omitted/ },
  { name: 'identity-uri', file: 'src/privacy.ts', from: '(?<![\\w./-])', to: '', test: 'test/identity.test.ts', pattern: 'identity gate', failure: /Private path policy failed/ },
  { name: 'malformed-uri', file: 'src/schema.ts', from: 'if (!URL.canParse(value)) return false; ', to: '', test: 'test/review.test.ts', pattern: 'malformed public URIs', failure: /The host outcome could not be verified/ },
  { name: 'shared-private-policy', file: 'scripts/corpus-input.ts', from: "mapPrivatePaths(part, () => '[local path omitted]')", to: "part.replace(/\\/(?:home|Users)\\/[^\\s\"'`<>]+/g, '[local path omitted]')", test: 'test/privacy-policy.test.ts', pattern: 'shared private path policy', failure: /Shared private path minimization|Relative and public evidence/ },
  { name: 'stored-vector', file: 'src/kernel.ts', from: 'parse(VectorSchema, raw, stored)', to: 'parse(VectorSchema, raw)', test: 'test/review.test.ts', pattern: 'stored legacy text', failure: /Private paths/ },
  { name: 'stored-protocol', file: 'src/kernel.ts', from: 'parse(ProtocolSchema, rawProtocol, stored)', to: 'parse(ProtocolSchema, rawProtocol)', test: 'test/review.test.ts', pattern: 'stored legacy text', failure: /Private paths/ },
  { name: 'stored-next', file: 'src/api.ts', from: 'deriveEligibility(protocol, assessment.vector, true)', to: 'deriveEligibility(protocol, assessment.vector)', test: 'test/review.test.ts', pattern: 'stored legacy text', failure: /Private paths/ },
  { name: 'stored-output', file: 'src/output.ts', from: 'guardSubmitted(value.warnings)', to: 'guardSubmitted(value)', test: 'test/review.test.ts', pattern: 'stored legacy text', failure: /Private paths/ },
  { name: 'aggregate-scanning', file: 'src/privacy.ts', from: 'scanned <= 1048576', to: 'scanned >= 0', test: 'test/privacy-policy.test.ts', pattern: 'submission scanning', failure: /Aggregate submission scanning must be bounded/ },
  { name: 'home-punctuation', file: 'src/privacy.ts', from: "while (path[end - 1] === '.')", to: 'while (Boolean(0))', test: 'test/privacy-policy.test.ts', pattern: 'shared private path policy', failure: /Home aliases with punctuation must refuse/ },
  { name: 'measured-agreement', file: 'test/corpus.ts', from: 'input.sets.reduce((n, set) => n + set.rows.length, 0)', to: '87', test: 'test/audit.test.ts', pattern: 'corpus measurement', failure: /Agreement must count the evaluated corpus/ },
  { name: 'pure-evaluation', file: 'test/corpus.ts', from: '    return result;', to: "    process.getBuiltinModule('node:fs').writeFileSync('docs/real-data-receipt.json', JSON.stringify(result)); return result;", test: 'test/audit.test.ts', pattern: 'corpus measurement', failure: /Evaluation must never overwrite the complete receipt/ },
  { name: 'runtime-provisioning', file: '.github/workflows/ci.yml', from: "bun-version: '1.3.5'", to: 'bun-version: latest', test: 'test/audit.test.ts', pattern: 'every CI and release runtime', failure: /Bun provisioning must pin the claimed version/ },
  { name: 'validated-string-cache', file: 'src/privacy.ts', from: 'if (validated.has(value)) return;', to: 'if (Boolean(0)) return;', test: 'test/privacy-policy.test.ts', pattern: 'submission scanning', failure: /Aggregate text scanning budget exceeded/ },
  { name: 'resolved-home', file: 'src/privacy.ts', from: '[homedir(), resolvedHome(homedir())]', to: '[homedir()]', test: 'test/privacy-policy.test.ts', pattern: 'home resolution', failure: /Resolved home paths must classify as private/ },
  { name: 'production-dynamic-import', file: 'test/corpus-privacy.test.ts', from: "assert.notEqual(node.type, 'ImportExpression', 'Dynamic production import');", to: 'void node;', test: 'test/corpus-privacy.test.ts', pattern: 'production import guard', failure: /Missing expected exception/ },
  { name: 'portable-path', file: 'scripts/consumer-tools.ts', from: "path.split(windows ? ';' : delimiter)", to: "path.split(delimiter)", test: 'test/audit.test.ts', pattern: 'linked consumer commands', failure: /Required consumer tool unavailable/ },
  { name: 'sdk-initialization', file: 'README.md', from: "await native.init('screening'", to: "await native.open('screening'", test: 'test/audit.test.ts', pattern: 'every CI and release runtime', failure: /SDK example must initialize a new tracker/ },
  // These three fault injections prove the new test assertions catch the advertised regressions.
  { name: 'resume-byte-oracle', file: 'test/corpus.ts', from: 'const text = wire(page, format);', to: "const text = wire(page, format).padEnd(6401, ' ');", test: 'test/real-data.test.ts', pattern: 'frozen public', failure: /Resume packet exceeds/ },
  { name: 'freshness-state-oracle', file: 'src/api.ts', from: "  return bounded(host, { owner_id: owner.id, revision: owner.revision, protocol_digest:", to: "  await host.client.update(owner.id, { field: [`screen_state=${canonical({ ...owner.state, assessments: [] })}`] });\n  return bounded(host, { owner_id: owner.id, revision: owner.revision, protocol_digest:", test: 'test/real-data.test.ts', pattern: 'five aliases', failure: /Freshness inspection must preserve/ },
  { name: 'receipt-count-oracle', file: 'docs/real-data-receipt.json', from: fieldValue('candidates', first.candidates), to: fieldValue('candidates', first.candidates + 1), test: 'test/real-data.test.ts', pattern: 'frozen public', failure: /Committed public receipt must match/ },
  { name: 'receipt-bytes-oracle', file: 'docs/real-data-receipt.json', from: fieldValue('all_packet_bytes', first.all_packet_bytes), to: fieldValue('all_packet_bytes', first.all_packet_bytes + 1), test: 'test/real-data.test.ts', pattern: 'frozen public', failure: /Committed public receipt must match/ },
  { name: 'receipt-digest-oracle', file: 'docs/real-data-receipt.json', from: fieldValue('source_manifest_digest', first.completeness_receipt.source_manifest_digest), to: fieldValue('source_manifest_digest', '0'.repeat(64)), test: 'test/real-data.test.ts', pattern: 'frozen public', failure: /Committed public receipt must match/ },
  { name: 'synthetic-receipt-oracle', file: 'docs/real-data-receipt.json', from: fieldValue('changed_sources', recorded.synthetic_controls.changed_sources), to: fieldValue('changed_sources', recorded.synthetic_controls.changed_sources + 1), test: 'test/real-data.test.ts', pattern: 'five aliases', failure: /Committed synthetic receipt must match/ },
];
try {
  for (const path of ['src', 'scripts', 'test', 'docs', '.github', 'README.md', 'index.ts', 'manifest.json', 'package.json', 'tsconfig.json']) cpSync(path, join(root, path), { recursive: true });
  symlinkSync(resolve('node_modules'), join(root, 'node_modules'), 'dir');
  assert.equal(execute(['node_modules/typescript/bin/tsc']).status, 0);
  // Node counts a file as one pass when a name filter matches nothing, so a renamed test must fail here.
  assert.ok(readFileSync('test/real-data.test.ts', 'utf8').includes(`test('${slowest}'`), 'The slowest baseline test must keep its name');
  const baselinePassed = cohorts.reduce((sum, cohort) => sum + passingCount(execute(['--test', '--test-concurrency=2', ...cohort])), 0);
  for (const mutation of mutations) {
    proveMutation(root, mutation.file, mutation.from, mutation.to, ['--test', '--test-concurrency=2', '--test-name-pattern', mutation.pattern, mutation.test], execute, mutation.failure);
    receipts.push({ mutation: mutation.name, regression_failed: true });
    console.log(`review-revert: ${mutation.name} failed on defect and passed after restoration`);
  }
  writeFileSync('review-revert-receipt.local.json', JSON.stringify({ baseline_passed: baselinePassed, mutations: receipts, all_restored_passed: true }, null, 2));
  console.log(`review-revert-gate: ${baselinePassed} baseline tests; ${receipts.length} defects detected; all restored tests passed`);
} finally { rmSync(root, { recursive: true, force: true }); }
