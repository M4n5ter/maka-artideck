import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AGENT_BRIDGE_METHODS,
  SERVER_BRIDGE_CONTRACT,
  SERVER_BRIDGE_METHODS,
  SERVER_CONTRACT,
  SERVER_UI_CONTRACT,
  SERVER_UI_METHODS,
  pickServiceContract,
} from '../src/contracts.mjs';
import {
  TOOL_DEFINITIONS,
  TOOL_PRESENTATIONS,
  buildArtideckCommand,
  buildFeedbackCommand,
  buildFeedbackWakeMessage,
  canonicalArtideckUri,
  deriveEmbedUrl,
  extractArtifactUrl,
  extractFeedbackSnapshot,
  extractRenderImages,
  extractServerInfo,
  mapSendResultToWakeStatus,
  mimeForImagePath,
  normalizeArtifactList,
  normalizeArtifactLocator,
  parseCliEnvelope,
  resolveCliCandidates,
  unwrapOperationReply,
} from '../src/protocol.mjs';

test('least-privilege contract subsets are disjoint and exact', () => {
  assert.deepEqual(AGENT_BRIDGE_METHODS, ['sessionSend']);
  assert.deepEqual(Object.keys(SERVER_BRIDGE_CONTRACT.interface.methods), SERVER_BRIDGE_METHODS);
  assert.deepEqual(Object.keys(SERVER_UI_CONTRACT.interface.methods), SERVER_UI_METHODS);

  const bridgeSet = new Set(SERVER_BRIDGE_METHODS);
  for (const m of SERVER_UI_METHODS) {
    assert.equal(bridgeSet.has(m), false, 'bridge and ui subsets must be disjoint: ' + m);
  }
  assert.throws(() => pickServiceContract(SERVER_CONTRACT, []), /at least one method/);
  assert.throws(() => pickServiceContract(SERVER_CONTRACT, ['status', 'status']), /duplicate/);
  assert.throws(() => pickServiceContract(SERVER_CONTRACT, ['nonexistent']), /does not declare/);
});

test('TOOL_DEFINITIONS declare ToolProvider@1 parallel=false and exact presentations', () => {
  assert.equal(TOOL_DEFINITIONS.length, 2);
  for (const def of TOOL_DEFINITIONS) {
    assert.equal(def.parallel, false);
    assert.equal(def.nestable, true);
    assert.equal(def.presentation, TOOL_PRESENTATIONS[def.name]);
  }
});

test('normalizeArtifactLocator and canonicalArtideckUri handle all 8 types and URLs', () => {
  assert.equal(normalizeArtifactLocator('artboard/pricing-hero'), 'artboard/pricing-hero');
  assert.equal(normalizeArtifactLocator('artideck://artifact/document/auth-spec'), 'document/auth-spec');
  assert.equal(
    normalizeArtifactLocator('http://localhost:27319/my-repo/whiteboard/sys-flow?page=p1'),
    'whiteboard/sys-flow',
  );
  assert.equal(normalizeArtifactLocator('VERIFY/release-1'), 'verify/release-1');
  assert.equal(normalizeArtifactLocator('unknown/foo'), '');
  assert.equal(canonicalArtideckUri('slides/q4 deck'), 'artideck://artifact/slides/q4%20deck');
});

test('resolveCliCandidates supports override scripts, binaries, and npx fallback', () => {
  assert.deepEqual(resolveCliCandidates({ cliPath: '/opt/mock.mjs' }), [
    { command: 'node', args: ['/opt/mock.mjs'], label: 'node /opt/mock.mjs' },
  ]);
  assert.deepEqual(resolveCliCandidates({ cliPath: '/usr/local/bin/adeck' }), [
    { command: '/usr/local/bin/adeck', args: [], label: '/usr/local/bin/adeck' },
  ]);
  const defaults = resolveCliCandidates({});
  assert.deepEqual(
    defaults.map((c) => c.command),
    ['adeck', 'artideck', 'npx'],
  );
  const noNpx = resolveCliCandidates({ useNpxFallback: false });
  assert.deepEqual(
    noNpx.map((c) => c.command),
    ['adeck', 'artideck'],
  );
});

