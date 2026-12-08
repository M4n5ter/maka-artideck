#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const statePath = process.env.MOCK_ARTIDECK_STATE;
if (!statePath) {
  process.stderr.write('MOCK_ARTIDECK_STATE is required\n');
  process.exit(1);
}

// 1x1 transparent PNG
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function readState() {
  if (!fs.existsSync(statePath)) {
    return {
      running: false,
      artifacts: [],
      feedbackByArtifact: {},
      invocations: [],
      patches: [],
    };
  }
  return JSON.parse(fs.readFileSync(statePath, 'utf8'));
}

function writeState(state) {
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2), 'utf8');
}

function getFlag(argv, name) {
  const idx = argv.indexOf(name);
  if (idx >= 0 && idx + 1 < argv.length) return argv[idx + 1];
  return '';
}

function hasFlag(argv, name) {
  return argv.includes(name);
}

const stdinChunks = [];
for await (const chunk of process.stdin) {
  stdinChunks.push(chunk);
}
const stdinText = Buffer.concat(stdinChunks).toString('utf8');
const argv = process.argv.slice(2);
const state = readState();
state.invocations.push({ argv, stdin: stdinText, cwd: process.cwd() });

const cmd = argv[0] || '';
const sub = argv[1] || '';
const projectDir = getFlag(argv, '--project-dir') || process.cwd();
const artifact = getFlag(argv, '--artifact');
const port = Number(getFlag(argv, '--port')) || 27319;
const baseUrl = 'http://localhost:' + String(port);

function emit(command, data, outcome = 'success') {
  writeState(state);
  process.stdout.write(
    JSON.stringify({
      schema: 'ryugi.cli/v1',
      command,
      outcome,
      data,
    }) + '\n',
  );
  process.exit(0);
}

if (cmd === 'start') {
  state.running = true;
  if (artifact) {
    const [type, id] = artifact.split('/');
    if (!state.artifacts.find((a) => a.type === type && a.id === id)) {
      state.artifacts.push({
        type,
        id,
        title: id,
        purpose: getFlag(argv, '--purpose') || '',
        disciplines: getFlag(argv, '--discipline') ? getFlag(argv, '--discipline').split(',') : [],
        url: baseUrl + '/demo/' + type + '/' + id,
        updatedAt: new Date().toISOString(),
        unreadCount: 0,
      });
    }
    emit('start', {
      cliVersion: '1.135.0-mock',
      serverVersion: '1.135.0-mock',
      status: 'running',
      project: 'demo',
      url: baseUrl + '/demo/' + type + '/' + id,
      localUrl: baseUrl + '/demo/' + type + '/' + id,
      write: path.join(projectDir, '.artideck', 'artifacts', type, id, type === 'artboard' ? 'canvas.json' : 'index.md'),
      writing: '# Mock authoring guide for ' + type,
    });
  }
  emit('start', {
    cliVersion: '1.135.0-mock',
    serverVersion: '1.135.0-mock',
    status: 'running',
    project: 'demo',
    url: baseUrl + '/demo',
    localUrl: baseUrl + '/demo',
  });
}

if (cmd === 'get') {
  if (artifact) {
    const [type, id] = artifact.split('/');
    const found = state.artifacts.find((a) => a.type === type && a.id === id);
    emit('get', {
      origin: 'local',
      project: 'demo',
      artifact: found || { type, id, title: id, url: baseUrl + '/demo/' + type + '/' + id },
      url: baseUrl + '/demo/' + type + '/' + id,
    });
  }
  emit('get', {
    origin: 'local',
    project: 'demo',
    server: { status: state.running ? 'running' : 'stopped', version: '1.135.0-mock' },
    items: state.artifacts,
  });
}

if (cmd === 'check') {
  emit('check', {
    artifact,
    valid: true,
    errors: [],
    warnings: [],
  });
}

if (cmd === 'canvas' && sub === 'patch') {
  const parsed = JSON.parse(stdinText || '{}');
  state.patches.push({ artifact, patch: parsed });
  emit('canvas patch', {
    artifact,
    patched: true,
    keys: Object.keys(parsed),
  });
}

if (cmd === 'scene') {
  const pngPath = path.join(path.dirname(statePath), 'whiteboard-render.png');
  fs.writeFileSync(pngPath, Buffer.from(TINY_PNG_BASE64, 'base64'));
  emit('scene', {
    artifact,
    version: 3,
    renderPath: pngPath,
    fresh: true,
    elements: [{ id: 'el-1', kind: 'box', label: 'Maka Host' }],
  });
}

if (cmd === 'changes') {
  emit('changes', { artifact, changes: [], ack: sub === 'ack' });
}

if (cmd === 'tags') {
  emit('tags', { artifact, purpose: getFlag(argv, '--purpose'), discipline: getFlag(argv, '--discipline') });
}

if (cmd === 'stop') {
  state.running = false;
  emit('stop', { status: 'stopped' });
}

if (cmd === 'comment') {
  const fb = state.feedbackByArtifact[artifact] || {
    threads: [],
    asks: [],
    groups: [],
    rounds: [],
    receipt: 'rcpt-mock-1',
  };
  if (sub === 'list') {
    const detail = hasFlag(argv, '--detail');
    emit('comment list', {
      artifact,
      detail,
      sections: {
        threads: {
          items: fb.threads || [],
          receipt: detail ? fb.receipt || 'rcpt-mock-1' : undefined,
        },
        asks: { items: fb.asks || [] },
        groups: { items: fb.groups || [] },
        rounds: { items: fb.rounds || [] },
      },
    });
  }
  if (sub === 'reply') {
    emit('comment reply', {
      artifact,
      threadId: getFlag(argv, '--thread'),
      text: getFlag(argv, '--text'),
      replied: true,
    });
  }
  if (sub === 'resolve') {
    emit('comment resolve', {
      artifact,
      threadId: getFlag(argv, '--thread'),
      resolved: true,
    });
  }
  if (sub === 'ack') {
    emit('comment ack', {
      artifact,
      receipt: getFlag(argv, '--receipt'),
      acknowledged: true,
    });
  }
  emit('comment ' + sub, { artifact, ok: true });
}

writeState(state);
process.stdout.write(
  JSON.stringify({
    schema: 'ryugi.cli/v1',
    command: cmd,
    outcome: 'error',
    error: { code: 'E_UNKNOWN_COMMAND', message: 'Unknown command: ' + cmd },
  }) + '\n',
);
process.exit(1);
