import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { promisify } from 'node:util';
import { devNull, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';
import { testEnvironment, repositoryEnvironment } from '../scripts/environment.ts';
import * as inventory from '../scripts/inventory.ts';
import { isMainInvocation } from '../scripts/main-invocation.ts';
import { testTime } from './support/depth.ts';
import { commandShell, locateTool } from '../scripts/consumer-tools.ts';
import { fixture } from './helpers.ts';

const packageRoot = resolve(import.meta.dirname, '..');
const publicIdentity = 'contributor@example.invalid';

/** Make a disposable package fixture. */
function scratch(t: TestContext): string {
  const root = mkdtempSync(join(tmpdir(), 'release-script-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  return root;
}

/** Write a fixture input, creating any parent directories. */
function put(root: string, file: string, content: string): void {
  const path = join(root, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

/** Keep host configuration out of the scratch commands and retain coverage. */
function isolated(root: string): NodeJS.ProcessEnv {
  return {
    ...testEnvironment(repositoryEnvironment(process.env)),
    HOME: root, XDG_CONFIG_HOME: join(root, 'config'), GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1',
    npm_command: undefined, PM_PATH: undefined, PM_GLOBAL_PATH: join(root, 'global-pm'),
    PM_TELEMETRY_DISABLED: '1', PM_SENTRY_DISABLED: '1',
  };
}

/** Run a Node entry point from a disposable repository. */
function node(root: string, argv: string[], extra: NodeJS.ProcessEnv = {}) {
  const result = spawnSync(process.execPath, argv, {
    cwd: root, encoding: 'utf8', env: { ...isolated(root), ...extra }, timeout: testTime(30000),
  });
  assert.ifError(result.error);
  return result;
}

/** Resolve a launcher that the coverage gate is required to measure. */
function scriptPath(name: string): string {
  assert.equal(typeof inventory.releaseScripts, 'function', 'The gate must inventory release scripts');
  const launcher = join(packageRoot, 'scripts', name);
  assert.ok(inventory.releaseScripts(packageRoot).includes(launcher), `${name} must be measured`);
  return launcher;
}

/** Execute the real package launcher with fixture inputs. */
function script(root: string, name: string, args: string[] = [], extra: NodeJS.ProcessEnv = {}, flags: string[] = []) {
  return node(root, [...flags, scriptPath(name), ...args], extra);
}

/** Run fixture Git commands with a local synthetic identity. */
function git(root: string, args: string[], extra: NodeJS.ProcessEnv = {}): string {
  const result = spawnSync('git', ['-c', 'user.name=Contributor', '-c', `user.email=${publicIdentity}`, ...args], {
    cwd: root, encoding: 'utf8', env: { ...isolated(root), ...extra }, timeout: testTime(10000),
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

/** Initialize the fixture with the installed pm CLI. */
function initializeTracker(root: string): void {
  const pmRoot = join(root, '.agents', 'pm');
  const initialized = spawnSync(join(packageRoot, 'node_modules', '.bin', 'pm'),
    ['--pm-path', pmRoot, 'init', '--defaults', '--agent-guidance', 'skip'], {
      cwd: root, env: isolated(root), encoding: 'utf8', timeout: testTime(15000),
    });
  assert.ifError(initialized.error);
  assert.equal(initialized.status, 0, initialized.stderr);
}

/** Check the exit code and its public diagnostic. */
function verdict(result: ReturnType<typeof script>, status: number, message: RegExp): void {
  assert.equal(result.status, status, result.stdout + result.stderr);
  assert.match(result.stdout + result.stderr, message);
}

test('coverage measures nested release scripts and combines branches from separate child processes', t => {
  const root = scratch(t);
  const gate = { sources: ['index.ts', 'src', 'scripts'], tests: ['test/*.test.ts'],
    thresholds: { statements: 100, branches: 100, functions: 100, lines: 100 }, ignore: [] };
  put(root, 'package.json', JSON.stringify({ type: 'module', coverageGate: gate }));
  mkdirSync(join(root, 'src'));
  put(root, 'index.ts', 'export function entry(value: boolean): number { return value ? 1 : 0; }\n');
  put(root, 'dist/index.js', 'export function entry(value) { return value ? 1 : 0; }\n');
  put(root, 'scripts/coverage-gate.ts', 'throw new Error("runner is outside the measured suite");\n');
  put(root, 'scripts/nested/child.ts', `const value: string = process.argv[2];
if (value === 'left') console.log('left');
else console.log('right');
`);
  put(root, 'test/fixture.test.ts', `import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import test from 'node:test';
import { entry } from '../dist/index.js';
test('entry and child branches', () => {
  assert.equal(entry(true), 1);
  assert.equal(entry(false), 0);
  for (const value of ['left', 'right']) {
    const child = spawnSync(process.execPath, ['scripts/nested/child.ts', value], { encoding: 'utf8', timeout: 5000 });
    assert.equal(child.status, 0, child.stderr);
    assert.equal(child.stdout.trim(), value);
  }
});
`);
  const gatePath = join(packageRoot, 'scripts/coverage-gate.ts');
  verdict(node(root, [gatePath]), 0, /1 emitted files and 1 script/);
  const report = JSON.parse(readFileSync(join(root, 'coverage', 'coverage-final.json'), 'utf8')) as Record<string, unknown>;
  assert.deepEqual(Object.keys(report).sort(), ['dist/index.js', 'scripts/nested/child.ts'].map(file => join(root, file)));
  put(root, 'scripts/nested/child.ts', 'if (process.argv[2] === "left") console.log("left"); else if (process.argv[2] === "right") console.log("right"); else throw new Error("uncovered");\n');
  verdict(node(root, [gatePath]), 1, /Exactly 100 percent in every dimension is required/);
  put(root, 'scripts/nested/child.ts', 'console.log(process.argv[2]);\n');
  put(root, 'scripts/nested/forgotten.ts', 'throw new Error("never reached");\n');
  verdict(node(root, [gatePath]), 1, /Required sources are absent[^\n]+forgotten\.ts/);
  assert.equal(existsSync(join(root, 'coverage', 'summary.json')), false);
  const scriptsRoot = join(packageRoot, 'scripts');
  const expected = readdirSync(scriptsRoot, { recursive: true, withFileTypes: true })
    .filter(entry => !entry.isDirectory())
    .map(entry => join(entry.parentPath, entry.name))
    .filter(file => file !== join(scriptsRoot, 'coverage-gate.ts'));
  assert.deepEqual(inventory.releaseScripts().sort(), expected.sort());
  assert.deepEqual(inventory.releaseScripts(root).sort(), ['child.ts', 'forgotten.ts']
    .map(file => join(root, 'scripts', 'nested', file)));
});

test('documentation launcher resolves an explicit root and refuses blank or undocumented roots', t => {
  const root = scratch(t);
  put(root, 'package.json', '{"name":"documented-fixture"}');
  put(root, 'src/root.ts', '/** Return the documented test fixture answer. */\nexport const answer = 42;\n');
  const launcher = join(root, 'docs.ts');
  symlinkSync(join(packageRoot, 'scripts/docstring-gate.ts'), launcher);
  mkdirSync(join(root, 'elsewhere'));
  verdict(node(join(root, 'elsewhere'), [launcher, root]), 0, /documented/);
  verdict(script(root, 'docstring-gate.ts'), 0, /documented/);
  verdict(script(root, 'docstring-gate.ts', [' ']), 1, /nonblank repository root/);
  put(root, 'src/root.ts', 'export function missing() { return 42; }\n');
  verdict(script(root, 'docstring-gate.ts'), 1, /missing .*docstring/i);
  assert.equal(isMainInvocation(['node'], import.meta.url), false);
  assert.throws(() => isMainInvocation(['node', join(root, 'missing')], import.meta.url), { code: 'ENOENT' });
  const importer = `import ${JSON.stringify(pathToFileURL(join(packageRoot, 'scripts/docstring-gate.ts')).href)};\nconsole.log('import completed');\n`;
  put(root, 'check.mjs', importer);
  const result = node(root, ['check.mjs']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'import completed');
});

test('lint and duplication launchers propagate real diagnostics', t => {
  const root = scratch(t);
  put(root, 'package.json', '{"name":"quality-fixture","type":"module","duplicationGate":{"threshold":0}}');
  put(root, 'src/quality.ts', '/** A small documented fixture. */\nexport const quality = 1;\n');
  symlinkSync(join(packageRoot, 'node_modules'), join(root, 'node_modules'), 'junction');
  const lint = script(root, 'lint.ts');
  assert.equal(lint.status, 0, lint.stderr);
  verdict(script(root, 'duplication-gate.ts'), 0, /0% duplicated/);
  put(root, 'src/quality.ts', 'export const quality: any = 1;\n');
  verdict(script(root, 'lint.ts'), 1, /Use a precise type/);
  put(root, 'package.json', '{"name":"quality-fixture","type":"module"}');
  verdict(script(root, 'duplication-gate.ts'), 1, /has no `duplicationGate` block/);
});

test('identity launcher audits real Git history, release events and tracked paths', t => {
  const root = scratch(t);
  git(root, ['init', '-q']);
  put(root, '.github/approved-git-identities.txt', `# Allowed\n\n${publicIdentity}\nnoreply@github.com\n`);
  put(root, 'public.txt', 'public content\n');
  git(root, ['add', '.github', 'public.txt']);
  git(root, ['commit', '-qm', 'Initial fixture']);
  const base = git(root, ['rev-parse', 'HEAD']);
  verdict(script(root, 'identity-gate.ts'), 0, /1 commits, 2 tracked files, zero violations/);

  const event = join(root, 'event.json');
  /** Audit an event loaded from the fixture payload. */
  const audit = (name: string, payload: unknown) => {
    put(root, 'event.json', JSON.stringify(payload));
    return script(root, 'identity-gate.ts', [], { GITHUB_EVENT_NAME: name, GITHUB_EVENT_PATH: event });
  };
  git(root, ['commit', '--allow-empty', '-qm', 'Web commit'], { GIT_COMMITTER_NAME: 'GitHub', GIT_COMMITTER_EMAIL: 'noreply@github.com' });
  const head = git(root, ['rev-parse', 'HEAD']);
  verdict(audit('pull_request', { pull_request: { base: { sha: base }, head: { sha: head } } }), 0, /1 commits/);
  verdict(audit('pull_request', { pull_request: { base: { sha: 'invalid' }, head: { sha: head } } }), 1, /Invalid PR commit range/);
  verdict(audit('push', { before: base, after: head }), 0, /1 commits/);
  verdict(audit('push', { before: '0'.repeat(40), after: head }), 0, /2 commits/);
  verdict(audit('push', { before: 'invalid', after: head }), 1, /Invalid push commit range/);
  put(root, 'public.txt', ['','home','synthetic','private'].join('/'));
  const privatePath = script(root, 'identity-gate.ts');
  verdict(privatePath, 1, /Private path policy failed in public\.txt/);
  assert.doesNotMatch(privatePath.stderr, /synthetic/);
  put(root, 'public.txt', 'public content\n');

  for (const extra of [
    { GIT_AUTHOR_EMAIL: 'unknown@example.invalid' },
    { GIT_AUTHOR_EMAIL: 'noreply@github.com' },
    { GIT_COMMITTER_EMAIL: 'unknown@example.invalid' },
    { GIT_COMMITTER_NAME: 'Contributor', GIT_COMMITTER_EMAIL: 'noreply@github.com' },
  ]) {
    git(root, ['commit', '--allow-empty', '-qm', 'Rejected identity'], extra);
    verdict(audit('push', { before: head, after: git(root, ['rev-parse', 'HEAD']) }), 1, /Unapproved commit identity/);
  }
  git(root, ['clone', '-q', '--depth=1', pathToFileURL(root).href, 'shallow']);
  verdict(script(join(root, 'shallow'), 'identity-gate.ts'), 1, /Shallow clone/);
});

test('publish attestation launcher accepts provenance and refuses an unattested tracked workflow', t => {
  const root = scratch(t);
  git(root, ['init', '-q']);
  const workflow = '.github/workflows/release.yml';
  put(root, workflow, 'jobs:\n  release:\n    steps:\n      - run: npm publish --provenance\n');
  git(root, ['add', workflow]);
  verdict(script(root, 'verify-release-publish-attestation.ts', [root]), 0, /every publish invocation is attested/);
  verdict(script(root, 'verify-release-publish-attestation.ts'), 0, /verify-release-publish-attestation:/);
  put(root, workflow, 'jobs:\n  release:\n    steps:\n      - run: npm publish\n');
  verdict(script(root, 'verify-release-publish-attestation.ts', [root]), 1, /FAIL.*release\.yml/);
  verdict(script(root, 'verify-release-publish-attestation.ts', [' ']), 1, /nonblank repository root/);
  const moduleUrl = pathToFileURL(join(packageRoot, 'scripts/verify-release-publish-attestation.ts')).href;
  put(root, 'consumer.mjs', `import ${JSON.stringify(moduleUrl)};\nconsole.log('audit remains opt-in');\n`);
  const result = node(root, ['consumer.mjs']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), 'audit remains opt-in');
});

test('merge-driver launcher skips artifact and omit-dev installs and rejects broken installations', t => {
  const root = scratch(t);
  put(root, 'package.json', '{"name":"merge-fixture","type":"module"}');
  for (const command of ['pack', 'publish']) {
    verdict(script(root, 'prepare-merge-driver.ts', [], { npm_command: command }), 0, /skipping merge-driver install during artifact creation/);
  }
  verdict(script(root, 'prepare-merge-driver.ts'), 0, /omit-dev install/);

  put(root, 'node_modules', 'blocked lookup directory');
  verdict(script(root, 'prepare-merge-driver.ts'), 1, /MODULE_NOT_FOUND/);
  rmSync(join(root, 'node_modules'));
  mkdirSync(join(root, 'node_modules', 'pm-ops'), { recursive: true });
  verdict(script(root, 'prepare-merge-driver.ts'), 1, /MODULE_NOT_FOUND/);
  put(root, 'node_modules/pm-ops/package.json', '{"name":"pm-ops","exports":{"./package.json":"./package.json","./merge-driver/prepare":"../invalid.mjs"}}');
  verdict(script(root, 'prepare-merge-driver.ts'), 1, /ERR_INVALID_PACKAGE_TARGET/);
  put(root, 'node_modules/pm-ops/package.json', '{"name":"pm-ops","exports":{"./package.json":"./package.json","./merge-driver/prepare":"./missing.mjs"}}');
  verdict(script(root, 'prepare-merge-driver.ts'), 1, /MODULE_NOT_FOUND/);
  put(root, 'node_modules/pm-ops/package.json', '{"name":"pm-ops","exports":{}}');
  verdict(script(root, 'prepare-merge-driver.ts'), 1, /ERR_PACKAGE_PATH_NOT_EXPORTED/);

  rmSync(join(root, 'node_modules', 'pm-ops'), { recursive: true });
  symlinkSync(join(packageRoot, 'node_modules', 'pm-ops'), join(root, 'node_modules', 'pm-ops'), 'junction');
  const path = `--import=${pathToFileURL(join(root, 'missing-runtime.mjs')).href}`;
  put(root, 'missing-runtime.mjs', `process.execPath = ${JSON.stringify(join(root, 'missing-node'))};\n`);
  const unstartable = script(root, 'prepare-merge-driver.ts', [], {}, [path]);
  assert.equal(unstartable.status, 1, unstartable.stderr);
  verdict(script(root, 'prepare-merge-driver.ts'), 0, /this is not a Git checkout/);
  git(root, ['init', '-q']);
  verdict(script(root, 'prepare-merge-driver.ts'), 3, /Tracker is not initialized/);
  initializeTracker(root);
  const result = script(root, 'prepare-merge-driver.ts');
  assert.equal(result.status, 0, result.stderr);
  assert.match(git(root, ['config', '--local', '--get-regexp', '^merge\\..*\\.driver$']), /pm/);
});

test('package enumeration checks the real npm tarball inventory', t => {
  const root = scratch(t);
  put(root, 'package.json', JSON.stringify({ name: 'pack-fixture', version: '1.0.0', files: ['dist', 'manifest.json'] }));
  verdict(script(root, 'pack-gate.ts', [], { PATH: root }), 1, /Package enumeration failed/);
  put(root, 'index.ts', 'export const entry = 1;\n');
  put(root, 'src/nested/runtime.ts', 'export const runtime = 1;\n');
  put(root, 'src/types.d.ts', 'declare const placeholder: string;\n');
  put(root, 'src/readme.md', '# Source notes\n');
  put(root, 'dist/index.js', 'export const entry = 1;\n');
  put(root, 'dist/src/nested/runtime.js', 'export const runtime = 1;\n');
  put(root, 'manifest.json', '{}\n');
  verdict(script(root, 'pack-gate.ts'), 0, /allowlisted files/);
  put(root, 'dist/stale.js', '// Stale output\n');
  verdict(script(root, 'pack-gate.ts'), 1, /stale or undeclared emitted source/);
  rmSync(join(root, 'dist/stale.js'));
  rmSync(join(root, 'dist/index.js'));
  verdict(script(root, 'pack-gate.ts'), 1, /entrypoint is missing/);
  put(root, 'package.json', JSON.stringify({ name: 'pack-fixture', version: '1.0.0', files: ['dist', 'private.txt'] }));
  put(root, 'private.txt', 'synthetic data\n');
  verdict(script(root, 'pack-gate.ts'), 1, /Package allowlist failed: private\.txt/);
});


test('consumer tool discovery uses native defaults to execute the real runtime', t => {
  scriptPath('consumer-tools.ts');
  const root = scratch(t);
  const runtime = realpathSync(process.execPath);
  const executable = locateTool('node', dirname(runtime));
  assert.equal(realpathSync(executable), runtime);
  const result = spawnSync(executable, ['--version'], {
    cwd: root, env: isolated(root), shell: commandShell(executable), encoding: 'utf8', timeout: testTime(10000),
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), process.version);
});

test('public corpus acquisition reads native tracker archives and refuses unavailable or private inputs', async t => {
  const launcher = scriptPath('acquire-corpus.ts');
  const root = scratch(t);
  const { root: tracker, native } = await fixture(t, false);
  put(root, 'docs/policy-examples.md', 'Synthetic acquisition policy');

  /** Archive the native tracker underneath a top-level snapshot directory. */
  const archive = () => {
    const result = spawnSync('tar', ['-czf', '-', '-C', dirname(tracker), join(basename(tracker), '.agents/pm')], {
      env: isolated(root), timeout: testTime(10000),
    });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr.toString());
    return result.stdout;
  };
  const empty = archive();
  for (let index = 0; index < 20; index++) {
    await native.create({ id: `source-${index}`, title: `Public source ${index}`, type: 'Task' });
  }
  await native.comments('source-0', { add: 'Public source comment' });
  const populated = archive();
  const issue = { number: 1, title: 'Topic', body: null, html_url: 'https://example.org/issues/1' };
  let scenario = '';
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://localhost');
    if (path.pathname.endsWith('/issues')) {
      if (scenario === 'issues') {
        response.writeHead(503).end();
      } else if (path.searchParams.get('page') === '1') {
        response.setHeader('link', '<https://example.org/issues?page=2>; rel="next"');
        response.end(JSON.stringify([issue, { ...issue, number: 2, pull_request: {} }]));
      } else {
        response.end(JSON.stringify([{ ...issue, number: 3, body: 'null' }]));
      }
    } else if (path.pathname.includes('/tar.gz/')) {
      if (scenario === 'archive') response.writeHead(503).end();
      else if (scenario === 'invalid') response.end('Invalid tar archive');
      else response.end(scenario === 'short' ? empty : populated);
    } else {
      response.writeHead(scenario === 'metadata' ? 503 : 200).end(JSON.stringify({ private: scenario === 'private' }));
    }
  });
  server.listen(0, '127.0.0.1');
  t.after(() => { server.close(); });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');

  // Keep the production endpoint policy intact and route this process only to loopback.
  put(root, 'replay.mjs', `const request = globalThis.fetch;
globalThis.fetch = (input, options) => {
  const target = new URL(input);
  if (!['api.github.com', 'codeload.github.com'].includes(target.hostname)) throw new Error('Unexpected public endpoint');
  return request('http://127.0.0.1:${address.port}' + target.pathname + target.search, { ...options, redirect: 'error' });
};
`);
  const exec = promisify(execFile);
  /** Run the real acquisition entry point against the fixture responses. */
  const acquire = () => exec(process.execPath, ['--import', join(root, 'replay.mjs'), launcher], {
    cwd: root, env: { ...isolated(root), TMPDIR: root }, encoding: 'utf8', timeout: testTime(30000),
  });
  const receipt = join(root, 'corpus-review.local.json');
  for (const [failure, diagnostic] of [
    ['metadata', /Could not verify public repository metadata/], ['private', /true !== false/],
    ['archive', /Could not download the public tracker snapshot/], ['invalid', /tar:/],
    ['short', /0 !== 20/], ['issues', /Could not enumerate public issues/],
  ] as const) {
    scenario = failure;
    await assert.rejects(acquire, diagnostic);
    assert.equal(existsSync(receipt), false, failure);
    assert.ok(readdirSync(root).every(file => !file.startsWith('screen-public-')), failure);
  }
  scenario = 'public';
  assert.match((await acquire()).stdout, /"selected":20/);
  const receiptData = JSON.parse(readFileSync(receipt, 'utf8')) as {
    items: { title: string; item_hash: string; text: string }[];
    issues: { body_state: string }[];
    issue_receipts: { pages: number; count: number; pagination_exhausted: boolean }[];
  };
  assert.equal(receiptData.items.length, 80);
  assert.ok(receiptData.items.every(item => item.title.startsWith('Public source ') && item.item_hash.length > 0));
  assert.equal(receiptData.items.filter(item => item.text.includes('Public source comment')).length, 4);
  assert.deepEqual(receiptData.issues.map(row => row.body_state), ['missing', 'present', 'missing', 'present', 'missing', 'present']);
  assert.ok(receiptData.issue_receipts.every(row => row.pages === 2 && row.count === 2 && row.pagination_exhausted));
});
