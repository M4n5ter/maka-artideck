import {
  Clipboard,
  Scroll,
  Text,
  View,
  WebView,
  cleanup,
  computed,
  effect,
  openUrl,
  platform,
  signal,
  type JSX,
  type WebViewRef,
} from 'nsh';
import { Button, Input } from 'nsh/base';
import {
  ArtideckToolCard,
  resolvePalette,
  type UiToolkit,
  type UiToolPropsLike,
} from './tool-cards';

// WKWebView compatibility shims for Artideck:
// 1. Before content loads: intercept cross-origin board iframe postMessage so Artideck never
//    sends { type: "ryugi:inspect", cursor: "none" } into sandboxed port-27329 board iframes.
// 2. After content loads: override [data-cursor-drawn] cursor:none (which hides macOS process
//    NSCursor inside WKWebView), hide duplicate [data-canvas-cursor] SVG overlay, self-heal
//    artideck@1.135.0 missing /index6.css StyleX stylesheet, and recurse into same-origin iframes.
const WEBVIEW_BEFORE_JS = `(function () {
  if (window.__makaArtideckBeforeV2) return;
  window.__makaArtideckBeforeV2 = true;
  try {
    var desc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow');
    if (desc && typeof desc.get === 'function') {
      var origGet = desc.get;
      var proxyCache = new WeakMap();
      Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
        configurable: true,
        get: function () {
          var cw = origGet.call(this);
          if (!cw) return cw;
          var cached = proxyCache.get(cw);
          if (cached) return cached;
          var proxy = new Proxy(cw, {
            get: function (target, prop) {
              if (prop === 'postMessage') {
                return function (msg, targetOrigin, transfer) {
                  if (msg && typeof msg === 'object' && msg.type === 'ryugi:inspect' && msg.cursor === 'none') {
                    msg = Object.assign({}, msg, { cursor: 'default' });
                  }
                  if (transfer !== undefined) {
                    return target.postMessage(msg, targetOrigin, transfer);
                  }
                  return target.postMessage(msg, targetOrigin);
                };
              }
              var val = target[prop];
              return typeof val === 'function' ? val.bind(target) : val;
            },
          });
          proxyCache.set(cw, proxy);
          return proxy;
        },
      });
    }
  } catch (e) {}
})();`;

const WEBVIEW_COMPAT_JS = `(function () {
  if (window.__makaArtideckCompatV2) return;
  window.__makaArtideckCompatV2 = true;

  var CURSOR_CSS =
    'html [data-cursor-drawn="hand"], html [data-cursor-drawn="hand"] * { cursor: grab !important; } ' +
    'html [data-cursor-drawn="tool"], html [data-cursor-drawn="tool"] * { cursor: default !important; } ' +
    '[data-canvas-cursor] { display: none !important; }';

  function patchDoc(doc) {
    if (!doc) return;
    var win = doc.defaultView || window;
    var host = win.location && win.location.hostname;
    var isLocal = host === 'localhost' || host === '127.0.0.1';

    function ensureCursor() {
      var root = doc.head || doc.documentElement;
      if (!root) return;
      var s = doc.querySelector('style[data-maka-artideck-cursor]');
      if (!s) {
        s = doc.createElement('style');
        s.setAttribute('data-maka-artideck-cursor', '1');
        s.textContent = CURSOR_CSS;
        root.appendChild(s);
      }
      var tailParent = doc.body || doc.head || doc.documentElement;
      if (tailParent && tailParent.lastElementChild !== s) {
        tailParent.appendChild(s);
      }
    }

    function ensureStylex() {
      if (!isLocal) return true;
      if (doc.querySelector('link[data-maka-artideck-stylex], link[href*="index6.css"]')) return true;
      var el = doc.querySelector('.x78zum5');
      if (!el) return false;
      if (win.getComputedStyle(el).display === 'flex') return true;
      var link = doc.createElement('link');
      link.rel = 'stylesheet';
      link.href = '/index6.css';
      link.setAttribute('data-maka-artideck-stylex', '1');
      (doc.head || doc.documentElement).appendChild(link);
      return true;
    }

    function hookFrames() {
      var frames = doc.querySelectorAll ? doc.querySelectorAll('iframe') : [];
      for (var i = 0; i < frames.length; i++) {
        var f = frames[i];
        if (!f.__makaPatchedHook) {
          f.__makaPatchedHook = true;
          f.addEventListener('load', function (ev) {
            try {
              var cd = ev.target && ev.target.contentDocument;
              if (cd) patchDoc(cd);
            } catch (e) {}
          });
        }
        try {
          if (f.contentDocument && f.contentDocument.documentElement) {
            patchDoc(f.contentDocument);
          }
        } catch (e) {}
      }
    }

    ensureCursor();
    ensureStylex();
    hookFrames();
    if (doc.documentElement && !doc.__makaObserver) {
      var obs = new win.MutationObserver(function () {
        ensureCursor();
        ensureStylex();
        hookFrames();
      });
      obs.observe(doc.documentElement, { childList: true, subtree: true });
      doc.__makaObserver = obs;
    }
  }

  patchDoc(document);
})();`;

