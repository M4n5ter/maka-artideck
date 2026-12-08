import { Text, View, colorScheme, signal, type JSX } from 'nsh';
import { Button } from 'nsh/base';

export interface UiThemeColors {
  readonly background: string;
  readonly surface: string;
  readonly raised: string;
  readonly text: string;
  readonly secondary: string;
  readonly muted: string;
  readonly accent: string;
  readonly accentHover: string;
  readonly accentText: string;
  readonly onAccent: string;
  readonly action: string;
  readonly actionHover: string;
  readonly onAction: string;
  readonly brand: string;
  readonly warning: string;
  readonly danger: string;
  readonly line: string;
  readonly lineSoft: string;
  readonly pressed: string;
  readonly sidebar: string;
  readonly success: string;
  readonly added: string;
  readonly removed: string;
  readonly scrim: string;
  readonly shadow: string;
  readonly chrome: string;
  readonly panel: string;
  readonly sheet: string;
  readonly card: string;
  readonly cardRaised: string;
  readonly floating: string;
  readonly floatingRaised: string;
}

export interface UiTheme {
  isDark(): boolean;
  readonly colors: UiThemeColors;
  radius(n: number): number;
  lineWidth(): number;
}

export interface UiToastOptions {
  readonly tone?: 'danger' | 'warning' | 'info';
  readonly title?: string;
  readonly message: string;
  readonly durationMs?: number;
}

export interface UiIconProps {
  readonly size?: number;
  readonly color?: string | (() => string);
  readonly filled?: boolean;
}

export interface UiToolkit {
  readonly theme: UiTheme;
  icon(name: string, props?: UiIconProps): JSX.Element;
  toast(input: UiToastOptions): void;
}

export interface HistoryToolLike {
  readonly call?: {
    readonly name?: string;
    readonly presentation?: string | null;
  };
  readonly result?: {
    readonly settlement?: string;
    readonly isError?: boolean;
  };
}

export interface UiToolPropsLike {
  readonly context: { readonly ui?: UiToolkit };
  readonly field: 'arguments' | 'result';
  readonly value: unknown;
  readonly sessionId: string;
  readonly through: number;
  readonly tool: HistoryToolLike;
  userScroll(): void;
}

export type ArtideckToolKind = 'artideck' | 'feedback';

export interface OpenArtideckHandler {
  (input: {
    artifact: string;
    uri?: string;
    url?: string;
    projectDir?: string;
    sessionId?: string | null;
  }): void;
}

export interface ResolvedPalette {
  readonly isDark: boolean;
  readonly bg: string;
  readonly sheet: string;
  readonly surface: string;
  readonly surfaceHover: string;
  readonly line: string;
  readonly lineSoft: string;
  readonly text: string;
  readonly secondary: string;
  readonly muted: string;
  readonly accent: string;
  readonly accentBg: string;
  readonly success: string;
  readonly warn: string;
  readonly error: string;
  readonly radius: (n: number) => number;
  readonly lineWidth: number;
}

