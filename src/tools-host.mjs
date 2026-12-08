import { SERVER_CONTRACT, TOOL_PROVIDER_CONTRACT } from './contracts.mjs';
import {
  buildArtideckCommand,
  buildFeedbackCommand,
  buildFeedbackWakeMessage,
  canonicalArtideckUri,
  extractArtifactUrl,
  extractFeedbackSnapshot,
  extractRenderImages,
  extractServerInfo,
  normalizeArtifactList,
  normalizeArtifactLocator,
  parseCliEnvelope,
  resolveCliCandidates,
  TOOL_DEFINITIONS,
} from './protocol.mjs';

const HEARTBEAT_MS = 1000;
const DEFAULT_CLI_TIMEOUT_MS = 45000;
const LONG_CLI_TIMEOUT_MS = 90000;
const IMAGE_READ_TIMEOUT_MS = 8000;
const MAX_STDOUT_BYTES = 16 * 1024 * 1024;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_SEEN_KEYS_PER_ARTIFACT = 512;

let hostRef = null;
let config = {};
let closed = false;

let resolvedCandidateIndex = -1;
let activeCliLabel = null;
let serverInfo = {
  running: false,
  version: null,
  url: null,
  localUrl: null,
  baseUrl: null,
  project: null,
};
let lastProjectDir = '';
let lastError = null;

const activeChildPids = new Set();
const uiSubscribers = new Set();
const bridgeSubscribers = new Set();
const uiViewers = new Map();
const sessionBindings = new Map();
const lastSessionByProject = new Map();
const seenFeedbackKeys = new Map();
const pendingWakes = new Map();
const pollingInflight = new Set();

let nextWakeSeq = 1;
let watchTimer = null;

function bindingKey(projectDir, artifact) {
  return (projectDir || '') + '::' + (artifact || '');
}

function getEffectiveProjectDir(explicitDir) {
  if (typeof explicitDir === 'string' && explicitDir.trim().length > 0) {
    return explicitDir.trim();
  }
  if (lastProjectDir) return lastProjectDir;
  if (typeof config.defaultProjectDir === 'string' && config.defaultProjectDir.trim().length > 0) {
    return config.defaultProjectDir.trim();
  }
  return '';
}

function getStatusSnapshot() {
  let hasWebViewViewer = false;
  let watchedCount = 0;
  for (const viewer of uiViewers.values()) {
    if (viewer.webview) hasWebViewViewer = true;
    if (viewer.artifact) watchedCount += 1;
  }
  return {
    running: Boolean(serverInfo.running),
    cli: activeCliLabel,
    version: serverInfo.version,
    url: serverInfo.url,
    localUrl: serverInfo.localUrl,
    baseUrl: serverInfo.baseUrl,
    project: serverInfo.project,
    projectDir: getEffectiveProjectDir(''),
    openPolicy: config.openPolicy === 'browser' ? 'browser' : 'auto',
    hasWebViewViewer,
    viewerCount: uiViewers.size,
    watchedCount,
    watchActive: watchTimer !== null,
    bridgeConnected: bridgeSubscribers.size > 0,
    lastError,
  };
}

function createSubscriber() {
  const queue = [];
  let wake = null;
  let ended = false;
  return {
    push(event) {
      if (ended) return;
      if (wake) {
        const resolve = wake;
        wake = null;
        resolve(event);
      } else {
        if (queue.length >= 256) queue.shift();
        queue.push(event);
      }
    },
    next(timeoutMs) {
      if (queue.length > 0) return Promise.resolve(queue.shift());
      if (ended) return Promise.resolve(null);
      return new Promise((resolve) => {
        let timer = null;
        const finish = (value) => {
          if (timer !== null) {
            clearTimeout(timer);
            timer = null;
          }
          if (wake === onEvent) wake = null;
          resolve(value);
        };
        const onEvent = (value) => finish(value);
        wake = onEvent;
        if (timeoutMs > 0) {
          timer = setTimeout(() => finish({ kind: 'heartbeat' }), timeoutMs);
        }
      });
    },
    close() {
      ended = true;
      if (wake) {
        const resolve = wake;
        wake = null;
        resolve(null);
      }
    },
  };
}

