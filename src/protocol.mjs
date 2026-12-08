export const ARTIFACT_TYPES = Object.freeze([
  'artboard',
  'document',
  'whiteboard',
  'html',
  'slides',
  'report',
  'storyboard',
  'verify',
]);

export const VALID_PURPOSES = Object.freeze([
  'design',
  'plan',
  'investigation',
  'review',
  'explainer',
]);

export const VALID_DISCIPLINES = Object.freeze([
  'ui',
  'backend',
  'infra',
  'ai',
  'devx',
  'data',
  'growth',
  'media',
]);

export const TOOL_PRESENTATIONS = Object.freeze({
  Artideck: 'artideck.artideck@1/Artideck',
  ArtideckFeedback: 'artideck.artideck@1/ArtideckFeedback',
});

export const SUPPORTED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
]);

export const IMAGE_EXT_TO_MIME = Object.freeze({
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
});

export function mimeForImagePath(filePath) {
  if (typeof filePath !== 'string') return null;
  const clean = filePath.split('?')[0].split('#')[0].trim().toLowerCase();
  for (const [ext, mime] of Object.entries(IMAGE_EXT_TO_MIME)) {
    if (clean.endsWith(ext)) return mime;
  }
  return null;
}

export const TOOL_DEFINITIONS = [
  {
    name: 'Artideck',
    description:
      'Start, list, inspect, validate, patch, open, tag, publish, or stop project-local Artideck decision artifacts (artboard, document, whiteboard, html, slides, report, storyboard, verify).',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'start',
            'list',
            'get',
            'check',
            'canvas_patch',
            'scene',
            'changes',
            'open',
            'tags',
            'publish',
            'stop',
          ],
          description: 'Artideck action to run.',
        },
        artifact: {
          type: 'string',
          description: 'Artifact locator in <type>/<slug> form, e.g. "artboard/pricing-hero" or "document/auth-spec".',
        },
        target: {
          type: 'string',
          description: 'Published Artideck Cloud link or ID (for get), or cloud delete ID (for publish).',
        },
        purpose: {
          type: 'string',
          enum: VALID_PURPOSES,
          description: 'Artifact purpose label for start or tags (omit for verify and report).',
        },
        discipline: {
          oneOf: [
            { type: 'string' },
            { type: 'array', items: { type: 'string', enum: VALID_DISCIPLINES } },
          ],
          description: 'One or two discipline labels (ui, backend, infra, ai, devx, data, growth, media).',
        },
        project_dir: {
          type: 'string',
          description: 'Optional project directory override; defaults to the current Maka workspace.',
        },
        detail: {
          type: 'boolean',
          description: 'Return complete evidence for get, scene, or changes.',
        },
        source: {
          type: 'boolean',
          description: 'Include source files for get.',
        },
        all: {
          type: 'boolean',
          description: 'Include historical entries for changes.',
        },
        receipt: {
          type: 'string',
          description: 'Receipt token to acknowledge changes (changes ack).',
        },
        page: {
          type: 'string',
          description: 'Optional page id for check or scene.',
        },
        frame: {
          type: 'string',
          description: 'Optional frame id for scene.',
        },
        timeout: {
          type: 'integer',
          minimum: 1,
          maximum: 300,
          description: 'Optional validation timeout in seconds for check.',
        },
        patch: {
          type: 'object',
          description: 'JSON merge patch object for canvas_patch on an artboard.',
          additionalProperties: true,
        },
        untagged: {
          type: 'boolean',
          description: 'With action="tags", list artifacts missing purpose/discipline tags.',
        },
        visibility: {
          type: 'string',
          enum: ['public', 'private', 'key'],
          description: 'Visibility mode for publish.',
        },
        unpublish: {
          type: 'boolean',
          description: 'With action="publish", remove the cloud copy.',
        },
        list_cloud: {
          type: 'boolean',
          description: 'With action="publish", list cloud publications without changing state.',
        },
        open_in_stage: {
          type: 'boolean',
          description: 'Whether start/open should automatically reveal the artifact in Maka Stage (default true).',
        },
      },
      required: ['action'],
      additionalProperties: false,
    },
    nestable: true,
    parallel: false,
    presentation: TOOL_PRESENTATIONS.Artideck,
  },
  {
    name: 'ArtideckFeedback',
    description:
      'List, read, reply to, resolve, add, acknowledge, or settle user comments, inline document questions, Artboard choices, and Verify verdicts on an Artideck artifact.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'list',
            'read',
            'reply',
            'resolve',
            'add',
            'ack',
            'deliver',
            'answer',
            'note',
            'choose',
            'submit',
            'pass',
            'reject',
            'waive',
          ],
          description: 'Feedback operation to perform.',
        },
        artifact: {
          type: 'string',
          description: 'Artifact locator in <type>/<slug> form.',
        },
        project_dir: {
          type: 'string',
          description: 'Optional project directory override; defaults to the current Maka workspace.',
        },
        sections: {
          type: 'string',
          description: 'Comma-separated sections or "all" for list (threads, asks, groups, rounds).',
        },
        section: {
          type: 'string',
          enum: ['threads', 'asks', 'groups', 'rounds'],
          description: 'Single feedback section to read for list.',
        },
        detail: {
          type: 'boolean',
          description: 'When true on list, performs a complete read that delivers unread threads.',
        },
        all: {
          type: 'boolean',
          description: 'Include already resolved or historical items on list, or pass all groups/claims on pass.',
        },
        cursor: {
          type: 'string',
          description: 'Pagination cursor for list.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 100,
          description: 'Maximum items per page for list.',
        },
        thread_id: {
          type: 'string',
          description: 'Thread ID for read, reply, or resolve.',
        },
        snapshot: {
          type: 'string',
          description: 'Optional snapshot token for read.',
        },
        receipt: {
          type: 'string',
          description: 'Receipt or delivery handle for ack or deliver.',
        },
        ask_id: {
          type: 'string',
          description: 'Inline document question ID for answer or note.',
        },
        choice: {
          oneOf: [
            { type: 'string' },
            { type: 'array', items: { type: 'string' } },
          ],
          description: 'Selected choice value(s) for answer.',
        },
        group_id: {
          type: 'string',
          description: 'Artboard group ID for choose, pass, or reject.',
        },
        board: {
          oneOf: [
            { type: 'string' },
            { type: 'array', items: { type: 'string' } },
          ],
          description: 'Board ID(s) for choose or add on an artboard.',
        },
        round_id: {
          type: 'string',
          description: 'Artboard round ID for submit.',
        },
        claim_id: {
          type: 'string',
          description: 'Verify claim ID for pass or reject.',
        },
        gap_id: {
          type: 'string',
          description: 'Verify gap ID for waive.',
        },
        block_id: {
          type: 'string',
          description: 'Document or report block ID for add.',
        },
        element_id: {
          type: 'string',
          description: 'Whiteboard element ID for add.',
        },
        slide_id: {
          type: 'string',
          description: 'Slides slide ID for add.',
        },
        shot_id: {
          type: 'string',
          description: 'Storyboard shot ID for add.',
        },
        page: {
          type: 'string',
          description: 'Whiteboard page ID for add.',
        },
        quote: {
          type: 'string',
          description: 'Optional quoted snippet for document add.',
        },
        x: {
          type: 'number',
          description: 'Optional X coordinate in pixels for artboard or whiteboard add.',
        },
        y: {
          type: 'number',
          description: 'Optional Y coordinate in pixels for artboard or whiteboard add.',
        },
        text: {
          type: 'string',
          description: 'Comment, reply, answer, note, or verdict text.',
        },
        clear: {
          type: 'boolean',
          description: 'Clear an existing choice or answer (for choose/answer).',
        },
        withdraw: {
          type: 'boolean',
          description: 'Withdraw a submission (for submit).',
        },
      },
      required: ['action', 'artifact'],
      additionalProperties: false,
    },
    nestable: true,
    parallel: false,
    presentation: TOOL_PRESENTATIONS.ArtideckFeedback,
  },
];