export function resolvePalette(ui?: UiToolkit): ResolvedPalette {
  if (ui?.theme) {
    const c = ui.theme.colors;
    const dark = ui.theme.isDark();
    return {
      isDark: dark,
      bg: c.background,
      sheet: c.sheet,
      surface: c.card,
      surfaceHover: c.pressed,
      line: c.line,
      lineSoft: c.lineSoft,
      text: c.text,
      secondary: c.secondary,
      muted: c.muted,
      accent: c.accentText,
      accentBg: dark ? 'rgba(108, 188, 240, 0.14)' : 'rgba(37, 99, 235, 0.10)',
      success: c.success,
      warn: c.warning,
      error: c.danger,
      radius: (n: number) => ui.theme.radius(n),
      lineWidth: ui.theme.lineWidth(),
    };
  }
  const dark = colorScheme() !== 'light';
  return dark
    ? {
        isDark: true,
        bg: '#111418',
        sheet: '#1d2025',
        surface: '#21252b',
        surfaceHover: '#2b3037',
        line: '#eef1f51c',
        lineSoft: '#eef1f512',
        text: '#eef1f5',
        secondary: '#c3c9d1',
        muted: '#8e97a2',
        accent: '#6cbcf0',
        accentBg: 'rgba(108, 188, 240, 0.14)',
        success: '#9bd5a5',
        warn: '#e7b86b',
        error: '#f48a8a',
        radius: (n: number) => n,
        lineWidth: 1,
      }
    : {
        isDark: false,
        bg: '#ffffff',
        sheet: '#ffffff',
        surface: '#f3f5f7',
        surfaceHover: '#e9ecf0',
        line: '#12161c17',
        lineSoft: '#12161c0f',
        text: '#12161c',
        secondary: '#3d444e',
        muted: '#5f6772',
        accent: '#2563eb',
        accentBg: 'rgba(37, 99, 235, 0.10)',
        success: '#2c7a4b',
        warn: '#b45309',
        error: '#dc2626',
        radius: (n: number) => n,
        lineWidth: 1,
      };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeLocator(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const scheme = /^artideck:\/\/(?:artifact\/)?([a-z0-9_-]+)\/([^/?#]+)/i.exec(trimmed);
  if (scheme) return scheme[1].toLowerCase() + '/' + scheme[2];
  const parts = trimmed.replace(/^\/+/, '').split('/').filter(Boolean);
  if (parts.length === 2) return parts[0].toLowerCase() + '/' + parts[1];
  return trimmed;
}

function formatJsonCompact(value: unknown): string {
  try {
    const raw = JSON.stringify(value, null, 2);
    if (!raw) return '';
    return raw.length > 2000 ? raw.slice(0, 1997) + '...' : raw;
  } catch {
    return String(value ?? '');
  }
}

function unwrapToolValue(value: unknown, isError: boolean): {
  ok: boolean;
  envelope: Record<string, unknown> | null;
  errorMessage: string;
} {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed);
        return unwrapToolValue(parsed, isError);
      } catch {
        // fall through
      }
    }
    return {
      ok: !isError,
      envelope: null,
      errorMessage: isError ? trimmed || 'Artideck call failed' : '',
    };
  }

  const rec = asRecord(value);
  if (!rec) {
    return {
      ok: !isError,
      envelope: null,
      errorMessage: isError ? String(value ?? 'Artideck call failed') : '',
    };
  }

  const errObj = asRecord(rec.error);
  if (isError || rec.outcome === 'error' || errObj) {
    const msg =
      asString(errObj?.message) ||
      asString(rec.error) ||
      asString(rec.message) ||
      'Artideck command failed';
    return { ok: false, envelope: rec, errorMessage: msg };
  }
  return { ok: true, envelope: rec, errorMessage: '' };
}

function Pill(props: {
  ui?: UiToolkit;
  label: string;
  tone?: 'default' | 'accent' | 'success' | 'warn' | 'error';
}): JSX.Element {
  const pal = () => resolvePalette(props.ui);
  const fg = () => {
    const p = pal();
    if (props.tone === 'accent') return p.accent;
    if (props.tone === 'success') return p.success;
    if (props.tone === 'warn') return p.warn;
    if (props.tone === 'error') return p.error;
    return p.secondary;
  };
  const bg = () => {
    const p = pal();
    if (props.tone === 'accent') return p.accentBg;
    return p.surface;
  };
  return (
    <View
      style={{
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: pal().radius(4),
        backgroundColor: bg(),
        borderWidth: pal().lineWidth,
        borderColor: pal().lineSoft,
      }}
    >
      <Text style={{ fontSize: 11, color: fg() }}>{props.label}</Text>
    </View>
  );
}

function ErrorNotice(props: { ui?: UiToolkit; message: string }): JSX.Element {
  const pal = () => resolvePalette(props.ui);
  return (
    <View
      style={{
        paddingHorizontal: 10,
        paddingVertical: 8,
        borderRadius: pal().radius(6),
        backgroundColor: pal().surface,
        borderWidth: pal().lineWidth,
        borderColor: pal().error,
      }}
    >
      <Text style={{ fontSize: 12, color: pal().error }}>{props.message}</Text>
    </View>
  );
}

