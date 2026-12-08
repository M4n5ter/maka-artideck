import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  AGENT_BRIDGE_METHODS,
  BRIDGE_CONTRACT,
  SERVER_BRIDGE_METHODS,
  SERVER_CONTRACT,
  SERVER_UI_METHODS,
} from '../src/contracts.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const MAKA_BIN = process.env.MAKA_BIN || 'maka';
const BUNDLE_PATH = path.join(ROOT, 'dist', 'plugin.maka-plugin');
const MOCK_CLI_PATH = path.join(ROOT, 'tests', 'mock-artideck-cli.mjs');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(fn, label, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (err) {
      lastErr = err;
    }
    await sleep(60);
  }
  throw new Error('Timed out waiting for ' + label + (lastErr ? ': ' + lastErr.message : ''));
}

function buildTestHarnessPackage(dir, controlUrl, agentContract, toolProviderContract) {
  fs.mkdirSync(dir, { recursive: true });

  const mockAgentModule = `
const AGENT_CONTRACT = ${JSON.stringify(agentContract)};
const CONTROL_URL = ${JSON.stringify(controlUrl)};

let hostRef = null;

async function report(event, payload) {
  await hostRef.invoke({
    operation: 'fetch',
    url: CONTROL_URL + '/agent-event',
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ event, payload }),
  }).catch(() => {});
}

export async function activate(_config, host) {
  hostRef = host;
  return {
    agent: {
      contract: AGENT_CONTRACT,
      service: ['agentService'],
    },
  };
}

export async function close() {}

export const agentService = {
  ...Object.fromEntries(
    Object.keys(AGENT_CONTRACT.interface.methods).map((m) => [
      m,
      async () => {
        throw new Error('unexpected mock agent method: ' + m);
      },
    ]),
  ),

  async sessionSend(input) {
    await report('sessionSend', input);
    if (input && typeof input.message === 'string' && input.message.includes('FORCE_DELIVERY_FAILURE')) {
      throw new Error('simulated agent sessionSend failure');
    }
    return {
      kind: 'started',
      sessionId: input.sessionId,
      runId: 'run-mock-1',
      messageId: 'msg-mock-1',
    };
  },
};
`;

  const driverModule = `
const CONTROL_URL = ${JSON.stringify(controlUrl)};
const DRIVER_CONTRACT = {
  name: 'test.ArtideckDriver',
  version: 1,
  transport: 'remote',
  interface: {
    kind: 'service',
    methods: {
      ping: { mode: 'query', input: { type: 'object' }, output: { type: 'object' }, resources: {} },
    },
  },
};

let hostRef = null;
let closed = false;
let uiSubId = null;

async function post(pathname, payload) {
  const res = await hostRef.invoke({
    operation: 'fetch',
    url: CONTROL_URL + pathname,
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.body ? JSON.parse(res.body) : null;
}

async function pumpUiEvents() {
  try {
    const sub = await hostRef.invoke({
      operation: 'subscribe',
      import: 'server',
      method: 'uiEvents',
      input: {},
    });
    uiSubId = sub.subscriptionId;
    while (!closed) {
      const step = await hostRef.invoke({
        operation: 'subscriptionNext',
        subscriptionId: uiSubId,
      });
      if (!step || step.done) break;
      if (step.value && step.value.kind !== 'heartbeat') {
        await post('/ui-event', step.value).catch(() => {});
      }
    }
  } catch {
    // closing
  }
}

async function executeCommand(cmd) {
  if (cmd.op === 'call') {
    return await hostRef.invoke({
      operation: 'call',
      import: cmd.import,
      method: cmd.method,
      input: cmd.input,
    });
  }
  if (cmd.op === 'mutate') {
    return await hostRef.invoke({
      operation: 'mutate',
      import: cmd.import,
      method: cmd.method,
      input: cmd.input,
      operationId: crypto.randomUUID(),
    });
  }
  throw new Error('Unknown driver command: ' + cmd.op);
}

async function pollLoop() {
  while (!closed) {
    try {
      const cmd = await post('/driver-poll', {});
      if (cmd && cmd.id) {
        try {
          const value = await executeCommand(cmd);
          await post('/driver-result', { id: cmd.id, ok: true, value });
        } catch (err) {
          await post('/driver-result', {
            id: cmd.id,
            ok: false,
            error: String(err && err.message ? err.message : err),
          });
        }
      }
    } catch {
      if (!closed) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    }
  }
}

export async function activate(_config, host) {
  hostRef = host;
  closed = false;
  pumpUiEvents();
  pollLoop();
  return {
    driver: {
      contract: DRIVER_CONTRACT,
      service: ['driverService'],
    },
  };
}

export async function close() {
  closed = true;
  if (uiSubId !== null && hostRef !== null) {
    const id = uiSubId;
    uiSubId = null;
    await hostRef.invoke({ operation: 'subscriptionClose', subscriptionId: id }).catch(() => {});
  }
}

export const driverService = {
  async ping() {
    return { ok: true };
  },
};
`;

  fs.writeFileSync(path.join(dir, 'mock-agent.mjs'), mockAgentModule, 'utf8');
  fs.writeFileSync(path.join(dir, 'driver.mjs'), driverModule, 'utf8');

  const manifest = {
    schemaVersion: 1,
    id: 'test.artideck-harness',
    displayName: 'Artideck E2E Harness',
    description: 'Ephemeral test-only mock agent and driver',
    application: {
      hosts: {
        agent: {
          implementation: { kind: 'javascript', module: 'mock-agent.mjs', realm: 'dedicated' },
          configuration: { type: 'object', additionalProperties: false },
          imports: {},
          exports: {
            agent: { contract: agentContract, availability: 'required' },
          },
        },
        driver: {
          implementation: { kind: 'javascript', module: 'driver.mjs', realm: 'dedicated' },
          configuration: { type: 'object', additionalProperties: false },
          imports: {
            tools: { contract: toolProviderContract, cardinality: { kind: 'one' } },
            server: { contract: SERVER_CONTRACT, cardinality: { kind: 'one' } },
            bridge: { contract: BRIDGE_CONTRACT, cardinality: { kind: 'one' } },
          },
          exports: {
            driver: {
              contract: {
                name: 'test.ArtideckDriver',
                version: 1,
                transport: 'remote',
                interface: {
                  kind: 'service',
                  methods: {
                    ping: { mode: 'query', input: { type: 'object' }, output: { type: 'object' }, resources: {} },
                  },
                },
              },
              availability: 'required',
            },
          },
        },
      },
    },
  };
  fs.writeFileSync(path.join(dir, 'maka.extension.json'), JSON.stringify(manifest), 'utf8');
}