test('buildArtideckCommand builds verified CLI flags and validates boundaries', () => {
  const start = buildArtideckCommand(
    {
      action: 'start',
      artifact: 'artboard/hero',
      purpose: 'design',
      discipline: ['ui', 'growth'],
    },
    { projectDir: '/repo', port: 27325 },
  );
  assert.deepEqual(start.argv, [
    'start',
    '--background',
    '--no-open',
    '--artifact',
    'artboard/hero',
    '--purpose',
    'design',
    '--discipline',
    'ui,growth',
    '--port',
    '27325',
    '--project-dir',
    '/repo',
    '--format',
    'json',
  ]);
  assert.equal(start.expectsOpen, true);

  const patch = buildArtideckCommand(
    { action: 'canvas_patch', artifact: 'artboard/hero', patch: { title: 'V2' } },
    { projectDir: '/repo' },
  );
  assert.deepEqual(patch.argv, ['canvas', 'patch', '--artifact', 'artboard/hero', '--project-dir', '/repo', '--format', 'json']);
  assert.equal(patch.stdin, '{"title":"V2"}');

  const changesAck = buildArtideckCommand(
    { action: 'changes', artifact: 'document/spec', receipt: 'rcpt-1' },
    { projectDir: '/repo' },
  );
  assert.deepEqual(changesAck.argv, [
    'changes',
    'ack',
    '--artifact',
    'document/spec',
    '--receipt',
    'rcpt-1',
    '--project-dir',
    '/repo',
    '--format',
    'json',
  ]);

  const tagsUntagged = buildArtideckCommand({ action: 'tags', untagged: true }, { projectDir: '/repo' });
  assert.deepEqual(tagsUntagged.argv, ['tags', '--untagged', '--project-dir', '/repo', '--format', 'json']);

  assert.throws(() => buildArtideckCommand({ action: 'canvas_patch', artifact: 'document/spec', patch: {} }));
  assert.throws(() => buildArtideckCommand({ action: 'scene', artifact: 'artboard/hero' }));
  assert.throws(() => buildArtideckCommand({ action: 'open' }));
});

test('buildFeedbackCommand preserves preview vs detail semantics and all subcommands', () => {
  const preview = buildFeedbackCommand({ action: 'list', artifact: 'document/spec' }, { projectDir: '/repo' });
  assert.deepEqual(preview.argv, [
    'comment',
    'list',
    '--artifact',
    'document/spec',
    '--sections',
    'all',
    '--project-dir',
    '/repo',
    '--format',
    'json',
  ]);
  assert.equal(preview.argv.includes('--detail'), false);

  const verifyList = buildFeedbackCommand({ action: 'list', artifact: 'verify/pr-42' }, { projectDir: '/repo' });
  assert.equal(verifyList.argv.includes('--sections'), false);

  const reply = buildFeedbackCommand(
    { action: 'reply', artifact: 'document/spec', thread_id: 'th-1', text: 'Updated!' },
    { projectDir: '/repo' },
  );
  assert.deepEqual(reply.argv, [
    'comment',
    'reply',
    '--artifact',
    'document/spec',
    '--thread',
    'th-1',
    '--text',
    'Updated!',
    '--project-dir',
    '/repo',
    '--format',
    'json',
  ]);

  const passAll = buildFeedbackCommand(
    { action: 'pass', artifact: 'verify/pr-42', all: true, text: 'Looks good' },
    { projectDir: '/repo' },
  );
  assert.deepEqual(passAll.argv, [
    'comment',
    'pass',
    '--artifact',
    'verify/pr-42',
    '--all',
    '--text',
    'Looks good',
    '--project-dir',
    '/repo',
    '--format',
    'json',
  ]);
});

test('parseCliEnvelope handles clean JSON, noisy stdout, attention outcome, and errors', () => {
  const clean = parseCliEnvelope(
    JSON.stringify({ schema: 'ryugi.cli/v1', outcome: 'success', data: { url: 'http://localhost:27319/p/artboard/a' } }),
    '',
    0,
  );
  assert.equal(clean.ok, true);
  assert.equal(extractArtifactUrl(clean.envelope), 'http://localhost:27319/p/artboard/a');

  const noisy = parseCliEnvelope(
    'Starting server...\n{"schema":"ryugi.cli/v1","outcome":"attention","data":{"errors":["missing board"]}}\n',
    '',
    2,
  );
  assert.equal(noisy.ok, true);
  assert.equal(noisy.outcome, 'attention');

  const err = parseCliEnvelope(
    JSON.stringify({ schema: 'ryugi.cli/v1', outcome: 'error', error: { code: 'E_NOT_FOUND', message: 'No artifact' } }),
    '',
    1,
  );
  assert.equal(err.ok, false);
  assert.match(err.errorMessage, /E_NOT_FOUND: No artifact/);
});

test('normalizeArtifactList, extractServerInfo, and extractRenderImages decode Artideck shapes', () => {
  const listEnv = {
    data: {
      server: { status: 'running', version: '1.135.0' },
      project: 'maka',
      items: [
        { type: 'artboard', id: 'hero', title: 'Pricing Hero', path: '/maka/artboard/hero', unreadCount: 2, purpose: 'design' },
        { type: 'document', id: 'spec', title: 'Auth Spec', url: 'http://localhost:27319/maka/document/spec' },
      ],
    },
  };
  const info = extractServerInfo(listEnv);
  assert.equal(info.running, true);
  assert.equal(info.version, '1.135.0');

  const items = normalizeArtifactList(listEnv, 'http://localhost:27319');
  assert.equal(items.length, 2);
  assert.equal(items[0].url, 'http://localhost:27319/maka/artboard/hero');
  assert.equal(items[0].unreadCount, 2);
  assert.equal(items[1].locator, 'document/spec');

  assert.equal(mimeForImagePath('/tmp/scene.PNG'), 'image/png');
  assert.equal(mimeForImagePath('/tmp/scene.svg'), null);

  const imgs = extractRenderImages({
    data: {
      renderPath: '/tmp/render.png',
      imageDataUrl: 'data:image/webp;base64,UklGRg==',
      render: { path: '/tmp/ignored.svg' },
    },
  });
  assert.equal(imgs.length, 2);
  assert.equal(imgs[0].kind, 'file');
  assert.equal(imgs[0].mimeType, 'image/png');
  assert.equal(imgs[1].kind, 'inline');
  assert.equal(imgs[1].mimeType, 'image/webp');
});

