export const PACKAGE_ID = 'community.artideck';

// Least-privilege method subsets enforced by Maka Host contract width subtyping.
export const AGENT_BRIDGE_METHODS = Object.freeze(['sessionSend']);

export const SERVER_BRIDGE_METHODS = Object.freeze([
  'wakeEvents',
  'reportWakeResult',
]);

export const SERVER_UI_METHODS = Object.freeze([
  'status',
  'listArtifacts',
  'openArtifact',
  'syncFeedback',
  'reportViewer',
  'uiEvents',
]);

export const TOOLS_CONFIGURATION_SCHEMA = {
  type: 'object',
  properties: {
    cliPath: {
      type: 'string',
      title: 'CLI Path',
      description:
        'Optional override path to the adeck / artideck executable or JS entrypoint (.mjs/.js/.cjs). Leave empty to use adeck or artideck on PATH, or fall back to npx.',
      default: '',
    },
    useNpxFallback: {
      type: 'boolean',
      title: 'Use npx fallback',
      description:
        'When CLI Path is empty and adeck/artideck is not on PATH, invoke via npx -y artideck.',
      default: true,
    },
    cliPackage: {
      type: 'string',
      title: 'npx Package',
      description: 'npm package passed to npx -y when falling back to npx.',
      default: 'artideck',
    },
    port: {
      type: 'integer',
      title: 'Server Port',
      description: 'Optional fixed local server port. Leave 0 to use Artideck defaults (27319-27321).',
      minimum: 0,
      maximum: 65535,
      default: 0,
    },
    openPolicy: {
      type: 'string',
      enum: ['auto', 'browser'],
      title: 'Open Policy',
      description:
        'auto opens artifacts inside Maka Stage when WebView is available and falls back to the system browser otherwise; browser always uses the system browser.',
      default: 'auto',
    },
    enableFeedbackWatch: {
      type: 'boolean',
      title: 'Live Feedback Watch',
      description:
        'While an Artideck Stage viewer is open on an artifact, watch for new comments, Artboard submissions, and Verify verdicts and steer them back to the Maka session.',
      default: true,
    },
    watchIntervalMs: {
      type: 'integer',
      title: 'Watch Interval (ms)',
      description: 'Polling interval while an Artideck Stage viewer is actively viewing an artifact.',
      minimum: 1500,
      maximum: 60000,
      default: 4000,
    },
    defaultProjectDir: {
      type: 'string',
      title: 'Default Project Directory',
      description: 'Optional fallback project directory when opening the library outside a session workspace.',
      default: '',
    },
    extraArgs: {
      type: 'array',
      title: 'Extra CLI Arguments',
      items: { type: 'string' },
      default: [],
    },
    env: {
      type: 'object',
      title: 'Environment Overrides',
      additionalProperties: { type: 'string' },
      default: {},
    },
  },
  additionalProperties: false,
};

export const BRIDGE_CONFIGURATION_SCHEMA = {
  type: 'object',
  properties: {},
  required: [],
  additionalProperties: false,
};

export const UI_CONFIGURATION_SCHEMA = {
  type: 'object',
  properties: {},
  required: [],
  additionalProperties: false,
};

const ANY_OBJECT = { type: 'object' };
const ANY_VALUE = {};

function serviceMethod(mode, input = ANY_OBJECT, output = ANY_VALUE) {
  return {
    mode,
    input,
    output,
    resources: {},
  };
}

export function pickServiceContract(contract, methods) {
  if (!contract || !contract.interface || contract.interface.kind !== 'service') {
    throw new Error(`Contract "${contract && contract.name}" is not a service contract.`);
  }
  if (!Array.isArray(methods) || methods.length === 0) {
    throw new Error(`pickServiceContract("${contract.name}") requires at least one method.`);
  }
  const seen = new Set();
  const entries = [];
  for (const name of methods) {
    if (seen.has(name)) {
      throw new Error(`pickServiceContract("${contract.name}") received duplicate method "${name}".`);
    }
    if (!Object.hasOwn(contract.interface.methods, name) || !contract.interface.methods[name]) {
      throw new Error(`Contract "${contract.name}" does not declare method "${name}".`);
    }
    seen.add(name);
    entries.push([name, contract.interface.methods[name]]);
  }
  return {
    ...contract,
    interface: {
      kind: 'service',
      methods: Object.fromEntries(entries),
    },
  };
}

export const SERVER_CONTRACT = {
  name: 'artideck.Server',
  version: 1,
  transport: 'remote',
  interface: {
    kind: 'service',
    methods: {
      status: serviceMethod('query', ANY_OBJECT, ANY_OBJECT),
      listArtifacts: serviceMethod('query', ANY_OBJECT, ANY_OBJECT),
      openArtifact: serviceMethod('mutation', ANY_OBJECT, ANY_OBJECT),
      syncFeedback: serviceMethod('mutation', ANY_OBJECT, ANY_OBJECT),
      reportViewer: serviceMethod('mutation', ANY_OBJECT, ANY_OBJECT),
      uiEvents: serviceMethod('subscription', ANY_OBJECT, ANY_OBJECT),
      wakeEvents: serviceMethod('subscription', ANY_OBJECT, ANY_OBJECT),
      reportWakeResult: serviceMethod('mutation', ANY_OBJECT, ANY_OBJECT),
    },
  },
};

export const SERVER_BRIDGE_CONTRACT = pickServiceContract(SERVER_CONTRACT, SERVER_BRIDGE_METHODS);
export const SERVER_UI_CONTRACT = pickServiceContract(SERVER_CONTRACT, SERVER_UI_METHODS);

export const BRIDGE_CONTRACT = {
  name: 'artideck.Bridge',
  version: 1,
  transport: 'remote',
  interface: {
    kind: 'service',
    methods: {
      status: serviceMethod('query', ANY_OBJECT, ANY_OBJECT),
    },
  },
};

// Replaced at build time with the exact contract from maka application schema.
export const TOOL_PROVIDER_CONTRACT = null;