function unwrapReceipt(reply) {
  assert.equal(reply.receipt.kind, 'recorded');
  assert.equal(reply.receipt.outcome.kind, 'returned');
  assert.equal(reply.receipt.outcome.result.kind, 'success');
  return reply.receipt.outcome.result.value;
}

test('full Maka Host runtime e2e: manifest narrowing, tools, multimodal scene image, zero-idle live feedback wake + dedup + retry', async () => {
  assert.ok(fs.existsSync(BUNDLE_PATH), 'Run npm run build before test:e2e');

  // 1. Verify manifest narrowing, least-privilege subsets, and bundled skill packaging.
  const builtManifestRaw = fs.readFileSync(path.join(ROOT, 'maka.extension.json'), 'utf8');
  assert.ok(
    Buffer.byteLength(builtManifestRaw, 'utf8') < 32 * 1024,
    'narrowed manifest should stay well under 32 KiB',
  );
  const builtManifest = JSON.parse(builtManifestRaw);
  assert.deepEqual(builtManifest.skills, ['skills/artideck']);
  assert.ok(
    fs.existsSync(path.join(ROOT, 'dist', 'pkg', 'skills', 'artideck', 'SKILL.md')),
    'bundled SKILL.md must be packaged into dist/pkg',
  );
  assert.deepEqual(
    Object.keys(builtManifest.application.hosts.bridge.imports.agent.contract.interface.methods),
    AGENT_BRIDGE_METHODS,
  );
  assert.deepEqual(
    Object.keys(builtManifest.application.hosts.bridge.imports.server.contract.interface.methods),
    SERVER_BRIDGE_METHODS,
  );
  assert.deepEqual(
    Object.keys(builtManifest.application.ui.imports.server.contract.interface.methods),
    SERVER_UI_METHODS,
  );

  const schemaCatalog = JSON.parse(
    execFileSync(MAKA_BIN, ['application', 'schema'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }),
  );
  const agentContract = schemaCatalog.contracts.agent;
  const toolProviderContract = schemaCatalog.contracts.toolProvider;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maka-artideck-e2e-'));
  const stateRoot = path.join(tmpDir, 'root');
  const workspaceDir = path.join(tmpDir, 'workspace');
  const harnessDir = path.join(tmpDir, 'test-harness');
  const mockStateFile = path.join(tmpDir, 'mock-artideck-state.json');
  const compositionFile = path.join(tmpDir, 'composition.json');
  const endpointsFile = path.join(tmpDir, 'endpoints.json');
  fs.mkdirSync(stateRoot, { recursive: true });
  fs.mkdirSync(workspaceDir, { recursive: true });

  const driverKey = crypto.randomUUID();
  fs.writeFileSync(
    endpointsFile,
    JSON.stringify({
      bridge: {
        consumer: [driverKey],
        import: 'bridge',
        grant: { methods: ['status'], recovery: false },
      },
    }),
    'utf8',
  );

  const agentEvents = [];
  const uiEvents = [];
  const driverQueue = [];
  let driverWaiter = null;
  const driverPending = new Map();
  let nextDriverCmdId = 1;

  function sendDriverCommand(cmd) {
    const id = 'cmd-' + nextDriverCmdId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        driverPending.delete(id);
        reject(new Error('driver command timed out: ' + JSON.stringify(cmd)));
      }, 15000);
      driverPending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      const item = { id, ...cmd };
      if (driverWaiter) {
        const w = driverWaiter;
        driverWaiter = null;
        w(item);
      } else {
        driverQueue.push(item);
      }
    });
  }

  const controlServer = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
    res.setHeader('content-type', 'application/json');

    if (req.url === '/agent-event') {
      agentEvents.push(body);
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.url === '/ui-event') {
      uiEvents.push(body);
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.url === '/driver-result') {
      const entry = driverPending.get(body.id);
      if (entry) {
        driverPending.delete(body.id);
        if (body.ok) entry.resolve(body.value);
        else entry.reject(new Error(body.error));
      }
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.url === '/driver-poll') {
      if (driverQueue.length > 0) {
        res.end(JSON.stringify(driverQueue.shift()));
        return;
      }
      const cmd = await new Promise((resolve) => {
        const timer = setTimeout(() => {
          if (driverWaiter === onCmd) driverWaiter = null;
          resolve(null);
        }, 400);
        const onCmd = (c) => {
          clearTimeout(timer);
          resolve(c);
        };
        driverWaiter = onCmd;
      });
      res.end(JSON.stringify(cmd));
      return;
    }
    res.statusCode = 404;
    res.end('{}');
  });

  await new Promise((resolve) => controlServer.listen(0, '127.0.0.1', resolve));
  const controlUrl = 'http://127.0.0.1:' + controlServer.address().port;

  let serveProc = null;
  let stderrBuf = '';

  try {
    buildTestHarnessPackage(harnessDir, controlUrl, agentContract, toolProviderContract);

    const pluginRef = JSON.parse(
      execFileSync(MAKA_BIN, ['application', 'inspect-package', '--package', BUNDLE_PATH], {
        encoding: 'utf8',
      }),
    );
    const harnessRef = JSON.parse(
      execFileSync(MAKA_BIN, ['application', 'inspect-package', '--package', harnessDir], {
        encoding: 'utf8',
      }),
    );

    const deploymentId = crypto.randomUUID();
    const composition = {
      instances: {
        'mock-agent': {
          key: crypto.randomUUID(),
          package: { source: 'pinned', package: harnessRef },
          usePackage: { hostEntry: 'agent' },
        },
        'artideck-tools': {
          key: crypto.randomUUID(),
          package: { source: 'pinned', package: pluginRef },
          usePackage: { hostEntry: 'tools' },
          configuration: {
            values: {
              cliPath: MOCK_CLI_PATH,
              openPolicy: 'auto',
              enableFeedbackWatch: true,
              watchIntervalMs: 1500,
              env: {
                MOCK_ARTIDECK_STATE: mockStateFile,
              },
            },
          },
        },
        'artideck-bridge': {
          key: crypto.randomUUID(),
          package: { source: 'pinned', package: pluginRef },
          usePackage: { hostEntry: 'bridge' },
          configuration: { values: {} },
          bindings: {
            agent: [{ kind: 'instance', path: ['mock-agent'], export: 'agent' }],
            server: [{ kind: 'instance', path: ['artideck-tools'], export: 'server' }],
          },
        },
        'artideck-ui': {
          key: crypto.randomUUID(),
          package: { source: 'pinned', package: pluginRef },
          usePackage: 'ui',
          bindings: {
            server: [{ kind: 'instance', path: ['artideck-tools'], export: 'server' }],
          },
        },
        driver: {
          key: driverKey,
          package: { source: 'pinned', package: harnessRef },
          usePackage: { hostEntry: 'driver' },
          bindings: {
            tools: [{ kind: 'instance', path: ['artideck-tools'], export: 'tools' }],
            server: [{ kind: 'instance', path: ['artideck-tools'], export: 'server' }],
            bridge: [{ kind: 'instance', path: ['artideck-bridge'], export: 'bridge' }],
          },
        },
      },
    };
    fs.writeFileSync(compositionFile, JSON.stringify(composition), 'utf8');

    // Verify full acyclic DAG via maka application check (proves 1-method Agent@1 binds to full Agent@1).
    execFileSync(
      MAKA_BIN,
      ['application', 'check', '--input', compositionFile, '--package', BUNDLE_PATH, '--package', harnessDir],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
    );

    execFileSync(MAKA_BIN, ['host', 'init', '--root', stateRoot], { encoding: 'utf8' });
    execFileSync(
      MAKA_BIN,
      [
        'application',
        'commit',
        '--root',
        stateRoot,
        '--deployment',
        deploymentId,
        '--expected-revision',
        '0',
        '--input',
        compositionFile,
        '--package',
        BUNDLE_PATH,
        '--package',
        harnessDir,
      ],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
    );

    let readyLine = null;
    serveProc = spawn(
      MAKA_BIN,
      [
        'application',
        'serve',
        '--root',
        stateRoot,
        '--deployment',
        deploymentId,
        '--endpoints',
        endpointsFile,
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    serveProc.stdout.on('data', (chunk) => {
      for (const line of chunk.toString('utf8').split('\n')) {
        if (line.trim().startsWith('{')) {
          try {
            const parsed = JSON.parse(line);
            if (parsed.kind === 'ready') readyLine = parsed;
          } catch {}
        }
      }
    });
    serveProc.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8');
    });

    await waitFor(() => {
      if (serveProc.exitCode !== null) {
        throw new Error('maka serve exited ' + serveProc.exitCode + ': ' + stderrBuf);
      }
      return readyLine;
    }, 'maka serve ready');

    // Wait for bridge to subscribe to server.wakeEvents.
    const bridgeStatus = await waitFor(async () => {
      const s = await sendDriverCommand({ op: 'call', import: 'bridge', method: 'status', input: {} });
      return s && s.connected ? s : null;
    }, 'bridge connected');
    assert.equal(bridgeStatus.connected, true);

    // Zero-idle check: no CLI spawned on activate, no watch timer active.
    const initialStatus = await sendDriverCommand({ op: 'call', import: 'server', method: 'status', input: {} });
    assert.equal(initialStatus.watchActive, false);
    assert.equal(fs.existsSync(mockStateFile), false, 'zero-idle: activate must not spawn CLI');

    // 2. listTools via ToolProvider@1
    const listedTools = await sendDriverCommand({ op: 'call', import: 'tools', method: 'listTools', input: {} });
    assert.deepEqual(
      listedTools.tools.map((t) => t.name),
      ['Artideck', 'ArtideckFeedback'],
    );
    assert.equal(listedTools.tools[0].parallel, false);
    assert.equal(listedTools.tools[0].presentation, 'artideck.artideck@1/Artideck');

    // 3. Artideck start -> launches server, returns write/writing/url, emits open_stage UI event.
    const startRes = unwrapReceipt(
      await sendDriverCommand({
        op: 'mutate',
        import: 'tools',
        method: 'callTool',
        input: {
          name: 'Artideck',
          sessionId: 'sess-alpha',
          workspacePath: workspaceDir,
          arguments: {
            action: 'start',
            artifact: 'artboard/pricing-hero',
            purpose: 'design',
            discipline: ['ui', 'growth'],
          },
        },
      }),
    );
    assert.equal(startRes.isError, false);
    assert.equal(startRes.content.outcome, 'success');
    assert.ok(startRes.content.data.url.endsWith('/demo/artboard/pricing-hero'));
    assert.match(startRes.content.data.writing, /Mock authoring guide/);

    await waitFor(
      () => uiEvents.find((e) => e.kind === 'open_stage' && e.artifact === 'artboard/pricing-hero'),
      'open_stage ui event',
    );

    // 4. Artideck canvas_patch -> pipes JSON merge patch cleanly over stdin + EOF.
    const patchRes = unwrapReceipt(
      await sendDriverCommand({
        op: 'mutate',
        import: 'tools',
        method: 'callTool',
        input: {
          name: 'Artideck',
          sessionId: 'sess-alpha',
          workspacePath: workspaceDir,
          arguments: {
            action: 'canvas_patch',
            artifact: 'artboard/pricing-hero',
            patch: { boards: { b1: { title: 'Hero V2' } } },
          },
        },
      }),
    );
    assert.equal(patchRes.isError, false);
    const stateAfterPatch = JSON.parse(fs.readFileSync(mockStateFile, 'utf8'));
    assert.equal(stateAfterPatch.patches.length, 1);
    assert.deepEqual(stateAfterPatch.patches[0].patch, { boards: { b1: { title: 'Hero V2' } } });

    // 5. Artideck scene -> attaches rendered whiteboard PNG via ToolProvider@1 multimodal images!
    const sceneRes = unwrapReceipt(
      await sendDriverCommand({
        op: 'mutate',
        import: 'tools',
        method: 'callTool',
        input: {
          name: 'Artideck',
          sessionId: 'sess-alpha',
          workspacePath: workspaceDir,
          arguments: {
            action: 'scene',
            artifact: 'whiteboard/arch-flow',
          },
        },
      }),
    );
    assert.equal(sceneRes.isError, false);
    assert.ok(Array.isArray(sceneRes.images), 'scene must return ToolProvider@1 images array');
    assert.equal(sceneRes.images.length, 1);
    assert.equal(sceneRes.images[0].mimeType, 'image/png');
    assert.ok(sceneRes.images[0].data.length > 20);

    // 6. UI server.listArtifacts returns normalized list.
    const listRes = await sendDriverCommand({
      op: 'call',
      import: 'server',
      method: 'listArtifacts',
      input: { projectDir: workspaceDir },
    });
    assert.equal(listRes.artifacts.length, 1);
    assert.equal(listRes.artifacts[0].locator, 'artboard/pricing-hero');

    // 7. Zero-idle live feedback watch + preview-only polling + deduplication + failure rollback.
    // Inject unread feedback into mock state BEFORE viewer opens.
    const stateWithFeedback = JSON.parse(fs.readFileSync(mockStateFile, 'utf8'));
    stateWithFeedback.feedbackByArtifact['artboard/pricing-hero'] = {
      threads: [
        { id: 'th-1', status: 'open', unreadCount: 1, preview: 'Prefer card layout B', updatedAt: '2026-01-01T10:00:00Z' },
      ],
      groups: [{ id: 'grp-1', title: 'Hero Options', chosen: ['board-b'], status: 'submitted' }],
      receipt: 'rcpt-live-1',
    };
    fs.writeFileSync(mockStateFile, JSON.stringify(stateWithFeedback, null, 2), 'utf8');

    // Open viewer on artboard/pricing-hero -> starts feedback watcher automatically.
    const viewerOn = unwrapReceipt(
      await sendDriverCommand({
        op: 'mutate',
        import: 'server',
        method: 'reportViewer',
        input: {
          viewerId: 'stage-1',
          active: true,
          webview: true,
          artifact: 'artboard/pricing-hero',
          projectDir: workspaceDir,
          sessionId: 'sess-other-viewer',
        },
      }),
    );
    assert.equal(viewerOn.status.watchActive, true);

    // Wait for automatic live wake delivered via bridge -> mock-agent.sessionSend;
    // must route to the bound owner (sess-alpha), not the unrelated Stage viewer sessionId.
    const wakeEvent = await waitFor(
      () => agentEvents.find((e) => e.event === 'sessionSend'),
      'live feedback wake delivered to agent.sessionSend',
      8000,
    );
    assert.equal(wakeEvent.payload.sessionId, 'sess-alpha');
    assert.equal(wakeEvent.payload.delivery, 'steer');
    assert.equal(wakeEvent.payload.onComplete, 'none');
    assert.match(wakeEvent.payload.message, /Prefer card layout B/);
    assert.match(wakeEvent.payload.message, /chosen=board-b/);

    // Verify background poller used PREVIEW mode (no --detail flag!) so Artideck delivery receipts stay intact.
    const stateAfterWatch = JSON.parse(fs.readFileSync(mockStateFile, 'utf8'));
    const listCalls = stateAfterWatch.invocations.filter((i) => i.argv[0] === 'comment' && i.argv[1] === 'list');
    assert.ok(listCalls.length >= 1);
    assert.equal(
      listCalls.every((c) => !c.argv.includes('--detail')),
      true,
      'background watcher must only use preview mode (no --detail)',
    );

    // Wait one extra watch interval to confirm deduplication (no duplicate wakes).
    const countAfterFirstWake = agentEvents.filter((e) => e.event === 'sessionSend').length;
    await sleep(1900);
    assert.equal(
      agentEvents.filter((e) => e.event === 'sessionSend').length,
      countAfterFirstWake,
      'deduplication must prevent duplicate wakes for unchanged feedback',
    );

    // Close viewer -> returns to zero-idle (watchActive === false).
    const viewerOff = unwrapReceipt(
      await sendDriverCommand({
        op: 'mutate',
        import: 'server',
        method: 'reportViewer',
        input: { viewerId: 'stage-1', active: false },
      }),
    );
    assert.equal(viewerOff.status.watchActive, false);

    // 8. Verify failure rollback: inject FORCE_DELIVERY_FAILURE item, sync -> fails -> fix text -> sync retries cleanly!
    const failState = JSON.parse(fs.readFileSync(mockStateFile, 'utf8'));
    failState.feedbackByArtifact['artboard/pricing-hero'].threads.push({
      id: 'th-2',
      status: 'open',
      unreadCount: 1,
      preview: 'FORCE_DELIVERY_FAILURE retry test',
      updatedAt: '2026-01-01T11:00:00Z',
    });
    fs.writeFileSync(mockStateFile, JSON.stringify(failState, null, 2), 'utf8');

    const failedSync = unwrapReceipt(
      await sendDriverCommand({
        op: 'mutate',
        import: 'server',
        method: 'syncFeedback',
        input: { artifact: 'artboard/pricing-hero', projectDir: workspaceDir, force: false },
      }),
    );
    assert.equal(failedSync.delivered, true);

    await waitFor(async () => {
      const bs = await sendDriverCommand({ op: 'call', import: 'bridge', method: 'status', input: {} });
      return bs.failedCount >= 1 ? bs : null;
    }, 'bridge records failed delivery');

    // Now replace the same thread's text (keeping exact same dedupKey timestamp!) — because rollback cleared dedupKey, non-forced sync emits it!
    const recoveredState = JSON.parse(fs.readFileSync(mockStateFile, 'utf8'));
    recoveredState.feedbackByArtifact['artboard/pricing-hero'].threads[1].preview = 'Recovered after rollback';
    fs.writeFileSync(mockStateFile, JSON.stringify(recoveredState, null, 2), 'utf8');

    const retrySync = unwrapReceipt(
      await sendDriverCommand({
        op: 'mutate',
        import: 'server',
        method: 'syncFeedback',
        input: { artifact: 'artboard/pricing-hero', projectDir: workspaceDir, force: false },
      }),
    );
    assert.equal(retrySync.delivered, true);

    await waitFor(
      () => agentEvents.find((e) => e.event === 'sessionSend' && e.payload.message.includes('Recovered after rollback')),
      'recovered wake delivered after failure rollback',
    );

    // 9. ArtideckFeedback explicit detail read + reply + resolve + ack
    const fbDetail = unwrapReceipt(
      await sendDriverCommand({
        op: 'mutate',
        import: 'tools',
        method: 'callTool',
        input: {
          name: 'ArtideckFeedback',
          sessionId: 'sess-alpha',
          workspacePath: workspaceDir,
          arguments: { action: 'list', artifact: 'artboard/pricing-hero', sections: 'all', detail: true },
        },
      }),
    );
    assert.equal(fbDetail.isError, false);
    assert.equal(fbDetail.content.data.sections.threads.receipt, 'rcpt-live-1');

    const fbAck = unwrapReceipt(
      await sendDriverCommand({
        op: 'mutate',
        import: 'tools',
        method: 'callTool',
        input: {
          name: 'ArtideckFeedback',
          sessionId: 'sess-alpha',
          workspacePath: workspaceDir,
          arguments: { action: 'ack', artifact: 'artboard/pricing-hero', receipt: 'rcpt-live-1' },
        },
      }),
    );
    assert.equal(fbAck.isError, false);
    assert.equal(fbAck.content.data.acknowledged, true);
  } finally {
    if (serveProc && serveProc.exitCode === null) {
      serveProc.kill('SIGTERM');
      await new Promise((resolve) => {
        const t = setTimeout(() => {
          try {
            serveProc.kill('SIGKILL');
          } catch {}
          resolve();
        }, 5000);
        serveProc.once('exit', () => {
          clearTimeout(t);
          resolve();
        });
      });
    }
    controlServer.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