test('extractFeedbackSnapshot extracts unread threads, asks, groups, claims and skips resolved/read items', () => {
  const env = {
    data: {
      sections: {
        threads: {
          receipt: 'rcpt-99',
          items: [
            { id: 't1', status: 'open', unreadCount: 1, preview: 'Make button larger', updatedAt: '2026-01-01T00:00:00Z' },
            { id: 't2', status: 'open', unreadCount: 0, preview: 'Already read' },
            { id: 't3', status: 'resolved', unreadCount: 1, preview: 'Resolved thread' },
          ],
        },
        asks: {
          items: [
            { id: 'q1', status: 'answered', choices: ['Option B'], updatedAt: '2026-01-01T00:01:00Z' },
            { id: 'q2', status: 'settled', choices: ['Option A'] },
          ],
        },
        groups: {
          items: [
            { id: 'g1', title: 'Hero Layout', chosen: ['board-2'], status: 'submitted' },
          ],
        },
      },
      claims: [
        { id: 'c1', verdict: 'reject', note: 'Header overlaps on mobile' },
      ],
    },
  };
  const snap = extractFeedbackSnapshot('artboard/hero', env);
  assert.equal(snap.receipt, 'rcpt-99');
  assert.equal(snap.items.length, 4);
  assert.deepEqual(
    snap.items.map((i) => i.kind),
    ['thread', 'ask', 'group', 'claim'],
  );

  const msg = buildFeedbackWakeMessage({
    artifact: 'artboard/hero',
    url: 'http://localhost:27319/p/artboard/hero',
    items: snap.items,
    manual: false,
  });
  assert.match(msg, /Make button larger/);
  assert.ok(msg.includes('ArtideckFeedback { action: "list", artifact: "artboard/hero"'));
});

test('unwrapOperationReply and mapSendResultToWakeStatus map real Maka Host receipts', () => {
  const ok = unwrapOperationReply({
    receipt: {
      kind: 'recorded',
      outcome: { kind: 'returned', result: { kind: 'success', value: { kind: 'started' } } },
    },
  });
  assert.equal(ok.ok, true);
  assert.deepEqual(mapSendResultToWakeStatus(ok), { status: 'delivered' });

  const rejected = unwrapOperationReply({
    receipt: {
      kind: 'recorded',
      outcome: { kind: 'returned', result: { kind: 'success', value: { kind: 'rejected', reason: 'busy' } } },
    },
  });
  assert.deepEqual(mapSendResultToWakeStatus(rejected), { status: 'failed', error: 'busy' });

  const fail = unwrapOperationReply({
    receipt: {
      kind: 'recorded',
      outcome: { kind: 'returned', result: { kind: 'failure', diagnostic: 'session missing' } },
    },
  });
  assert.equal(fail.ok, false);
  assert.deepEqual(mapSendResultToWakeStatus(fail), { status: 'failed', error: 'session missing' });
});

test('deriveEmbedUrl converts localhost Artideck URLs to direct /embed/<type>/<slug> route', () => {
  assert.equal(
    deriveEmbedUrl('http://localhost:27319/artboard/joh6NfZGW5hUpD4Gkiknj', 'artboard/maka-stage-toolbar-options'),
    'http://localhost:27319/embed/artboard/maka-stage-toolbar-options',
  );
  assert.equal(
    deriveEmbedUrl('http://127.0.0.1:27320/document/abc', 'document/my spec'),
    'http://127.0.0.1:27320/embed/document/my%20spec',
  );
  assert.equal(
    deriveEmbedUrl('https://artideck.dev/p/abc', 'artboard/hero'),
    'https://artideck.dev/p/abc',
  );
  assert.equal(
    deriveEmbedUrl('http://localhost:27319/embed/artboard/hero', 'artboard/hero'),
    'http://localhost:27319/embed/artboard/hero',
  );
});

test('extractFeedbackSnapshot respects ask state=settled/noted vs state=submitted', () => {
  const snap = extractFeedbackSnapshot('document/spec', {
    ok: true,
    data: {
      asks: [
        { id: 'q-settled', state: 'settled', choices: ['ok'] },
        { id: 'q-noted', state: 'noted', answer: 'done' },
        { id: 'q-open', state: 'submitted', choices: ['yes'] },
      ],
    },
  });
  assert.deepEqual(
    snap.items.map((i) => i.id),
    ['q-open'],
  );
});