function broadcast(set, event) {
  for (const sub of set) {
    sub.push(event);
  }
}

function broadcastStatus() {
  broadcast(uiSubscribers, { kind: 'status', status: getStatusSnapshot() });
}

function decodeBase64ToUtf8(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function buildProcessEnv() {
  if (!config.env || typeof config.env !== 'object' || Array.isArray(config.env)) {
    return {};
  }
  const out = {};
  for (const [k, v] of Object.entries(config.env)) {
    if (typeof k === 'string' && typeof v === 'string') {
      out[k] = v;
    }
  }
  return out;
}

async function execProcess(command, args, { cwd, env, stdin, timeoutMs = DEFAULT_CLI_TIMEOUT_MS } = {}) {
  if (closed || !hostRef) {
    throw new Error('Artideck tools host is closed');
  }
  const spawnReq = {
    operation: 'processSpawn',
    command,
    args,
    env: env || {},
  };
  if (typeof cwd === 'string' && cwd.trim().length > 0) {
    spawnReq.cwd = cwd.trim();
  }

  const spawned = await hostRef.invoke(spawnReq);
  const pid = spawned.processId;
  activeChildPids.add(pid);

  let timedOut = false;
  let timer = null;
  if (timeoutMs > 0) {
    timer = setTimeout(() => {
      timedOut = true;
      if (hostRef) {
        hostRef.invoke({ operation: 'processKill', processId: pid }).catch(() => {});
      }
    }, timeoutMs);
  }

  let stdout = '';
  let stderr = '';
  let exitCode = null;
  let truncated = false;

  try {
    await hostRef
      .invoke({
        operation: 'processWrite',
        processId: pid,
        data: typeof stdin === 'string' ? stdin : '',
        close: true,
      })
      .catch(() => {});

    while (!closed) {
      const ev = await hostRef.invoke({
        operation: 'processRead',
        processId: pid,
      });
      if (!ev || ev.kind === 'exit') {
        exitCode = ev && typeof ev.code === 'number' ? ev.code : timedOut ? 124 : 1;
        break;
      }
      if (ev.kind === 'stdout') {
        const chunk = ev.binary ? decodeBase64ToUtf8(String(ev.data || '')) : String(ev.data || '');
        if (stdout.length + chunk.length <= MAX_STDOUT_BYTES) {
          stdout += chunk;
        } else if (!truncated) {
          truncated = true;
          stdout += chunk.slice(0, Math.max(0, MAX_STDOUT_BYTES - stdout.length));
        }
      } else if (ev.kind === 'stderr') {
        const chunk = ev.binary ? decodeBase64ToUtf8(String(ev.data || '')) : String(ev.data || '');
        if (stderr.length < 65536) {
          stderr += chunk;
        }
      }
    }
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    activeChildPids.delete(pid);
    if (timedOut || closed) {
      await hostRef.invoke({ operation: 'processKill', processId: pid }).catch(() => {});
    }
  }

  if (timedOut) {
    throw new Error('Artideck CLI timed out after ' + String(timeoutMs) + 'ms');
  }
  return { exitCode, stdout, stderr };
}

async function runArtideckCli(argv, { projectDir, stdin, timeoutMs = DEFAULT_CLI_TIMEOUT_MS } = {}) {
  const candidates = resolveCliCandidates(config);
  const env = buildProcessEnv();
  const order = [];
  if (resolvedCandidateIndex >= 0 && resolvedCandidateIndex < candidates.length) {
    order.push(resolvedCandidateIndex);
  }
  for (let i = 0; i < candidates.length; i++) {
    if (!order.includes(i)) order.push(i);
  }

  let lastSpawnError = null;
  for (const idx of order) {
    const candidate = candidates[idx];
    try {
      const result = await execProcess(candidate.command, [...candidate.args, ...argv], {
        cwd: projectDir || undefined,
        env,
        stdin,
        timeoutMs,
      });
      resolvedCandidateIndex = idx;
      activeCliLabel = candidate.label;
      return { ...result, label: candidate.label };
    } catch (err) {
      const msg = String(err && err.message ? err.message : err);
      lastSpawnError = err;
      if (msg.includes('timed out') || msg.includes('tools host is closed')) {
        throw err;
      }
    }
  }
  throw lastSpawnError || new Error('Unable to launch Artideck CLI (adeck / artideck / npx)');
}

function updateServerFromEnvelope(envelope, projectDir) {
  if (projectDir) {
    lastProjectDir = projectDir;
  }
  const info = extractServerInfo(envelope);
  if (info) {
    serverInfo = {
      ...serverInfo,
      ...info,
    };
  }
}

function rememberSessionBinding(projectDir, artifact, sessionId, url) {
  const dir = getEffectiveProjectDir(projectDir);
  if (dir && sessionId) {
    lastSessionByProject.set(dir, sessionId);
  }
  if (!artifact) return;
  const key = bindingKey(dir, artifact);
  const existing = sessionBindings.get(key) || {};
  sessionBindings.set(key, {
    projectDir: dir,
    artifact,
    sessionId: sessionId || existing.sessionId || '',
    url: url || existing.url || '',
    updatedAt: Date.now(),
  });
}

function resolveSessionForArtifact(projectDir, artifact, explicitSessionId) {
  const dir = getEffectiveProjectDir(projectDir);
  const exact = sessionBindings.get(bindingKey(dir, artifact));
  if (exact && exact.sessionId) return exact.sessionId;
  if (typeof explicitSessionId === 'string' && explicitSessionId.trim().length > 0) {
    return explicitSessionId.trim();
  }
  for (const viewer of uiViewers.values()) {
    if (viewer.artifact === artifact && viewer.sessionId) {
      return viewer.sessionId;
    }
  }
  if (dir && lastSessionByProject.has(dir)) {
    return lastSessionByProject.get(dir);
  }
  return '';
}

async function readLocalImageBase64(filePath) {
  const script =
    'const fs=require("fs");const p=process.argv[1];const s=fs.statSync(p);' +
    'if(!s.isFile()||s.size<=0||s.size>' +
    String(MAX_IMAGE_BYTES) +
    '){process.exit(2);}' +
    'process.stdout.write(fs.readFileSync(p).toString("base64"));';
  const res = await execProcess('node', ['-e', script, filePath], {
    timeoutMs: IMAGE_READ_TIMEOUT_MS,
  });
  if (res.exitCode !== 0 || !res.stdout) return null;
  return res.stdout.trim();
}

async function loadSceneImages(envelope) {
  const candidates = extractRenderImages(envelope);
  if (candidates.length === 0) return [];
  const images = [];
  for (const item of candidates) {
    if (item.kind === 'inline') {
      images.push({ mimeType: item.mimeType, data: item.data, detail: 'auto' });
    } else if (item.kind === 'file') {
      try {
        const b64 = await readLocalImageBase64(item.path);
        if (b64) {
          images.push({ mimeType: item.mimeType, data: b64, detail: 'auto' });
        }
      } catch {
        // Ignore unreadable/stale render paths; the JSON envelope still reports the path.
      }
    }
  }
  return images;
}

function getSeenSet(key) {
  let set = seenFeedbackKeys.get(key);
  if (!set) {
    set = new Set();
    seenFeedbackKeys.set(key, set);
  }
  return set;
}

function recordSeenKeys(set, keys) {
  for (const k of keys) {
    set.add(k);
    if (set.size > MAX_SEEN_KEYS_PER_ARTIFACT) {
      const oldest = set.values().next().value;
      set.delete(oldest);
    }
  }
}

async function checkAndEmitFeedback({ artifact, projectDir, sessionId, url, force = false }) {
  const locator = normalizeArtifactLocator(artifact);
  if (!locator) {
    return { ok: false, error: 'Invalid artifact locator', count: 0, newCount: 0, delivered: false };
  }
  const dir = getEffectiveProjectDir(projectDir);
  const key = bindingKey(dir, locator);
  if (pollingInflight.has(key) && !force) {
    return { ok: true, artifact: locator, count: 0, newCount: 0, delivered: false, skipped: true };
  }
  pollingInflight.add(key);
  try {
    // Preview mode (NO --detail): observes unread summaries without consuming Artideck delivery receipts.
    const cmd = buildFeedbackCommand(
      { action: 'list', artifact: locator, sections: 'all', detail: false },
      { projectDir: dir, extraArgs: config.extraArgs },
    );
    const raw = await runArtideckCli(cmd.argv, { projectDir: dir, timeoutMs: DEFAULT_CLI_TIMEOUT_MS });
    const parsed = parseCliEnvelope(raw.stdout, raw.stderr, raw.exitCode);
    if (!parsed.ok || !parsed.envelope) {
      return {
        ok: false,
        artifact: locator,
        error: parsed.errorMessage || 'Failed to read feedback',
        count: 0,
        newCount: 0,
        delivered: false,
      };
    }

    const snapshot = extractFeedbackSnapshot(locator, parsed.envelope);
    const seen = getSeenSet(key);
    const unseen = snapshot.items.filter((item) => !seen.has(item.dedupKey));
    const toEmit = force ? (unseen.length > 0 ? unseen : snapshot.items) : unseen;

    if (toEmit.length === 0) {
      return {
        ok: true,
        artifact: locator,
        count: snapshot.items.length,
        newCount: 0,
        delivered: false,
      };
    }

    const targetSession = resolveSessionForArtifact(dir, locator, sessionId);
    if (!targetSession) {
      return {
        ok: true,
        artifact: locator,
        count: snapshot.items.length,
        newCount: toEmit.length,
        delivered: false,
        reason: 'no_bound_session',
      };
    }

    if (bridgeSubscribers.size === 0) {
      return {
        ok: true,
        artifact: locator,
        count: snapshot.items.length,
        newCount: toEmit.length,
        delivered: false,
        reason: 'bridge_unavailable',
      };
    }

    const addedKeys = unseen.map((item) => item.dedupKey);
    recordSeenKeys(seen, addedKeys);

    const binding = sessionBindings.get(key);
    const wakeId = 'wake-' + String(nextWakeSeq++);
    const message = buildFeedbackWakeMessage({
      artifact: locator,
      url: url || (binding && binding.url) || '',
      items: toEmit,
      manual: force,
    });

    pendingWakes.set(wakeId, {
      key,
      addedKeys,
      createdAt: Date.now(),
    });
    if (pendingWakes.size > 128) {
      const oldestKey = pendingWakes.keys().next().value;
      pendingWakes.delete(oldestKey);
    }

    broadcast(bridgeSubscribers, {
      kind: 'wake',
      wakeId,
      sessionId: targetSession,
      artifact: locator,
      projectDir: dir,
      message,
      itemCount: toEmit.length,
    });

    broadcast(uiSubscribers, {
      kind: 'feedback_synced',
      artifact: locator,
      count: toEmit.length,
      manual: force,
    });

    return {
      ok: true,
      artifact: locator,
      count: snapshot.items.length,
      newCount: toEmit.length,
      delivered: true,
      wakeId,
    };
  } catch (err) {
    return {
      ok: false,
      artifact: locator,
      error: String(err && err.message ? err.message : err),
      count: 0,
      newCount: 0,
      delivered: false,
    };
  } finally {
    pollingInflight.delete(key);
  }
}

function getWatchedTargets() {
  const unique = new Map();
  for (const viewer of uiViewers.values()) {
    if (!viewer.artifact) continue;
    const dir = getEffectiveProjectDir(viewer.projectDir);
    const key = bindingKey(dir, viewer.artifact);
    if (!unique.has(key)) {
      unique.set(key, {
        artifact: viewer.artifact,
        projectDir: dir,
        sessionId: viewer.sessionId || '',
        url: viewer.url || '',
      });
    }
  }
  return Array.from(unique.values());
}

function reconcileWatchTimer() {
  const enabled = config.enableFeedbackWatch !== false;
  const targets = enabled && !closed ? getWatchedTargets() : [];
  if (targets.length === 0) {
    if (watchTimer !== null) {
      clearInterval(watchTimer);
      watchTimer = null;
      broadcastStatus();
    }
    return;
  }
  if (watchTimer !== null) return;

  const rawInterval = Number(config.watchIntervalMs);
  const intervalMs = Number.isFinite(rawInterval)
    ? Math.max(1500, Math.min(60000, Math.floor(rawInterval)))
    : 4000;

  watchTimer = setInterval(() => {
    if (closed) return;
    const currentTargets = getWatchedTargets();
    if (currentTargets.length === 0) {
      reconcileWatchTimer();
      return;
    }
    for (const target of currentTargets) {
      checkAndEmitFeedback({ ...target, force: false }).catch(() => {});
    }
  }, intervalMs);
  broadcastStatus();
}

export async function activate(configuration, host) {
  config = configuration && typeof configuration === 'object' ? configuration : {};
  hostRef = host;
  closed = false;

  return {
    tools: {
      contract: TOOL_PROVIDER_CONTRACT,
      service: ['toolsService'],
    },
    server: {
      contract: SERVER_CONTRACT,
      service: ['serverService'],
    },
  };
}

export async function close() {
  closed = true;
  if (watchTimer !== null) {
    clearInterval(watchTimer);
    watchTimer = null;
  }
  for (const sub of uiSubscribers) sub.close();
  uiSubscribers.clear();
  for (const sub of bridgeSubscribers) sub.close();
  bridgeSubscribers.clear();
  uiViewers.clear();
  pendingWakes.clear();

  const pids = Array.from(activeChildPids);
  activeChildPids.clear();
  if (hostRef) {
    await Promise.all(
      pids.map((pid) => hostRef.invoke({ operation: 'processKill', processId: pid }).catch(() => {})),
    );
  }
}

export const toolsService = {
  async listTools() {
    return { tools: TOOL_DEFINITIONS };
  },

  async callTool(input) {
    const name = input && typeof input.name === 'string' ? input.name : '';
    const args = input && input.arguments && typeof input.arguments === 'object' ? input.arguments : {};
    const sessionId = input && typeof input.sessionId === 'string' ? input.sessionId : '';
    const workspacePath =
      input && typeof input.workspacePath === 'string' && input.workspacePath.trim().length > 0
        ? input.workspacePath.trim()
        : '';

    if (name !== 'Artideck' && name !== 'ArtideckFeedback') {
      return {
        content: { error: { code: 'unknown_tool', message: 'Unknown tool: ' + name } },
        isError: true,
      };
    }

    const projectDir = getEffectiveProjectDir(args.project_dir || workspacePath);
    if (projectDir) {
      lastProjectDir = projectDir;
      if (sessionId) {
        lastSessionByProject.set(projectDir, sessionId);
      }
    }

    try {
      const cmd =
        name === 'Artideck'
          ? buildArtideckCommand(args, {
              projectDir,
              extraArgs: config.extraArgs,
              port: config.port,
            })
          : buildFeedbackCommand(args, {
              projectDir,
              extraArgs: config.extraArgs,
            });

      const isLongAction =
        name === 'Artideck' &&
        (args.action === 'start' ||
          args.action === 'open' ||
          args.action === 'check' ||
          args.action === 'publish');

      const raw = await runArtideckCli(cmd.argv, {
        projectDir: cmd.projectDir,
        stdin: cmd.stdin,
        timeoutMs: isLongAction ? LONG_CLI_TIMEOUT_MS : DEFAULT_CLI_TIMEOUT_MS,
      });

      const parsed = parseCliEnvelope(raw.stdout, raw.stderr, raw.exitCode);
      if (!parsed.ok) {
        lastError = parsed.errorMessage;
        broadcastStatus();
        return {
          content: parsed.envelope || {
            error: { code: 'cli_error', message: parsed.errorMessage },
          },
          isError: true,
        };
      }

      lastError = null;
      const envelope = parsed.envelope;
      updateServerFromEnvelope(envelope, cmd.projectDir);

      if (name === 'Artideck' && args.action === 'stop') {
        serverInfo.running = false;
      }

      const artifactUrl = extractArtifactUrl(envelope);
      if (cmd.locator) {
        rememberSessionBinding(cmd.projectDir, cmd.locator, sessionId, artifactUrl);
      }

      if (
        name === 'Artideck' &&
        (args.action === 'start' || args.action === 'open') &&
        cmd.expectsOpen &&
        artifactUrl
      ) {
        broadcast(uiSubscribers, {
          kind: 'open_stage',
          artifact: cmd.locator,
          uri: cmd.locator ? canonicalArtideckUri(cmd.locator) : '',
          url: artifactUrl,
          localUrl: (envelope.data && envelope.data.localUrl) || artifactUrl,
          projectDir: cmd.projectDir,
          sessionId,
          openPolicy: config.openPolicy === 'browser' ? 'browser' : 'auto',
        });
      }

      if (
        name === 'Artideck' &&
        (args.action === 'start' || args.action === 'canvas_patch' || args.action === 'tags')
      ) {
        broadcast(uiSubscribers, { kind: 'artifacts_changed', projectDir: cmd.projectDir });
      }

      broadcastStatus();

      if (name === 'Artideck' && args.action === 'scene') {
        const images = await loadSceneImages(envelope);
        if (images.length > 0) {
          return { content: envelope, isError: false, images };
        }
      }

      return { content: envelope, isError: false };
    } catch (err) {
      const msg = String(err && err.message ? err.message : err);
      lastError = msg;
      broadcastStatus();
      return {
        content: { error: { code: 'artideck_error', message: msg } },
        isError: true,
      };
    }
  },
};

export const serverService = {
  async status() {
    return getStatusSnapshot();
  },

  async listArtifacts(input) {
    const dir = getEffectiveProjectDir(input && input.projectDir);
    if (!dir) {
      return {
        artifacts: [],
        projectDir: '',
        status: getStatusSnapshot(),
        error: 'No active project directory yet. Start an Artideck artifact from a workspace session or set Default Project Directory.',
      };
    }
    try {
      const cmd = buildArtideckCommand(
        { action: 'list', project_dir: dir },
        { projectDir: dir, extraArgs: config.extraArgs },
      );
      const raw = await runArtideckCli(cmd.argv, { projectDir: dir });
      const parsed = parseCliEnvelope(raw.stdout, raw.stderr, raw.exitCode);
      if (!parsed.ok || !parsed.envelope) {
        lastError = parsed.errorMessage;
        broadcastStatus();
        return {
          artifacts: [],
          projectDir: dir,
          status: getStatusSnapshot(),
          error: parsed.errorMessage,
        };
      }
      lastError = null;
      updateServerFromEnvelope(parsed.envelope, dir);
      broadcastStatus();
      return {
        artifacts: normalizeArtifactList(parsed.envelope, serverInfo.baseUrl || ''),
        projectDir: dir,
        status: getStatusSnapshot(),
      };
    } catch (err) {
      const msg = String(err && err.message ? err.message : err);
      lastError = msg;
      broadcastStatus();
      return {
        artifacts: [],
        projectDir: dir,
        status: getStatusSnapshot(),
        error: msg,
      };
    }
  },

  async openArtifact(input) {
    const rawArtifact = input && typeof input.artifact === 'string' ? input.artifact : '';
    const locator = normalizeArtifactLocator(rawArtifact);
    if (!locator) {
      throw new Error('openArtifact requires a valid artifact locator (<type>/<slug>).');
    }
    const dir = getEffectiveProjectDir(input && input.projectDir);
    const cmd = buildArtideckCommand(
      { action: 'open', artifact: locator, project_dir: dir },
      { projectDir: dir, extraArgs: config.extraArgs, port: config.port },
    );
    const raw = await runArtideckCli(cmd.argv, { projectDir: dir, timeoutMs: LONG_CLI_TIMEOUT_MS });
    const parsed = parseCliEnvelope(raw.stdout, raw.stderr, raw.exitCode);
    if (!parsed.ok || !parsed.envelope) {
      lastError = parsed.errorMessage;
      broadcastStatus();
      throw new Error(parsed.errorMessage || 'Failed to open Artideck artifact');
    }
    lastError = null;
    updateServerFromEnvelope(parsed.envelope, dir);
    const url = extractArtifactUrl(parsed.envelope) || '';
    const localUrl =
      (parsed.envelope.data && typeof parsed.envelope.data.localUrl === 'string'
        ? parsed.envelope.data.localUrl
        : url) || url;
    const sessionId = resolveSessionForArtifact(dir, locator, input && input.sessionId);
    if (sessionId) {
      rememberSessionBinding(dir, locator, sessionId, url);
    }
    broadcastStatus();
    return {
      artifact: locator,
      uri: canonicalArtideckUri(locator),
      url,
      localUrl,
      projectDir: dir,
      sessionId,
      status: getStatusSnapshot(),
    };
  },

  async syncFeedback(input) {
    const artifact = input && typeof input.artifact === 'string' ? input.artifact : '';
    const dir = getEffectiveProjectDir(input && input.projectDir);
    const sessionId = input && typeof input.sessionId === 'string' ? input.sessionId : '';
    const url = input && typeof input.url === 'string' ? input.url : '';
    const force = Boolean(input && input.force);
    return await checkAndEmitFeedback({ artifact, projectDir: dir, sessionId, url, force });
  },

  async reportViewer(input) {
    const viewerId = input && typeof input.viewerId === 'string' ? input.viewerId : '';
    if (!viewerId) return { ok: false };
    if (input.active === false) {
      uiViewers.delete(viewerId);
    } else {
      const locator =
        typeof input.artifact === 'string' ? normalizeArtifactLocator(input.artifact) : '';
      const dir = getEffectiveProjectDir(input.projectDir);
      const sessionId = locator
        ? resolveSessionForArtifact(dir, locator, input.sessionId)
        : typeof input.sessionId === 'string' && input.sessionId.trim()
          ? input.sessionId.trim()
          : '';
      uiViewers.set(viewerId, {
        webview: Boolean(input.webview),
        artifact: locator,
        projectDir: dir,
        sessionId,
        url: typeof input.url === 'string' ? input.url : '',
        updatedAt: Date.now(),
      });
      const existing = locator ? sessionBindings.get(bindingKey(dir, locator)) : null;
      if (locator && sessionId && !(existing && existing.sessionId)) {
        rememberSessionBinding(dir, locator, sessionId, input.url);
      }
    }
    reconcileWatchTimer();
    broadcastStatus();
    return { ok: true, status: getStatusSnapshot() };
  },

  async uiEvents(_input, _obs, context) {
    const sub = createSubscriber();
    uiSubscribers.add(sub);
    sub.push({ kind: 'status', status: getStatusSnapshot() });
    try {
      while (!closed) {
        const next = await sub.next(HEARTBEAT_MS);
        if (next === null) break;
        await context.invoke({ operation: 'emit', value: next });
      }
    } catch {
      // Subscriber disconnected or request revoked.
    } finally {
      uiSubscribers.delete(sub);
      sub.close();
    }
    return null;
  },

  async wakeEvents(_input, _obs, context) {
    const sub = createSubscriber();
    bridgeSubscribers.add(sub);
    broadcastStatus();
    try {
      while (!closed) {
        const next = await sub.next(HEARTBEAT_MS);
        if (next === null) break;
        await context.invoke({ operation: 'emit', value: next });
      }
    } catch {
      // Subscriber disconnected or request revoked.
    } finally {
      bridgeSubscribers.delete(sub);
      sub.close();
      broadcastStatus();
    }
    return null;
  },

  async reportWakeResult(input) {
    const wakeId = input && typeof input.wakeId === 'string' ? input.wakeId : '';
    const status = input && typeof input.status === 'string' ? input.status : 'failed';
    const pending = pendingWakes.get(wakeId);
    if (!pending) return { ok: false };
    pendingWakes.delete(wakeId);
    if (status !== 'delivered' && pending.addedKeys.length > 0) {
      const seen = seenFeedbackKeys.get(pending.key);
      if (seen) {
        for (const k of pending.addedKeys) {
          seen.delete(k);
        }
      }
    }
    return { ok: true };
  },
};