function CollapsibleJson(props: { ui?: UiToolkit; label: string; value: unknown }): JSX.Element {
  const expanded = signal(false);
  const pal = () => resolvePalette(props.ui);
  return (
    <View style={{ gap: 4 }}>
      <Button
        accessibilityLabel={props.label}
        onPress={() => expanded.set(!expanded())}
        style={{
          alignSelf: 'flex-start',
          paddingHorizontal: 6,
          paddingVertical: 2,
          borderRadius: pal().radius(4),
        }}
      >
        <Text style={{ fontSize: 11, color: pal().muted }}>
          {expanded() ? 'Hide ' + props.label : 'Show ' + props.label}
        </Text>
      </Button>
      <If when={expanded()}>
        <View
          style={{
            padding: 8,
            borderRadius: pal().radius(6),
            backgroundColor: pal().surface,
            borderWidth: pal().lineWidth,
            borderColor: pal().lineSoft,
          }}
        >
          <Text style={{ fontSize: 11, color: pal().secondary, fontFamily: 'monospace' }}>
            {formatJsonCompact(props.value)}
          </Text>
        </View>
      </If>
    </View>
  );
}

export function ArtideckToolCard(
  props: UiToolPropsLike & {
    kind: ArtideckToolKind;
    openArtifact: OpenArtideckHandler;
  },
): JSX.Element {
  const ui = props.context.ui;
  const pal = () => resolvePalette(ui);
  const isSettledOk = () =>
    props.tool.result?.settlement === 'completed' && props.tool.result?.isError !== true;

  if (props.kind === 'artideck' && props.field === 'arguments') {
    const args = asRecord(props.value);
    const action = asString(args?.action) || 'artideck';
    const artifact = normalizeLocator(asString(args?.artifact));
    const purpose = asString(args?.purpose);
    const projectDir = asString(args?.project_dir);
    if (isSettledOk() && (action === 'list' || action === 'start' || action === 'open')) {
      return <If when={false}><View /></If>;
    }
    return (
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 6,
          paddingVertical: 2,
        }}
      >
        <Pill ui={ui} label={action} tone="accent" />
        <If when={Boolean(artifact)}>
          <Text style={{ fontSize: 12, color: pal().text }}>{artifact}</Text>
        </If>
        <If when={Boolean(purpose)}>
          <Pill ui={ui} label={purpose} />
        </If>
        <If when={Boolean(artifact)}>
          <Button
            accessibilityLabel="Open artifact in Stage"
            onPress={() =>
              props.openArtifact({
                artifact,
                projectDir: projectDir || undefined,
                sessionId: props.sessionId || null,
              })
            }
            style={{
              paddingHorizontal: 8,
              paddingVertical: 2,
              borderRadius: pal().radius(5),
              backgroundColor: pal().accentBg,
            }}
          >
            <Text style={{ fontSize: 11, color: pal().accent }}>Open</Text>
          </Button>
        </If>
      </View>
    );
  }

  if (props.kind === 'artideck' && props.field === 'result') {
    const unwrapped = unwrapToolValue(props.value, props.tool.result?.isError === true);
    if (!unwrapped.ok) {
      return <ErrorNotice ui={ui} message={unwrapped.errorMessage} />;
    }
    const env = unwrapped.envelope;
    const data = asRecord(env?.data);
    const command = asString(env?.command);
    const outcome = asString(env?.outcome) || 'success';
    const url = asString(data?.url) || asString(data?.localUrl);
    const writePath = asString(data?.write);
    const items = Array.isArray(data?.items) ? data.items : null;

    // Extract locator from data.artifact or data.write (.artideck/artifacts/<type>/<slug>/...)
    const dataArtifact = asRecord(data?.artifact);
    const writeMatch = /.artideck[\/]artifacts[\/]([a-z0-9_-]+)[\/]([^\/]+)/i.exec(writePath);
    const writeLocator = writeMatch ? writeMatch[1].toLowerCase() + '/' + writeMatch[2] : '';
    let locator = normalizeLocator(
      asString(data?.artifact) ||
        (asString(dataArtifact?.type) && asString(dataArtifact?.id)
          ? asString(dataArtifact?.type) + '/' + asString(dataArtifact?.id)
          : '') ||
        writeLocator,
    );
    if (locator.startsWith('http://') || locator.startsWith('https://')) {
      locator = '';
    }

    // List result
    if (items) {
      return (
        <View style={{ gap: 6, paddingVertical: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Pill ui={ui} label={String(items.length) + ' artifact(s)'} tone="accent" />
            <If when={Boolean(asString(data?.project))}>
              <Text style={{ fontSize: 11, color: pal().muted }}>{asString(data?.project)}</Text>
            </If>
          </View>
          <View style={{ gap: 4 }}>
            {items.slice(0, 8).map((raw) => {
              const item = asRecord(raw);
              if (!item) return <View />;
              const type = asString(item.type);
              const id = asString(item.id) || asString(item.slug);
              const loc = type && id ? type + '/' + id : asString(item.artifact);
              const title = asString(item.title) || id || loc;
              const itemUrl = asString(item.url) || asString(item.localUrl);
              return (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    paddingHorizontal: 8,
                    paddingVertical: 5,
                    borderRadius: pal().radius(6),
                    backgroundColor: pal().surface,
                    borderWidth: pal().lineWidth,
                    borderColor: pal().lineSoft,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                    <If when={Boolean(type)}>
                      <Pill ui={ui} label={type} />
                    </If>
                    <Text style={{ fontSize: 12, color: pal().text , numberOfLines: 1}}>
                      {title}
                    </Text>
                  </View>
                  <If when={Boolean(loc)}>
                    <Button
                      accessibilityLabel={'Open ' + title}
                      onPress={() =>
                        props.openArtifact({
                          artifact: loc,
                          url: itemUrl || undefined,
                          sessionId: props.sessionId || null,
                        })
                      }
                      style={{
                        paddingHorizontal: 8,
                        paddingVertical: 2,
                        borderRadius: pal().radius(4),
                        backgroundColor: pal().accentBg,
                      }}
                    >
                      <Text style={{ fontSize: 11, color: pal().accent }}>Open</Text>
                    </Button>
                  </If>
                </View>
              );
            })}
          </View>
        </View>
      );
    }

    // Check / Scene / Start / General structured result
    const checkErrors = Array.isArray(data?.errors) ? data.errors.length : 0;
    const checkWarnings = Array.isArray(data?.warnings)
      ? data.warnings.length
      : Array.isArray(env?.warnings)
        ? env.warnings.length
        : 0;
    const tone =
      outcome === 'attention' || checkErrors > 0
        ? 'warn'
        : outcome === 'success'
          ? 'success'
          : 'default';

    return (
      <View
        style={{
          gap: 6,
          padding: 8,
          borderRadius: pal().radius(7),
          backgroundColor: pal().surface,
          borderWidth: pal().lineWidth,
          borderColor: pal().lineSoft,
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 6,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
            <Pill ui={ui} label={command || 'artideck'} tone="accent" />
            <Pill ui={ui} label={outcome} tone={tone} />
            <If when={Boolean(locator)}>
              <Text style={{ fontSize: 12, color: pal().text }}>{locator}</Text>
            </If>
            <If when={checkErrors > 0}>
              <Pill ui={ui} label={String(checkErrors) + ' error(s)'} tone="error" />
            </If>
            <If when={checkWarnings > 0}>
              <Pill ui={ui} label={String(checkWarnings) + ' warning(s)'} tone="warn" />
            </If>
          </View>
          <If when={Boolean(locator || url)}>
            <Button
              accessibilityLabel="Open in Artideck Stage"
              onPress={() =>
                props.openArtifact({
                  artifact: locator || 'document/view',
                  url: url || undefined,
                  sessionId: props.sessionId || null,
                })
              }
              style={{
                paddingHorizontal: 9,
                paddingVertical: 3,
                borderRadius: pal().radius(5),
                backgroundColor: pal().accentBg,
              }}
            >
              <Text style={{ fontSize: 11, color: pal().accent }}>Open in Stage</Text>
            </Button>
          </If>
        </View>
        <If when={Boolean(writePath)}>
          <Text style={{ fontSize: 11, color: pal().muted , numberOfLines: 1}}>
            Write: {writePath}
          </Text>
        </If>
        <If when={Boolean(url)}>
          <Text style={{ fontSize: 11, color: pal().muted , numberOfLines: 1}}>
            {url}
          </Text>
        </If>
        <If when={Boolean(env)}>
          <CollapsibleJson ui={ui} label="details" value={env} />
        </If>
      </View>
    );
  }

  // ArtideckFeedback arguments
  if (props.field === 'arguments') {
    const args = asRecord(props.value);
    const action = asString(args?.action) || 'feedback';
    const artifact = normalizeLocator(asString(args?.artifact));
    const target =
      asString(args?.thread_id) ||
      asString(args?.ask_id) ||
      asString(args?.group_id) ||
      asString(args?.claim_id) ||
      asString(args?.gap_id);
    const snippet = asString(args?.text);
    if (isSettledOk() && action === 'list') {
      return <If when={false}><View /></If>;
    }
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, paddingVertical: 2 }}>
        <Pill ui={ui} label={action} tone="accent" />
        <If when={Boolean(artifact)}>
          <Text style={{ fontSize: 12, color: pal().text }}>{artifact}</Text>
        </If>
        <If when={Boolean(target)}>
          <Pill ui={ui} label={target} />
        </If>
        <If when={Boolean(snippet)}>
          <Text style={{ fontSize: 11, color: pal().muted , numberOfLines: 1}}>
            {snippet}
          </Text>
        </If>
      </View>
    );
  }

  // ArtideckFeedback result
  const unwrapped = unwrapToolValue(props.value, props.tool.result?.isError === true);
  if (!unwrapped.ok) {
    return <ErrorNotice ui={ui} message={unwrapped.errorMessage} />;
  }
  const env = unwrapped.envelope;
  const data = asRecord(env?.data);
  const sections = asRecord(data?.sections);
  const threadsSec = asRecord(sections?.threads);
  const asksSec = asRecord(sections?.asks);
  const groupsSec = asRecord(sections?.groups);
  const roundsSec = asRecord(sections?.rounds);
  const threadCount = Array.isArray(threadsSec?.items)
    ? threadsSec.items.length
    : Array.isArray(data?.threads)
      ? data.threads.length
      : 0;
  const askCount = Array.isArray(asksSec?.items) ? asksSec.items.length : 0;
  const groupCount = Array.isArray(groupsSec?.items) ? groupsSec.items.length : 0;
  const roundCount = Array.isArray(roundsSec?.items) ? roundsSec.items.length : 0;
  const receipt = asString(threadsSec?.receipt) || asString(data?.receipt);
  const command = asString(env?.command) || 'feedback';

  return (
    <View
      style={{
        gap: 6,
        padding: 8,
        borderRadius: pal().radius(7),
        backgroundColor: pal().surface,
        borderWidth: pal().lineWidth,
        borderColor: pal().lineSoft,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
        <Pill ui={ui} label={command} tone="accent" />
        <If when={threadCount > 0}>
          <Pill ui={ui} label={String(threadCount) + ' thread(s)'} tone="warn" />
        </If>
        <If when={askCount > 0}>
          <Pill ui={ui} label={String(askCount) + ' ask(s)'} />
        </If>
        <If when={groupCount > 0}>
          <Pill ui={ui} label={String(groupCount) + ' group(s)'} />
        </If>
        <If when={roundCount > 0}>
          <Pill ui={ui} label={String(roundCount) + ' round(s)'} />
        </If>
        <If when={Boolean(receipt)}>
          <Pill ui={ui} label="receipt ready" tone="success" />
        </If>
      </View>
      <If when={Boolean(env)}>
        <CollapsibleJson ui={ui} label="feedback" value={env} />
      </If>
    </View>
  );
}