function deriveEmbedUrl(rawUrl: string, locator: string): string {
  const url = rawUrl.trim();
  const norm = normalizeLocator(locator);
  if (!url || !norm) return url;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return url;
  if (parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') return url;
  if (parsed.pathname.toLowerCase().startsWith('/embed/')) return url;
  const slash = norm.indexOf('/');
  if (slash <= 0) return url;
  return parsed.origin + '/embed/' + norm.slice(0, slash) + '/' + encodeURIComponent(norm.slice(slash + 1));
}

const ARTIFACT_TYPES = [
  'artboard',
  'document',
  'whiteboard',
  'html',
  'slides',
  'report',
  'storyboard',
  'verify',
] as const;

interface ServerStatus {
  running: boolean;
  cli?: string | null;
  version?: string | null;
  url?: string | null;
  localUrl?: string | null;
  baseUrl?: string | null;
  project?: string | null;
  projectDir?: string;
  openPolicy?: 'auto' | 'browser';
  hasWebViewViewer?: boolean;
  viewerCount?: number;
  watchActive?: boolean;
  bridgeConnected?: boolean;
  lastError?: string | null;
}

interface ArtifactListItem {
  locator: string;
  uri: string;
  type: string;
  id: string;
  title: string;
  url: string;
  purpose: string;
  disciplines: string[];
  updatedAt: string;
  unreadCount: number;
  status: string;
}

interface ArtideckRouteParams {
  artifact?: string;
  uri?: string;
  url?: string;
  localUrl?: string;
  projectDir?: string;
  title?: string;
}

interface UiService {
  query(method: string, input: unknown): Promise<unknown>;
  subscribe(
    method: string,
    input: unknown,
  ): Promise<{ next(): Promise<unknown | null>; close(): Promise<void> }>;
  mutation(method: string, input: unknown): Promise<{ operationId: string; reply: unknown }>;
}

interface StageHandle {
  setTabMeta(meta: { title: string; icon?: string; badge?: string }): void;
  open(target: unknown): boolean;
  close(): void;
  prompt(input: { text?: string; mode: 'insert' | 'send' }): boolean;
  publishActiveContext(ctx: { kind: string; id: string; title: string; uri?: string } | null): void;
}

interface StageViewProps {
  sessionId: string | null;
  tabKey: string;
  params: () => ArtideckRouteParams | undefined;
  active: () => boolean;
  stage: StageHandle;
}

interface UiContext {
  instance: string[];
  ui?: UiToolkit;
  services: {
    server?: UiService[];
  };
  openStage(
    id: string,
    opts?: {
      tabKey?: string;
      params?: Record<string, unknown>;
      sessionId?: string | null;
    },
  ): boolean;
}

function unwrapMutationResult(res: { reply?: unknown } | null | undefined): Record<string, unknown> | null {
  const reply = res?.reply as
    | {
        receipt?: {
          kind?: string;
          outcome?: { kind?: string; result?: { kind?: string; value?: unknown } };
        };
      }
    | undefined;
  const val =
    reply?.receipt?.kind === 'recorded' &&
    reply.receipt.outcome?.kind === 'returned' &&
    reply.receipt.outcome.result?.kind === 'success'
      ? reply.receipt.outcome.result.value
      : null;
  return val && typeof val === 'object' ? (val as Record<string, unknown>) : null;
}

function normalizeLocator(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const scheme = /^artideck:\/\/(?:artifact\/)?([a-z0-9_-]+)\/([^/?#]+)/i.exec(trimmed);
  if (scheme) {
    try {
      return scheme[1].toLowerCase() + '/' + decodeURIComponent(scheme[2]);
    } catch {
      return scheme[1].toLowerCase() + '/' + scheme[2];
    }
  }
  const parts = trimmed.replace(/^\/+/, '').split('/').filter(Boolean);
  if (parts.length === 2) {
    return parts[0].toLowerCase() + '/' + parts[1];
  }
  return '';
}

function canonicalUri(locator: string): string {
  const norm = normalizeLocator(locator);
  if (!norm) return '';
  const slash = norm.indexOf('/');
  return 'artideck://artifact/' + norm.slice(0, slash) + '/' + encodeURIComponent(norm.slice(slash + 1));
}

function formatUpdatedAt(raw: string): string {
  if (!raw) return '';
  const ts = Date.parse(raw);
  if (!Number.isFinite(ts)) return raw;
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return Math.floor(diffSec / 60) + 'm ago';
  if (diffSec < 86400) return Math.floor(diffSec / 3600) + 'h ago';
  return Math.floor(diffSec / 86400) + 'd ago';
}

export function activate(context: UiContext) {
  const server = context.services.server?.[0] ?? null;
  const pal = () => resolvePalette(context.ui);
  const stageTarget = { path: [...context.instance], id: 'artideck' };
  const rootViewerId = 'artideck-ui-' + Math.random().toString(36).slice(2, 10);

  const status = signal<ServerStatus>({ running: false });
  const artifacts = signal<ArtifactListItem[]>([]);
  const listError = signal<string | null>(null);
  const listLoading = signal<boolean>(false);
  const webviewAvailable = signal<boolean>(false);
  const webviewChecked = signal<boolean>(false);

  let disposed = false;
  let activeSub: { next(): Promise<unknown | null>; close(): Promise<void> } | null = null;
  let listInflight: Promise<void> | null = null;

  async function probeWebView(): Promise<boolean> {
    if (platform.idiom === 'terminal') {
      webviewAvailable.set(false);
      webviewChecked.set(true);
      return false;
    }
    try {
      const available =
        typeof (WebView as unknown as { available?: () => Promise<boolean> }).available === 'function'
          ? Boolean(await (WebView as unknown as { available: () => Promise<boolean> }).available())
          : false;
      webviewAvailable.set(available);
      webviewChecked.set(true);
      return available;
    } catch {
      webviewAvailable.set(false);
      webviewChecked.set(true);
      return false;
    }
  }

  async function refreshArtifacts(projectDir?: string) {
    if (!server || disposed) return;
    if (listInflight) return listInflight;
    listLoading.set(true);
    listInflight = (async () => {
      try {
        const res = (await server.query('listArtifacts', projectDir ? { projectDir } : {})) as {
          artifacts?: ArtifactListItem[];
          status?: ServerStatus;
          error?: string;
        };
        if (disposed) return;
        if (res?.status) status.set(res.status);
        if (Array.isArray(res?.artifacts)) {
          artifacts.set(res.artifacts);
          listError.set(res.error ?? null);
        } else if (res?.error) {
          listError.set(res.error);
        }
      } catch (err) {
        if (!disposed) {
          listError.set(String((err as Error)?.message ?? err));
        }
      } finally {
        listLoading.set(false);
        listInflight = null;
      }
    })();
    return listInflight;
  }

  async function reportRootViewer(active: boolean) {
    if (!server) return;
    await server
      .mutation('reportViewer', {
        viewerId: rootViewerId,
        webview: webviewAvailable(),
        active,
      })
      .catch(() => {});
  }

  async function handleUiEvent(ev: Record<string, unknown>) {
    if (!ev || ev.kind === 'heartbeat') return;
    if (ev.kind === 'status' && ev.status && typeof ev.status === 'object') {
      status.set(ev.status as ServerStatus);
      return;
    }
    if (ev.kind === 'artifacts_changed') {
      void refreshArtifacts(typeof ev.projectDir === 'string' ? ev.projectDir : undefined);
      return;
    }
    if (ev.kind === 'feedback_synced') {
      const count = typeof ev.count === 'number' ? ev.count : 0;
      const artifact = typeof ev.artifact === 'string' ? ev.artifact : '';
      if (count > 0 && !ev.manual) {
        context.ui?.toast({
          tone: 'info',
          title: 'Artideck Feedback',
          message: 'Routed ' + String(count) + ' update(s) from ' + artifact + ' to Maka',
          durationMs: 3000,
        });
      }
      return;
    }
    if (ev.kind === 'open_stage') {
      const url = typeof ev.url === 'string' ? ev.url : '';
      const localUrl = typeof ev.localUrl === 'string' ? ev.localUrl : url;
      const artifact = typeof ev.artifact === 'string' ? normalizeLocator(ev.artifact) : '';
      const uri = artifact ? canonicalUri(artifact) : typeof ev.uri === 'string' ? ev.uri : url;
      const projectDir = typeof ev.projectDir === 'string' ? ev.projectDir : undefined;
      const sessionId = typeof ev.sessionId === 'string' && ev.sessionId ? ev.sessionId : null;
      const openPolicy = ev.openPolicy === 'browser' ? 'browser' : 'auto';

      if (!webviewChecked()) {
        await probeWebView();
      }
      if (openPolicy === 'browser' || !webviewAvailable()) {
        if (/^https?:\/\//i.test(url)) {
          void openUrl(url).catch(() => {});
        }
        return;
      }
      context.openStage('artideck', {
        tabKey: uri || 'artideck-library',
        sessionId,
        params: {
          artifact,
          uri,
          url,
          localUrl,
          projectDir,
        },
      });
    }
  }

  async function runUiSubscription() {
    if (!server) return;
    while (!disposed) {
      try {
        const sub = await server.subscribe('uiEvents', {});
        activeSub = sub;
        while (!disposed) {
          const ev = await sub.next();
          if (ev === null) break;
          await handleUiEvent(ev as Record<string, unknown>);
        }
      } catch {
        // Reconnect cleanly after host reload or transient disconnect.
      } finally {
        if (activeSub) {
          const s = activeSub;
          activeSub = null;
          await s.close().catch(() => {});
        }
      }
      if (!disposed) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
  }

  void probeWebView().then(() => {
    if (!disposed) {
      void reportRootViewer(true);
    }
  });
  void runUiSubscription();

  function ArtideckStageView(stageProps: StageViewProps): JSX.Element {
    const stageViewerId = 'stage-' + Math.random().toString(36).slice(2, 10);
    const query = signal('');
    const activeTypeFilter = signal<string>('all');

    const initialParams = stageProps.params();
    const selectedArtifact = signal<string>(
      normalizeLocator(initialParams?.artifact || initialParams?.uri || ''),
    );
    const activeUrl = signal<string>(initialParams?.localUrl || initialParams?.url || '');
    const activeProjectDir = signal<string>(initialParams?.projectDir || '');
    const opening = signal<boolean>(false);
    const openError = signal<string | null>(null);
    const syncing = signal<boolean>(false);
    const embedUrl = computed(() => deriveEmbedUrl(activeUrl(), selectedArtifact()));
    let webRef: WebViewRef | null = null;

    const currentTitle = computed(() => {
      const loc = selectedArtifact();
      if (!loc) return 'Artideck';
      const found = artifacts().find((a) => a.locator === loc);
      return found?.title || loc;
    });

    const filteredArtifacts = computed(() => {
      const q = query().trim().toLowerCase();
      const typeFilter = activeTypeFilter();
      return artifacts().filter((item) => {
        if (typeFilter !== 'all' && item.type !== typeFilter) return false;
        if (!q) return true;
        return (
          item.title.toLowerCase().includes(q) ||
          item.locator.toLowerCase().includes(q) ||
          item.purpose.toLowerCase().includes(q) ||
          item.disciplines.some((d) => d.toLowerCase().includes(q))
        );
      });
    });

    async function resolveAndOpen(locator: string, knownUrl?: string, projectDir?: string) {
      const norm = normalizeLocator(locator);
      if (!norm) return;
      selectedArtifact.set(norm);
      if (projectDir) activeProjectDir.set(projectDir);
      openError.set(null);

      if (knownUrl && /^https?:\/\//i.test(knownUrl)) {
        activeUrl.set(knownUrl);
        return;
      }

      if (!server) {
        openError.set('Artideck server service is unavailable');
        return;
      }
      opening.set(true);
      try {
        const res = await server.mutation('openArtifact', {
          artifact: norm,
          projectDir: projectDir || activeProjectDir() || undefined,
          sessionId: stageProps.sessionId || undefined,
        });
        const val = unwrapMutationResult(res);
        if (val && typeof val.localUrl === 'string' && val.localUrl) {
          activeUrl.set(val.localUrl);
          if (typeof val.projectDir === 'string' && val.projectDir) {
            activeProjectDir.set(val.projectDir);
          }
        } else if (val && typeof val.url === 'string' && val.url) {
          activeUrl.set(val.url);
        } else {
          openError.set('Artideck did not return a live URL for ' + norm);
        }
      } catch (err) {
        openError.set(String((err as Error)?.message ?? err));
      } finally {
        opening.set(false);
      }
    }

    async function handleSyncFeedback() {
      const loc = selectedArtifact();
      if (!loc || !server || syncing()) return;
      syncing.set(true);
      try {
        const res = await server.mutation('syncFeedback', {
          artifact: loc,
          projectDir: activeProjectDir() || undefined,
          sessionId: stageProps.sessionId || undefined,
          url: activeUrl() || undefined,
          force: true,
        });
        const val = unwrapMutationResult(res);
        if (val?.delivered) {
          const n = typeof val.newCount === 'number' ? val.newCount : 1;
          context.ui?.toast({
            tone: 'info',
            title: 'Feedback Sent',
            message: 'Delivered ' + String(n) + ' feedback item(s) to Maka',
            durationMs: 2800,
          });
        } else if (val?.reason === 'no_bound_session') {
          context.ui?.toast({
            tone: 'warning',
            title: 'No Bound Session',
            message: 'Start or open this artifact from a Maka chat session first.',
            durationMs: 3200,
          });
        } else {
          context.ui?.toast({
            tone: 'info',
            title: 'Up to Date',
            message: 'No new unread comments, answers, or verdicts found.',
            durationMs: 2400,
          });
        }
      } catch (err) {
        context.ui?.toast({
          tone: 'danger',
          title: 'Sync Failed',
          message: String((err as Error)?.message ?? err),
          durationMs: 3500,
        });
      } finally {
        syncing.set(false);
      }
    }

    function handleCopyUrl() {
      const u = activeUrl();
      if (!u) return;
      void Clipboard.writeText(u)
        .then(() => {
          context.ui?.toast({ tone: 'info', message: 'Copied Artideck URL', durationMs: 1800 });
        })
        .catch(() => {});
    }

    function handleOpenBrowser() {
      const u = activeUrl();
      if (u && /^https?:\/\//i.test(u)) {
        void openUrl(u).catch(() => {});
      }
    }

    function handleReload() {
      if (webRef && typeof (webRef as unknown as { reload?: () => void }).reload === 'function') {
        (webRef as unknown as { reload: () => void }).reload();
      } else {
        const current = activeUrl();
        if (current) {
          const sep = current.includes('?') ? '&' : '?';
          activeUrl.set(current.replace(/[?&]_maka_r=\d+/, '') + sep + '_maka_r=' + String(Date.now()));
        }
      }
    }

    // Sync route params when tab is re-targeted.
    effect(() => {
      const p = stageProps.params();
      const loc = normalizeLocator(p?.artifact || p?.uri || '');
      if (loc && loc !== selectedArtifact()) {
        void resolveAndOpen(loc, p?.localUrl || p?.url, p?.projectDir);
      } else if (loc && !activeUrl() && (p?.localUrl || p?.url)) {
        activeUrl.set(p.localUrl || p.url || '');
      }
    });

    // Update Stage tab title and active context.
    effect(() => {
      const loc = selectedArtifact();
      const title = currentTitle();
      stageProps.stage.setTabMeta({
        title,
        icon: 'mosaic',
      });
      if (loc) {
        stageProps.stage.publishActiveContext({
          kind: 'artideck',
          id: loc,
          title,
          uri: canonicalUri(loc),
        });
      } else {
        stageProps.stage.publishActiveContext(null);
      }
    });

    // Drive zero-idle feedback watcher on the host while this Stage viewer is focused on an artifact.
    effect(() => {
      const loc = selectedArtifact();
      const isActive = stageProps.active();
      const url = activeUrl();
      const dir = activeProjectDir();
      if (!server) return;
      if (loc && isActive) {
        void server
          .mutation('reportViewer', {
            viewerId: stageViewerId,
            active: true,
            webview: webviewAvailable(),
            artifact: loc,
            projectDir: dir || undefined,
            sessionId: stageProps.sessionId || undefined,
            url: url || undefined,
          })
          .catch(() => {});
      } else {
        void server
          .mutation('reportViewer', {
            viewerId: stageViewerId,
            active: false,
          })
          .catch(() => {});
      }
    });

    // Load project library when entering library view.
    effect(() => {
      if (!selectedArtifact()) {
        void refreshArtifacts(activeProjectDir() || undefined);
      }
    });

    cleanup(() => {
      if (server) {
        void server.mutation('reportViewer', { viewerId: stageViewerId, active: false }).catch(() => {});
      }
    });

    return (
      <View style={{ flex: 1, minHeight: 0, backgroundColor: pal().bg }}>
        {/* Library View */}
        <If when={!selectedArtifact()}>
          <View style={{ flex: 1, minHeight: 0, padding: 14, gap: 10 }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <View style={{ gap: 2 }}>
                <Text style={{ fontSize: 15, fontWeight: '600', color: pal().text }}>Artideck</Text>
                <Text style={{ fontSize: 11, color: pal().muted }}>
                  {status().running
                    ? 'Server running' + (status().version ? ' · v' + status().version : '')
                    : 'Project-local decision artifacts'}
                </Text>
              </View>
              <Button
                accessibilityLabel="Refresh Artideck library"
                onPress={() => void refreshArtifacts(activeProjectDir() || undefined)}
                style={{
                  height: 28,
                  paddingHorizontal: 10,
                  borderRadius: pal().radius(6),
                  backgroundColor: pal().surface,
                  borderWidth: pal().lineWidth,
                  borderColor: pal().line,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ fontSize: 12, color: pal().secondary }}>
                  {listLoading() ? 'Refreshing...' : 'Refresh'}
                </Text>
              </Button>
            </View>

            <Input
              value={query()}
              onChange={({ value }: { value: string }) => query.set(value)}
              placeholder="Filter artifacts by title, type, or discipline..."
              style={{
                height: 32,
                paddingHorizontal: 10,
                borderRadius: pal().radius(6),
                backgroundColor: pal().surface,
                borderWidth: pal().lineWidth,
                borderColor: pal().line,
                color: pal().text,
                fontSize: 12,
              }}
            />

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
              {(['all', ...ARTIFACT_TYPES] as const).map((t) => {
                const active = () => activeTypeFilter() === t;
                return (
                  <Button
                    accessibilityLabel={'Filter by ' + t}
                    onPress={() => activeTypeFilter.set(t)}
                    style={{
                      paddingHorizontal: 8,
                      paddingVertical: 3,
                      borderRadius: pal().radius(5),
                      backgroundColor: active() ? pal().accentBg : pal().surface,
                      borderWidth: pal().lineWidth,
                      borderColor: active() ? pal().accent : pal().lineSoft,
                    }}
                  >
                    <Text style={{ fontSize: 11, color: active() ? pal().accent : pal().secondary }}>
                      {t === 'all' ? 'All' : t}
                    </Text>
                  </Button>
                );
              })}
            </View>

            <If when={Boolean(listError())}>
              <View
                style={{
                  padding: 10,
                  borderRadius: pal().radius(6),
                  backgroundColor: pal().surface,
                  borderWidth: pal().lineWidth,
                  borderColor: pal().line,
                }}
              >
                <Text style={{ fontSize: 12, color: pal().muted }}>{listError() || ''}</Text>
              </View>
            </If>

            <Scroll style={{ flex: 1, minHeight: 0 }}>
              <View style={{ gap: 6, paddingBottom: 12 }}>
                <If when={filteredArtifacts().length === 0 && !listLoading() && !listError()}>
                  <View style={{ paddingVertical: 24, alignItems: 'center', gap: 4 }}>
                    <Text style={{ fontSize: 13, color: pal().secondary }}>No Artideck artifacts yet</Text>
                    <Text style={{ fontSize: 11, color: pal().muted }}>
                      Ask Maka to create an artboard, design doc, whiteboard, slides, report, or verify artifact.
                    </Text>
                  </View>
                </If>
                <Each of={filteredArtifacts()} key={(item) => item.locator}>
                  {(item) => (
                    <Button
                      accessibilityLabel={'Open ' + item().title}
                      onPress={() =>
                        void resolveAndOpen(
                          item().locator,
                          item().url || undefined,
                          activeProjectDir() || undefined,
                        )
                      }
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 9,
                        borderRadius: pal().radius(7),
                        backgroundColor: pal().surface,
                        borderWidth: pal().lineWidth,
                        borderColor: pal().lineSoft,
                        gap: 4,
                      }}
                    >
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: '500',
                            color: pal().text,
                            numberOfLines: 1,
                          }}
                        >
                          {item().title}
                        </Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                          <If when={item().unreadCount > 0}>
                            <View
                              style={{
                                paddingHorizontal: 6,
                                paddingVertical: 1,
                                borderRadius: pal().radius(4),
                                backgroundColor: pal().accentBg,
                              }}
                            >
                              <Text style={{ fontSize: 10, color: pal().accent }}>
                                {String(item().unreadCount)} unread
                              </Text>
                            </View>
                          </If>
                          <View
                            style={{
                              paddingHorizontal: 6,
                              paddingVertical: 1,
                              borderRadius: pal().radius(4),
                              backgroundColor: pal().sheet,
                              borderWidth: pal().lineWidth,
                              borderColor: pal().lineSoft,
                            }}
                          >
                            <Text style={{ fontSize: 10, color: pal().secondary }}>
                              {item().type}
                            </Text>
                          </View>
                        </View>
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <Text style={{ fontSize: 11, color: pal().muted }}>{item().locator}</Text>
                        <If when={Boolean(item().purpose)}>
                          <Text style={{ fontSize: 11, color: pal().muted }}>
                            · {item().purpose}
                          </Text>
                        </If>
                        <If when={Boolean(item().updatedAt)}>
                          <Text style={{ fontSize: 11, color: pal().muted }}>
                            · {formatUpdatedAt(item().updatedAt)}
                          </Text>
                        </If>
                      </View>
                    </Button>
                  )}
                </Each>
              </View>
            </Scroll>
          </View>
        </If>

        {/* Embedded Artifact Viewer */}
        <If when={Boolean(selectedArtifact())}>
          <View style={{ flex: 1, minHeight: 0 }}>
            <View
              style={{
                height: 40,
                paddingHorizontal: 10,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                backgroundColor: pal().sheet,
                borderBottomWidth: pal().lineWidth,
                borderBottomColor: pal().line,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, minWidth: 0, overflow: 'hidden' }}>
                <Button
                  accessibilityLabel="Back to Artideck library"
                  onPress={() => {
                    selectedArtifact.set('');
                    activeUrl.set('');
                    openError.set(null);
                  }}
                  style={{
                    height: 26,
                    paddingHorizontal: 8,
                    borderRadius: pal().radius(5),
                    backgroundColor: pal().surface,
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <Text style={{ fontSize: 11, color: pal().secondary }}>Library</Text>
                </Button>
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '500',
                    color: pal().text,
                    flex: 1,
                    minWidth: 0,
                    numberOfLines: 1,
                    textOverflow: 'ellipsis',
                  }}
                >
                  {selectedArtifact()}
                </Text>
              </View>

              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                <Button
                  accessibilityLabel="Sync Artideck feedback to Maka session"
                  onPress={() => void handleSyncFeedback()}
                  style={{
                    height: 26,
                    paddingHorizontal: 9,
                    borderRadius: pal().radius(5),
                    backgroundColor: pal().accentBg,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ fontSize: 11, color: pal().accent }}>
                    {syncing() ? 'Syncing...' : 'Sync Feedback'}
                  </Text>
                </Button>
                <If when={webviewAvailable() && Boolean(activeUrl())}>
                  <Button
                    accessibilityLabel="Reload Artideck view"
                    onPress={handleReload}
                    style={{
                      height: 26,
                      paddingHorizontal: 8,
                      borderRadius: pal().radius(5),
                      backgroundColor: pal().surface,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Text style={{ fontSize: 11, color: pal().secondary }}>Reload</Text>
                  </Button>
                </If>
                <If when={Boolean(activeUrl())}>
                  <Button
                    accessibilityLabel="Copy Artideck URL"
                    onPress={handleCopyUrl}
                    style={{
                      height: 26,
                      paddingHorizontal: 8,
                      borderRadius: pal().radius(5),
                      backgroundColor: pal().surface,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Text style={{ fontSize: 11, color: pal().secondary }}>Copy URL</Text>
                  </Button>
                </If>
                <If when={Boolean(activeUrl())}>
                  <Button
                    accessibilityLabel="Open Artideck in system browser"
                    onPress={handleOpenBrowser}
                    style={{
                      height: 26,
                      paddingHorizontal: 8,
                      borderRadius: pal().radius(5),
                      backgroundColor: pal().surface,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Text style={{ fontSize: 11, color: pal().secondary }}>Browser</Text>
                  </Button>
                </If>
              </View>
            </View>

            <If
              when={webviewAvailable() && Boolean(activeUrl()) && !opening()}
              else={
                <View
                  style={{
                    flex: 1,
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: 24,
                    gap: 8,
                  }}
                >
                  <If when={opening()}>
                    <Text style={{ fontSize: 13, color: pal().secondary }}>
                      Starting Artideck for {selectedArtifact()}...
                    </Text>
                  </If>
                  <If when={!opening() && Boolean(openError())}>
                    <Text style={{ fontSize: 13, color: pal().error }}>{openError() || ''}</Text>
                  </If>
                  <If when={!opening() && !openError()}>
                    <Text style={{ fontSize: 13, color: pal().text }}>{currentTitle()}</Text>
                    <Text style={{ fontSize: 12, color: pal().muted }}>
                      {activeUrl() || selectedArtifact()}
                    </Text>
                    <If when={Boolean(activeUrl())}>
                      <Button
                        accessibilityLabel="Open in browser"
                        onPress={handleOpenBrowser}
                        style={{
                          height: 30,
                          paddingHorizontal: 12,
                          borderRadius: pal().radius(6),
                          backgroundColor: pal().accentBg,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Text style={{ fontSize: 12, color: pal().accent }}>Open in Browser</Text>
                      </Button>
                    </If>
                  </If>
                </View>
              }
            >
              <WebView
                ref={(node) => {
                  webRef = node;
                }}
                src={embedUrl()}
                injectedJavaScriptBeforeContentLoaded={WEBVIEW_BEFORE_JS}
                injectedJavaScript={WEBVIEW_COMPAT_JS}
                style={{ flex: 1, minHeight: 0 }}
              />
            </If>
          </View>
        </If>
      </View>
    );
  }

  return {
    exports: {
      artideck: {
        kind: 'stage',
        render(stageProps: StageViewProps) {
          return <ArtideckStageView {...stageProps} />;
        },
        async search(query: string) {
          if (artifacts().length === 0 && server) {
            await refreshArtifacts();
          }
          const q = query.trim().toLowerCase();
          return artifacts()
            .filter(
              (item) =>
                !q ||
                item.title.toLowerCase().includes(q) ||
                item.locator.toLowerCase().includes(q) ||
                item.type.toLowerCase().includes(q),
            )
            .slice(0, 8)
            .map((item) => ({
              id: 'artideck:' + item.locator,
              title: item.title,
              detail: item.type + (item.purpose ? ' · ' + item.purpose : ''),
              icon: 'mosaic',
              route: {
                target: stageTarget,
                tabKey: item.uri,
                params: {
                  artifact: item.locator,
                  uri: item.uri,
                  url: item.url,
                },
              },
            }));
        },
      },
      'artideck-library': {
        kind: 'command',
        run() {
          context.openStage('artideck');
        },
      },
      'tool-artideck': {
        kind: 'tool_renderer',
        render(toolProps: UiToolPropsLike) {
          return (
            <ArtideckToolCard
              {...toolProps}
              kind="artideck"
              openArtifact={({ artifact, uri, url, projectDir, sessionId }) => {
                const resolvedUri = uri || canonicalUri(artifact) || url || 'artideck-library';
                context.openStage('artideck', {
                  tabKey: resolvedUri,
                  sessionId: sessionId ?? undefined,
                  params: { artifact, uri: resolvedUri, url, projectDir },
                });
              }}
            />
          );
        },
      },
      'tool-artideck-feedback': {
        kind: 'tool_renderer',
        render(toolProps: UiToolPropsLike) {
          return (
            <ArtideckToolCard
              {...toolProps}
              kind="feedback"
              openArtifact={({ artifact, uri, url, projectDir, sessionId }) => {
                const resolvedUri = uri || canonicalUri(artifact) || url || 'artideck-library';
                context.openStage('artideck', {
                  tabKey: resolvedUri,
                  sessionId: sessionId ?? undefined,
                  params: { artifact, uri: resolvedUri, url, projectDir },
                });
              }}
            />
          );
        },
      },
    },
    dispose() {
      disposed = true;
      void reportRootViewer(false);
      if (activeSub) {
        const s = activeSub;
        activeSub = null;
        void s.close().catch(() => {});
      }
    },
  };
}