const ARTIFACT_TYPE_SET = new Set(ARTIFACT_TYPES);

function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function normalizeArtifactLocator(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const schemeMatch = /^artideck:\/\/(?:artifact\/)?([a-z0-9_-]+)\/([^/?#]+)/i.exec(trimmed);
  if (schemeMatch) {
    const type = schemeMatch[1].toLowerCase();
    const id = safeDecode(schemeMatch[2]);
    if (ARTIFACT_TYPE_SET.has(type) && id) {
      return type + '/' + id;
    }
  }

  if (/^https?:\/\//i.test(trimmed)) {
    const pathPart = trimmed.replace(/^https?:\/\/[^/?#]+/i, '').split(/[?#]/)[0];
    const segments = pathPart.split('/').filter(Boolean);
    for (let i = 0; i < segments.length - 1; i++) {
      const candidateType = segments[i].toLowerCase();
      if (ARTIFACT_TYPE_SET.has(candidateType)) {
        const id = safeDecode(segments[i + 1]);
        if (id) return candidateType + '/' + id;
      }
    }
    return '';
  }

  const parts = trimmed.replace(/^\/+/, '').split('/').filter(Boolean);
  if (parts.length === 2 && ARTIFACT_TYPE_SET.has(parts[0].toLowerCase())) {
    return parts[0].toLowerCase() + '/' + parts[1];
  }
  return '';
}

export function splitArtifactLocator(locator) {
  const normalized = normalizeArtifactLocator(locator);
  if (!normalized) return null;
  const slash = normalized.indexOf('/');
  return {
    locator: normalized,
    type: normalized.slice(0, slash),
    id: normalized.slice(slash + 1),
  };
}

export function canonicalArtideckUri(locatorOrUrl) {
  const normalized = normalizeArtifactLocator(locatorOrUrl);
  if (!normalized) return '';
  const parts = splitArtifactLocator(normalized);
  return 'artideck://artifact/' + parts.type + '/' + encodeURIComponent(parts.id);
}

export function resolveCliCandidates(config = {}) {
  const cliPath = typeof config.cliPath === 'string' ? config.cliPath.trim() : '';
  if (cliPath.length > 0) {
    if (/\.(mjs|cjs|js)$/i.test(cliPath)) {
      return [{ command: 'node', args: [cliPath], label: 'node ' + cliPath }];
    }
    return [{ command: cliPath, args: [], label: cliPath }];
  }

  const candidates = [
    { command: 'adeck', args: [], label: 'adeck' },
    { command: 'artideck', args: [], label: 'artideck' },
  ];

  if (config.useNpxFallback !== false) {
    const pkg =
      typeof config.cliPackage === 'string' && config.cliPackage.trim().length > 0
        ? config.cliPackage.trim()
        : 'artideck';
    candidates.push({ command: 'npx', args: ['-y', pkg], label: 'npx -y ' + pkg });
  }

  return candidates;
}

function formatDiscipline(discipline) {
  if (typeof discipline === 'string') {
    return discipline
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .join(',');
  }
  if (Array.isArray(discipline)) {
    return discipline
      .filter((s) => typeof s === 'string' && s.trim().length > 0)
      .map((s) => s.trim())
      .join(',');
  }
  return '';
}

function appendCommonTail(argv, projectDir, extraArgs) {
  if (typeof projectDir === 'string' && projectDir.trim().length > 0) {
    argv.push('--project-dir', projectDir.trim());
  }
  if (Array.isArray(extraArgs)) {
    for (const arg of extraArgs) {
      if (typeof arg === 'string' && arg.length > 0) {
        argv.push(arg);
      }
    }
  }
  argv.push('--format', 'json');
}

export function buildArtideckCommand(args = {}, options = {}) {
  const action = typeof args.action === 'string' ? args.action.trim() : '';
  const projectDir =
    (typeof args.project_dir === 'string' && args.project_dir.trim()) ||
    (typeof options.projectDir === 'string' && options.projectDir.trim()) ||
    '';
  const extraArgs = Array.isArray(options.extraArgs) ? options.extraArgs : [];
  const port =
    typeof options.port === 'number' && Number.isInteger(options.port) && options.port > 0
      ? options.port
      : 0;
  const locator = typeof args.artifact === 'string' ? normalizeArtifactLocator(args.artifact) : '';

  if (!action) {
    throw new Error('Artideck requires an "action" parameter.');
  }

  if (action === 'start' || action === 'open') {
    const argv = ['start', '--background', '--no-open'];
    if (action === 'open' && !locator) {
      throw new Error('Artideck action="open" requires a valid "artifact" (<type>/<slug>).');
    }
    if (locator) {
      argv.push('--artifact', locator);
    } else if (typeof args.artifact === 'string' && args.artifact.trim().length > 0) {
      throw new Error('Invalid artifact locator "' + args.artifact + '". Expected <type>/<slug>.');
    }
    if (typeof args.purpose === 'string' && args.purpose.trim()) {
      argv.push('--purpose', args.purpose.trim());
    }
    const disc = formatDiscipline(args.discipline);
    if (disc) {
      argv.push('--discipline', disc);
    }
    if (port > 0) {
      argv.push('--port', String(port));
    }
    appendCommonTail(argv, projectDir, extraArgs);
    return { argv, stdin: null, projectDir, locator, expectsOpen: args.open_in_stage !== false };
  }

  if (action === 'list') {
    const argv = ['get'];
    appendCommonTail(argv, projectDir, extraArgs);
    return { argv, stdin: null, projectDir, locator: '' };
  }

  if (action === 'get') {
    const argv = ['get'];
    const target = typeof args.target === 'string' ? args.target.trim() : '';
    if (locator) {
      argv.push('--artifact', locator);
      if (args.detail) argv.push('--detail');
      if (args.source) argv.push('--source');
      appendCommonTail(argv, projectDir, extraArgs);
    } else if (target) {
      argv.push(target);
      if (args.source) argv.push('--source');
      appendCommonTail(argv, projectDir, extraArgs);
    } else {
      throw new Error('Artideck action="get" requires "artifact" (<type>/<slug>) or cloud "target".');
    }
    return { argv, stdin: null, projectDir, locator };
  }

  if (action === 'check') {
    if (!locator) {
      throw new Error('Artideck action="check" requires a valid "artifact" (<type>/<slug>).');
    }
    const argv = ['check', '--artifact', locator];
    if (typeof args.page === 'string' && args.page.trim()) {
      argv.push('--page', args.page.trim());
    }
    if (typeof args.timeout === 'number' && Number.isFinite(args.timeout) && args.timeout > 0) {
      argv.push('--timeout', String(Math.floor(args.timeout)));
    }
    appendCommonTail(argv, projectDir, extraArgs);
    return { argv, stdin: null, projectDir, locator };
  }

  if (action === 'canvas_patch') {
    if (!locator || !locator.startsWith('artboard/')) {
      throw new Error('Artideck action="canvas_patch" requires an artboard locator (artboard/<slug>).');
    }
    if (!args.patch || typeof args.patch !== 'object' || Array.isArray(args.patch)) {
      throw new Error('Artideck action="canvas_patch" requires a JSON object "patch".');
    }
    const argv = ['canvas', 'patch', '--artifact', locator];
    appendCommonTail(argv, projectDir, extraArgs);
    return { argv, stdin: JSON.stringify(args.patch), projectDir, locator };
  }

  if (action === 'scene') {
    if (!locator || !locator.startsWith('whiteboard/')) {
      throw new Error('Artideck action="scene" requires a whiteboard locator (whiteboard/<slug>).');
    }
    const argv = ['scene', '--artifact', locator];
    if (typeof args.page === 'string' && args.page.trim()) {
      argv.push('--page', args.page.trim());
    }
    if (typeof args.frame === 'string' && args.frame.trim()) {
      argv.push('--frame', args.frame.trim());
    }
    if (args.detail) {
      argv.push('--detail');
    }
    appendCommonTail(argv, projectDir, extraArgs);
    return { argv, stdin: null, projectDir, locator };
  }

  if (action === 'changes') {
    if (!locator) {
      throw new Error('Artideck action="changes" requires a valid "artifact" (<type>/<slug>).');
    }
    const receipt = typeof args.receipt === 'string' ? args.receipt.trim() : '';
    const argv = receipt
      ? ['changes', 'ack', '--artifact', locator, '--receipt', receipt]
      : ['changes', '--artifact', locator];
    if (!receipt) {
      if (args.all) argv.push('--all');
      if (args.detail) argv.push('--detail');
    }
    appendCommonTail(argv, projectDir, extraArgs);
    return { argv, stdin: null, projectDir, locator };
  }

  if (action === 'tags') {
    const argv = ['tags'];
    if (args.untagged) {
      argv.push('--untagged');
    } else if (locator) {
      argv.push('--artifact', locator);
      if (typeof args.purpose === 'string' && args.purpose.trim()) {
        argv.push('--purpose', args.purpose.trim());
      }
      const disc = formatDiscipline(args.discipline);
      if (disc) {
        argv.push('--discipline', disc);
      }
    }
    appendCommonTail(argv, projectDir, extraArgs);
    return { argv, stdin: null, projectDir, locator };
  }

  if (action === 'publish') {
    const argv = ['publish'];
    if (args.list_cloud) {
      argv.push('--list');
      if (locator) argv.push('--artifact', locator);
    } else if (typeof args.target === 'string' && args.target.trim() && args.unpublish) {
      argv.push('--delete', args.target.trim());
    } else {
      if (!locator) {
        throw new Error('Artideck action="publish" requires "artifact" (<type>/<slug>) or list_cloud=true.');
      }
      argv.push('--artifact', locator);
      if (args.unpublish) {
        argv.push('--unpublish');
      } else if (args.visibility === 'public') {
        argv.push('--public');
      } else if (args.visibility === 'private') {
        argv.push('--private');
      } else if (args.visibility === 'key') {
        argv.push('--key');
      }
    }
    appendCommonTail(argv, projectDir, extraArgs);
    return { argv, stdin: null, projectDir, locator };
  }

  if (action === 'stop') {
    const argv = ['stop'];
    appendCommonTail(argv, projectDir, extraArgs);
    return { argv, stdin: null, projectDir, locator: '' };
  }

  throw new Error('Unsupported Artideck action: ' + action);
}

export function buildFeedbackCommand(args = {}, options = {}) {
  const action = typeof args.action === 'string' ? args.action.trim() : '';
  const locator = typeof args.artifact === 'string' ? normalizeArtifactLocator(args.artifact) : '';
  const projectDir =
    (typeof args.project_dir === 'string' && args.project_dir.trim()) ||
    (typeof options.projectDir === 'string' && options.projectDir.trim()) ||
    '';
  const extraArgs = Array.isArray(options.extraArgs) ? options.extraArgs : [];

  if (!action) {
    throw new Error('ArtideckFeedback requires an "action" parameter.');
  }
  if (!locator) {
    throw new Error('ArtideckFeedback requires a valid "artifact" (<type>/<slug>).');
  }

  const argv = ['comment', action, '--artifact', locator];
  let stdin = null;

  if (action === 'list') {
    if (typeof args.section === 'string' && args.section.trim()) {
      argv.push('--section', args.section.trim());
    } else if (typeof args.sections === 'string' && args.sections.trim()) {
      argv.push('--sections', args.sections.trim());
    } else if (!locator.startsWith('verify/')) {
      argv.push('--sections', 'all');
    }
    if (args.detail) argv.push('--detail');
    if (args.all) argv.push('--all');
    if (typeof args.cursor === 'string' && args.cursor.trim()) {
      argv.push('--cursor', args.cursor.trim());
    }
    if (typeof args.limit === 'number' && Number.isFinite(args.limit) && args.limit > 0) {
      argv.push('--limit', String(Math.floor(args.limit)));
    }
  } else if (action === 'read') {
    if (typeof args.thread_id !== 'string' || !args.thread_id.trim()) {
      throw new Error('ArtideckFeedback action="read" requires "thread_id".');
    }
    argv.push('--thread', args.thread_id.trim());
    if (typeof args.snapshot === 'string' && args.snapshot.trim()) {
      argv.push('--snapshot', args.snapshot.trim());
    }
  } else if (action === 'reply') {
    if (typeof args.thread_id !== 'string' || !args.thread_id.trim()) {
      throw new Error('ArtideckFeedback action="reply" requires "thread_id".');
    }
    if (typeof args.text !== 'string' || !args.text.trim()) {
      throw new Error('ArtideckFeedback action="reply" requires non-empty "text".');
    }
    argv.push('--thread', args.thread_id.trim(), '--text', args.text);
  } else if (action === 'resolve') {
    if (typeof args.thread_id !== 'string' || !args.thread_id.trim()) {
      throw new Error('ArtideckFeedback action="resolve" requires "thread_id".');
    }
    argv.push('--thread', args.thread_id.trim());
  } else if (action === 'ack' || action === 'deliver') {
    if (typeof args.receipt !== 'string' || !args.receipt.trim()) {
      throw new Error('ArtideckFeedback action="' + action + '" requires "receipt".');
    }
    argv.push('--receipt', args.receipt.trim());
  } else if (action === 'add') {
    if (typeof args.block_id === 'string' && args.block_id.trim()) {
      argv.push('--block', args.block_id.trim());
    }
    if (typeof args.board === 'string' && args.board.trim()) {
      argv.push('--board', args.board.trim());
    }
    if (typeof args.element_id === 'string' && args.element_id.trim()) {
      argv.push('--element', args.element_id.trim());
    }
    if (typeof args.slide_id === 'string' && args.slide_id.trim()) {
      argv.push('--slide', args.slide_id.trim());
    }
    if (typeof args.shot_id === 'string' && args.shot_id.trim()) {
      argv.push('--shot', args.shot_id.trim());
    }
    if (typeof args.page === 'string' && args.page.trim()) {
      argv.push('--page', args.page.trim());
    }
    if (typeof args.quote === 'string' && args.quote.trim()) {
      argv.push('--quote', args.quote);
    }
    if (typeof args.x === 'number' && Number.isFinite(args.x)) {
      argv.push('--x', String(args.x));
    }
    if (typeof args.y === 'number' && Number.isFinite(args.y)) {
      argv.push('--y', String(args.y));
    }
    if (typeof args.text === 'string' && args.text.trim()) {
      argv.push('--text', args.text);
    } else {
      throw new Error('ArtideckFeedback action="add" requires non-empty "text".');
    }
  } else if (action === 'answer') {
    if (typeof args.ask_id !== 'string' || !args.ask_id.trim()) {
      throw new Error('ArtideckFeedback action="answer" requires "ask_id".');
    }
    argv.push('--ask', args.ask_id.trim());
    if (args.clear) {
      argv.push('--clear');
    } else {
      const choices = Array.isArray(args.choice)
        ? args.choice.filter((v) => typeof v === 'string' && v.trim())
        : typeof args.choice === 'string' && args.choice.trim()
          ? [args.choice.trim()]
          : [];
      for (const c of choices) {
        argv.push('--choice', c);
      }
      if (typeof args.text === 'string' && args.text.trim()) {
        argv.push('--text', args.text);
      }
      if (choices.length === 0 && (!args.text || !args.text.trim())) {
        throw new Error('ArtideckFeedback action="answer" requires "choice", "text", or clear=true.');
      }
    }
  } else if (action === 'note') {
    if (typeof args.ask_id !== 'string' || !args.ask_id.trim()) {
      throw new Error('ArtideckFeedback action="note" requires "ask_id".');
    }
    argv.push('--ask', args.ask_id.trim());
    if (typeof args.text === 'string' && args.text.trim()) {
      argv.push('--text', args.text);
    }
  } else if (action === 'choose') {
    if (typeof args.group_id !== 'string' || !args.group_id.trim()) {
      throw new Error('ArtideckFeedback action="choose" requires "group_id".');
    }
    argv.push('--group', args.group_id.trim());
    if (args.clear) {
      argv.push('--clear');
    } else {
      const boards = Array.isArray(args.board)
        ? args.board.filter((v) => typeof v === 'string' && v.trim()).join(',')
        : typeof args.board === 'string'
          ? args.board.trim()
          : '';
      if (!boards) {
        throw new Error('ArtideckFeedback action="choose" requires "board" or clear=true.');
      }
      argv.push('--board', boards);
    }
  } else if (action === 'submit') {
    if (typeof args.round_id === 'string' && args.round_id.trim()) {
      argv.push('--round', args.round_id.trim());
    }
    if (args.withdraw) {
      argv.push('--withdraw');
    }
  } else if (action === 'pass' || action === 'reject') {
    if (action === 'pass' && args.all) {
      argv.push('--all');
    } else if (typeof args.claim_id === 'string' && args.claim_id.trim()) {
      argv.push('--claim', args.claim_id.trim());
    } else if (typeof args.group_id === 'string' && args.group_id.trim()) {
      argv.push('--group', args.group_id.trim());
    } else {
      throw new Error(
        'ArtideckFeedback action="' + action + '" requires "group_id", "claim_id", or all=true (for pass).',
      );
    }
    if (typeof args.text === 'string' && args.text.trim()) {
      argv.push('--text', args.text);
    }
  } else if (action === 'waive') {
    if (typeof args.gap_id !== 'string' || !args.gap_id.trim()) {
      throw new Error('ArtideckFeedback action="waive" requires "gap_id".');
    }
    argv.push('--gap', args.gap_id.trim());
    if (typeof args.text === 'string' && args.text.trim()) {
      argv.push('--text', args.text);
    }
  } else {
    throw new Error('Unsupported ArtideckFeedback action: ' + action);
  }

  appendCommonTail(argv, projectDir, extraArgs);
  return { argv, stdin, projectDir, locator };
}

export function parseCliEnvelope(stdout, stderr, exitCode) {
  const rawOut = typeof stdout === 'string' ? stdout : '';
  const rawErr = typeof stderr === 'string' ? stderr : '';
  const trimmed = rawOut.trim();

  let parsed = null;
  if (trimmed.length > 0) {
    try {
      const direct = JSON.parse(trimmed);
      if (direct && typeof direct === 'object') {
        parsed = direct;
      }
    } catch {
      const lines = trimmed.split(/\r?\n/);
      for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i].trim();
        if (!line.startsWith('{') || !line.endsWith('}')) continue;
        try {
          const candidate = JSON.parse(line);
          if (candidate && typeof candidate === 'object') {
            parsed = candidate;
            if (candidate.schema === 'ryugi.cli/v1' || typeof candidate.outcome === 'string') {
              break;
            }
          }
        } catch {
          // continue scanning
        }
      }
      if (!parsed) {
        const first = trimmed.indexOf('{');
        const last = trimmed.lastIndexOf('}');
        if (first >= 0 && last > first) {
          try {
            const candidate = JSON.parse(trimmed.slice(first, last + 1));
            if (candidate && typeof candidate === 'object') {
              parsed = candidate;
            }
          } catch {
            // unparseable
          }
        }
      }
    }
  }

  if (parsed) {
    const outcome = typeof parsed.outcome === 'string' ? parsed.outcome : exitCode === 0 ? 'success' : 'error';
    const isError = outcome === 'error' || (exitCode !== 0 && outcome !== 'attention' && outcome !== 'success');
    const errorMessage = isError ? formatEnvelopeError(parsed, rawErr, exitCode) : null;
    return {
      ok: !isError,
      outcome,
      envelope: parsed,
      errorMessage,
    };
  }

  const fallbackMsg =
    rawErr.trim() ||
    trimmed.slice(0, 600) ||
    'Artideck CLI exited with code ' + String(exitCode);
  return {
    ok: false,
    outcome: 'error',
    envelope: null,
    errorMessage: fallbackMsg,
  };
}

function formatEnvelopeError(envelope, rawErr, exitCode) {
  const err = envelope && envelope.error;
  if (typeof err === 'string' && err.trim()) return err.trim();
  if (err && typeof err === 'object') {
    const parts = [];
    if (typeof err.code === 'string' && err.code) parts.push(err.code);
    if (typeof err.message === 'string' && err.message) parts.push(err.message);
    if (typeof err.detail === 'string' && err.detail) parts.push(err.detail);
    if (parts.length > 0) return parts.join(': ');
  }
  if (typeof envelope.message === 'string' && envelope.message.trim()) {
    return envelope.message.trim();
  }
  return rawErr.trim() || 'Artideck CLI failed (exit ' + String(exitCode) + ')';
}

export function extractArtifactUrl(envelope) {
  const data = envelope && envelope.data && typeof envelope.data === 'object' ? envelope.data : null;
  if (!data) return null;
  for (const key of ['url', 'localUrl', 'local_url', 'viewUrl']) {
    if (typeof data[key] === 'string' && /^https?:\/\//i.test(data[key])) {
      return data[key];
    }
  }
  if (data.artifact && typeof data.artifact === 'object') {
    for (const key of ['url', 'localUrl']) {
      if (typeof data.artifact[key] === 'string' && /^https?:\/\//i.test(data.artifact[key])) {
        return data.artifact[key];
      }
    }
  }
  return null;
}

export function extractServerInfo(envelope) {
  const data = envelope && envelope.data && typeof envelope.data === 'object' ? envelope.data : null;
  if (!data) return null;
  const info = {};
  if (typeof data.serverVersion === 'string') info.version = data.serverVersion;
  else if (typeof data.cliVersion === 'string') info.version = data.cliVersion;
  else if (data.server && typeof data.server.version === 'string') info.version = data.server.version;

  if (typeof data.status === 'string') {
    info.running = data.status === 'running';
  } else if (data.server && typeof data.server.status === 'string') {
    info.running = data.server.status === 'running';
  }

  const url = extractArtifactUrl(envelope);
  if (url) {
    info.url = url;
    const originMatch = /^(https?:\/\/[^/?#]+)/i.exec(url);
    if (originMatch) {
      info.baseUrl = originMatch[1];
    }
  }
  if (typeof data.localUrl === 'string' && /^https?:\/\//i.test(data.localUrl)) {
    info.localUrl = data.localUrl;
    const originMatch = /^(https?:\/\/[^/?#]+)/i.exec(data.localUrl);
    if (originMatch && !info.baseUrl) {
      info.baseUrl = originMatch[1];
    }
  }
  if (typeof data.project === 'string' && data.project) {
    info.project = data.project;
  }
  return Object.keys(info).length > 0 ? info : null;
}

export function normalizeArtifactList(envelope, serverBaseUrl = '') {
  const data = envelope && envelope.data && typeof envelope.data === 'object' ? envelope.data : null;
  if (!data) return [];
  const rawItems = Array.isArray(data.items)
    ? data.items
    : Array.isArray(data.artifacts)
      ? data.artifacts
      : [];
  const base = typeof serverBaseUrl === 'string' ? serverBaseUrl.replace(/\/+$/, '') : '';
  const out = [];
  for (const item of rawItems) {
    if (!item || typeof item !== 'object') continue;
    const rawType = typeof item.type === 'string' ? item.type.toLowerCase() : '';
    const rawId = typeof item.id === 'string' ? item.id : typeof item.slug === 'string' ? item.slug : '';
    const locator =
      normalizeArtifactLocator(item.artifact || item.locator || (rawType && rawId ? rawType + '/' + rawId : '')) ||
      '';
    if (!locator) continue;
    const parts = splitArtifactLocator(locator);
    const title =
      (typeof item.title === 'string' && item.title.trim()) ||
      (typeof item.name === 'string' && item.name.trim()) ||
      parts.id;
    let url = '';
    if (typeof item.url === 'string' && /^https?:\/\//i.test(item.url)) {
      url = item.url;
    } else if (typeof item.localUrl === 'string' && /^https?:\/\//i.test(item.localUrl)) {
      url = item.localUrl;
    } else if (typeof item.path === 'string' && base) {
      url = base + (item.path.startsWith('/') ? item.path : '/' + item.path);
    }
    const disciplines = Array.isArray(item.disciplines)
      ? item.disciplines.filter((v) => typeof v === 'string')
      : Array.isArray(item.discipline)
        ? item.discipline.filter((v) => typeof v === 'string')
        : [];
    const unreadCount =
      typeof item.unreadCount === 'number'
        ? item.unreadCount
        : typeof item.unread === 'number'
          ? item.unread
          : typeof item.unreadComments === 'number'
            ? item.unreadComments
            : 0;
    out.push({
      locator,
      uri: canonicalArtideckUri(locator),
      type: parts.type,
      id: parts.id,
      title,
      url,
      purpose: typeof item.purpose === 'string' ? item.purpose : '',
      disciplines,
      updatedAt:
        typeof item.updatedAt === 'string'
          ? item.updatedAt
          : typeof item.modifiedAt === 'string'
            ? item.modifiedAt
            : '',
      unreadCount,
      status: typeof item.status === 'string' ? item.status : '',
    });
  }
  return out;
}

export function extractRenderImages(envelope) {
  const data = envelope && envelope.data && typeof envelope.data === 'object' ? envelope.data : null;
  if (!data) return [];
  const results = [];
  const seen = new Set();

  const pushPath = (p) => {
    if (typeof p !== 'string') return;
    const trimmed = p.trim();
    if (!trimmed || seen.has(trimmed)) return;
    if (trimmed.startsWith('data:image/')) {
      const m = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(trimmed);
      if (m && SUPPORTED_IMAGE_MIMES.has(m[1].toLowerCase())) {
        seen.add(trimmed);
        results.push({
          kind: 'inline',
          mimeType: m[1].toLowerCase(),
          data: m[2].replace(/\s+/g, ''),
        });
      }
      return;
    }
    const mime = mimeForImagePath(trimmed);
    if (mime && !/^https?:\/\//i.test(trimmed)) {
      seen.add(trimmed);
      results.push({ kind: 'file', path: trimmed, mimeType: mime });
    }
  };

  for (const key of ['renderPath', 'render_path', 'imagePath', 'image_path', 'screenshotPath', 'imageDataUrl']) {
    pushPath(data[key]);
  }
  if (data.render && typeof data.render === 'object') {
    for (const key of ['path', 'file', 'filePath', 'imagePath', 'dataUrl']) {
      pushPath(data.render[key]);
    }
  }
  if (data.image && typeof data.image === 'object') {
    for (const key of ['path', 'file', 'dataUrl']) {
      pushPath(data.image[key]);
    }
  }
  if (Array.isArray(data.pages)) {
    for (const page of data.pages) {
      if (!page || typeof page !== 'object') continue;
      pushPath(page.renderPath || page.imagePath || (page.render && page.render.path));
    }
  }
  return results.slice(0, 4);
}

function asArray(v) {
  return Array.isArray(v) ? v : [];
}

function pickSectionItems(data, name) {
  if (data.sections && typeof data.sections === 'object' && data.sections[name]) {
    const sec = data.sections[name];
    if (Array.isArray(sec)) return sec;
    if (Array.isArray(sec.items)) return sec.items;
  }
  if (Array.isArray(data[name])) return data[name];
  if (data[name] && Array.isArray(data[name].items)) return data[name].items;
  if (data.section === name && Array.isArray(data.items)) return data.items;
  return [];
}

function clipText(value, max = 140) {
  if (typeof value !== 'string') return '';
  const flat = value.replace(/\s+/g, ' ').trim();
  return flat.length > max ? flat.slice(0, max - 1) + '…' : flat;
}

export function extractFeedbackSnapshot(artifact, envelope) {
  const data = envelope && envelope.data && typeof envelope.data === 'object' ? envelope.data : null;
  if (!data) return { artifact, items: [], receipt: null };

  const items = [];
  const receipt =
    (data.sections &&
      data.sections.threads &&
      typeof data.sections.threads.receipt === 'string' &&
      data.sections.threads.receipt) ||
    (typeof data.receipt === 'string' ? data.receipt : null);

  for (const t of pickSectionItems(data, 'threads')) {
    if (!t || typeof t !== 'object') continue;
    const status = typeof t.status === 'string' ? t.status.toLowerCase() : 'open';
    if (status === 'resolved' || status === 'closed') continue;
    const id = String(t.id || t.threadId || '');
    const unread =
      typeof t.unreadCount === 'number'
        ? t.unreadCount
        : typeof t.unread === 'number'
          ? t.unread
          : t.unread === true
            ? 1
            : 0;
    const msgCount =
      typeof t.messageCount === 'number'
        ? t.messageCount
        : Array.isArray(t.messages)
          ? t.messages.length
          : 0;
    const lastUpdated = String(t.updatedAt || t.lastMessageAt || t.lastMessageId || msgCount || unread);
    const hasExplicitReadZero =
      (typeof t.unreadCount === 'number' && t.unreadCount === 0) ||
      (typeof t.unread === 'number' && t.unread === 0) ||
      t.unread === false;
    if (hasExplicitReadZero) continue;

    const preview = clipText(
      t.preview ||
        t.lastMessage ||
        t.text ||
        (Array.isArray(t.messages) && t.messages.length > 0
          ? t.messages[t.messages.length - 1].text || t.messages[t.messages.length - 1].body
          : ''),
    );
    const anchor = clipText(t.anchorLabel || t.block || t.board || t.target || '', 48);
    items.push({
      kind: 'thread',
      id,
      dedupKey: 'thread:' + id + ':' + lastUpdated + ':' + unread,
      summary:
        'Thread ' +
        (id || '(new)') +
        (anchor ? ' [' + anchor + ']' : '') +
        (preview ? ': ' + preview : ' (' + (unread || 1) + ' unread)'),
    });
  }

  for (const a of pickSectionItems(data, 'asks')) {
    if (!a || typeof a !== 'object') continue;
    const id = String(a.id || a.askId || a.questionId || '');
    const status =
      typeof a.state === 'string'
        ? a.state.toLowerCase()
        : typeof a.status === 'string'
          ? a.status.toLowerCase()
          : '';
    const hasAnswer =
      status === 'answered' ||
      status === 'submitted' ||
      (Array.isArray(a.choices) && a.choices.length > 0) ||
      (typeof a.answer === 'string' && a.answer.trim().length > 0) ||
      (typeof a.text === 'string' && a.text.trim().length > 0 && status !== 'open' && status !== 'pending');
    if (!hasAnswer || status === 'settled' || status === 'noted') continue;
    const answerStr = clipText(
      (Array.isArray(a.choices) && a.choices.length > 0 ? a.choices.join(', ') : '') ||
        a.answer ||
        a.note ||
        a.text ||
        '',
    );
    const rev = String(a.updatedAt || a.submittedAt || status + ':' + answerStr);
    items.push({
      kind: 'ask',
      id,
      dedupKey: 'ask:' + id + ':' + rev,
      summary: 'Question ' + (id || '') + (answerStr ? ' answered: ' + answerStr : ' (' + status + ')'),
    });
  }

  for (const g of pickSectionItems(data, 'groups')) {
    if (!g || typeof g !== 'object') continue;
    const id = String(g.id || g.groupId || '');
    const chosen = asArray(g.chosen || g.selected || g.boards || (g.choice ? [g.choice] : [])).filter(
      (v) => typeof v === 'string' && v.length > 0,
    );
    const verdict = typeof g.verdict === 'string' ? g.verdict.toLowerCase() : '';
    const status =
      typeof g.state === 'string'
        ? g.state.toLowerCase()
        : typeof g.status === 'string'
          ? g.status.toLowerCase()
          : '';
    if (chosen.length === 0 && !verdict && status !== 'submitted' && status !== 'decided') {
      continue;
    }
    const rev = String(g.updatedAt || g.submittedAt || chosen.join(',') + ':' + verdict + ':' + status);
    const detail = verdict
      ? 'verdict=' + verdict
      : chosen.length > 0
        ? 'chosen=' + chosen.join(', ')
        : status;
    items.push({
      kind: 'group',
      id,
      dedupKey: 'group:' + id + ':' + rev,
      summary: 'Group ' + (g.title || id) + ': ' + detail,
    });
  }

  for (const r of pickSectionItems(data, 'rounds')) {
    if (!r || typeof r !== 'object') continue;
    const id = String(r.id || r.roundId || '');
    const status =
      typeof r.state === 'string'
        ? r.state.toLowerCase()
        : typeof r.status === 'string'
          ? r.status.toLowerCase()
          : '';
    if (status !== 'submitted' && status !== 'completed' && status !== 'decided') continue;
    const rev = String(r.submittedAt || r.updatedAt || status);
    items.push({
      kind: 'round',
      id,
      dedupKey: 'round:' + id + ':' + rev,
      summary: 'Round ' + (id || '') + ' ' + status,
    });
  }

  for (const c of asArray(data.claims)) {
    if (!c || typeof c !== 'object') continue;
    const verdict =
      typeof c.verdict === 'string'
        ? c.verdict.toLowerCase()
        : typeof c.status === 'string'
          ? c.status.toLowerCase()
          : '';
    if (
      verdict !== 'pass' &&
      verdict !== 'passed' &&
      verdict !== 'reject' &&
      verdict !== 'rejected' &&
      verdict !== 'waived'
    ) {
      continue;
    }
    const id = String(c.id || c.claimId || '');
    const note = clipText(c.note || c.reason || c.text || '');
    const rev = String(c.updatedAt || verdict + ':' + note);
    items.push({
      kind: 'claim',
      id,
      dedupKey: 'claim:' + id + ':' + rev,
      summary: 'Verify claim ' + (id || '') + ': ' + verdict + (note ? ' — ' + note : ''),
    });
  }

  return { artifact, items, receipt };
}

export function buildFeedbackWakeMessage({ artifact, url, items, manual }) {
  const lines = [
    manual
      ? '[Artideck] User synced feedback on ' + artifact + (url ? ' (' + url + ')' : '') + ':'
      : '[Artideck] New user feedback on ' + artifact + (url ? ' (' + url + ')' : '') + ':',
  ];
  for (const item of items.slice(0, 8)) {
    lines.push('- ' + item.summary);
  }
  if (items.length > 8) {
    lines.push('- ...and ' + String(items.length - 8) + ' more item(s).');
  }
  lines.push(
    'Call ArtideckFeedback { action: "list", artifact: "' +
      artifact +
      '", sections: "all", detail: true } to receive complete feedback evidence and respond.',
  );
  return lines.join('\n');
}

export function unwrapOperationReply(reply) {
  if (!reply || typeof reply !== 'object') {
    return { ok: false, cancelled: false, message: 'empty operation reply' };
  }
  const receipt = reply.receipt;
  if (!receipt || typeof receipt !== 'object') {
    return { ok: false, cancelled: false, message: 'missing operation receipt' };
  }
  if (receipt.kind === 'recorded') {
    const outcome = receipt.outcome;
    if (!outcome || typeof outcome !== 'object') {
      return { ok: false, cancelled: false, message: 'missing recorded outcome' };
    }
    if (outcome.kind === 'returned') {
      const result = outcome.result;
      if (result && result.kind === 'success') {
        return { ok: true, cancelled: false, value: result.value };
      }
      if (result && result.kind === 'failure') {
        return {
          ok: false,
          cancelled: false,
          message:
            typeof result.diagnostic === 'string' && result.diagnostic.length > 0
              ? result.diagnostic
              : 'operation failed',
        };
      }
    }
    if (outcome.kind === 'not_executed') {
      return { ok: false, cancelled: true, message: 'operation was not executed' };
    }
    if (outcome.kind === 'unknown') {
      return {
        ok: false,
        cancelled: false,
        message:
          typeof outcome.diagnostic === 'string' && outcome.diagnostic.length > 0
            ? outcome.diagnostic
            : 'operation outcome unknown',
      };
    }
    return { ok: false, cancelled: false, message: 'operation outcome: ' + String(outcome.kind) };
  }
  if (receipt.kind === 'unavailable') {
    return {
      ok: false,
      cancelled: false,
      message:
        typeof receipt.diagnostic === 'string' && receipt.diagnostic.length > 0
          ? receipt.diagnostic
          : 'operation unavailable',
    };
  }
  return { ok: false, cancelled: false, message: 'receipt kind: ' + String(receipt.kind) };
}

export function mapSendResultToWakeStatus(outcome) {
  if (!outcome || !outcome.ok) {
    const msg = outcome && typeof outcome.message === 'string' ? outcome.message : 'delivery failed';
    return { status: 'failed', error: msg };
  }
  const val = outcome.value;
  if (val && typeof val === 'object' && val.kind === 'rejected') {
    return {
      status: 'failed',
      error: typeof val.reason === 'string' ? val.reason : 'sessionSend rejected',
    };
  }
  return { status: 'delivered' };
}

export function deriveEmbedUrl(rawUrl, locator) {
  const url = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  const norm = normalizeArtifactLocator(locator);
  if (!url || !norm) return url;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return url;
  if (parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') return url;
  if (parsed.pathname.toLowerCase().startsWith('/embed/')) return url;
  const parts = splitArtifactLocator(norm);
  if (!parts) return url;
  return parsed.origin + '/embed/' + parts.type + '/' + encodeURIComponent(parts.id);
}
