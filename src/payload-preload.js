/**
 * src/payload-preload.js
 *
 * Appended to Antigravity's `dist/preload.js` inside `app.asar`.
 *
 * Responsibilities:
 * 1. Injects flush CSS rules to collapse both:
 *    - `[data-testid="sidebar-navigation-items"]` ("+ New Conversation", "Automations",
 *      "Customizations") and its surrounding vertical margins so "Conversations" sits flush
 *      beneath the 40px top header bar.
 *    - `[data-testid="title-menu-bar"]` ("Antigravity  Workspace  View  Window") and its 35px
 *      top wrapper, shifting the right-side header buttons (`Open IDE`, side-panel controls)
 *      cleanly to the left of Windows' native `-  []  X` `titleBarOverlay` controls and
 *      preserving `-webkit-app-region: drag` on the exposed 40px header bar.
 * 2. Hides the bottom Settings footer bar in the left sidebar (`[data-testid="settings-button"]`
 *    and its surrounding wrapper/divider) so the Conversations thread list extends all the way
 *    to the bottom of the sidebar, and mounts a native Settings icon button
 *    (`[data-testid="header-settings-button"]`) in the top-left header bar right beside the
 *    unified hamburger menu toggle button (`[data-testid="sidebar-nav-collapse-toggle"]`).
 * 3. Fixes `View -> Reset Zoom` (`Ctrl+0`) and injects a flush `Changelog` option inside the
 *    `Antigravity` menu right below `Version X.Y.Z`.
 * 4. Injects a `View in File Explorer` option (`[data-testid="conversation-open-folder-menu-item"]`)
 *    inside the 3-dot hover menu (`[data-testid="conversation-kebab"]`) for any conversation
 *    thread tied to a local project folder on disk.
 * 5. Mounts an always-visible `Usage Limit` pill (`[data-testid="header-usage-limit-pill"]`)
 *    directly to the left of the top-right 3-dot button and `Open IDE` toolbar, displaying live
 *    remaining quota percentage, reset countdown, a detailed click/hover breakdown popover, and
 *    instant middle-click / `Alt+Click` force-refresh with a ring spin indicator.
 * 6. Mounts a one-click Voice Agent switch button (`[data-testid="agy-voice-switch-here-button"]`)
 *    in the active conversation's composer bar (and lifts `[data-testid="voice-dock"]` above the
 *    composer card) whenever a Voice Agent session is active in another conversation thread,
 *    allowing the user to cancel the previous thread's voice session and start Voice Agent mode
 *    in the current thread with a single click.
 * 7. Keeps newly finished conversations (and cloud/background-updated conversations) at the top
 *    of the sidebar `Idle` list by syncing `lastUserInputTime` to the completion/modification
 *    timestamp via Redux (`trajectorySummaries/applyOptimisticLastUserInputTime`) and prepending
 *    to `projectsConversationOrder` when custom sort is active.
 * 8. Customizes the Context Window popover (`[data-testid="context-usage-panel"]`) by removing
 *    the redundant `Usage` section (`showModelUsage: false`) and mounting a native `Compact context`
 *    button (`[data-testid="context-usage-compact-button"]`) wired to Antigravity's `/compact`
 *    on-demand trajectory compaction pipeline (`enable-compact-slash-command`).
 */
;(() => {
  'use strict';

  const g = typeof globalThis !== 'undefined' ? globalThis : window;
  // Do not run inside sub-frames or isolated extension iframes.
  if (!g.document || (g.top && g.self && g.top !== g.self)) {
    return;
  }

  const runtimeCfg = g.__AGY_SIDEBAR_MOD_CONFIG__ || {};
  const DEFAULT_FEATURES = {
    usageLimitPill: true,
    voiceLiveButton: true,
    changelogMenuItem: true,
    sidebarNavCollapse: true,
    headerSettings: true,
    viewInFileExplorer: true,
    keepFinishedAtTop: true,
    viewMenuEnhancements: true,
    zoomAndReloadShortcuts: true,
    compactSlashCommand: true,
    inlineAutocomplete: true,
    contextUsageIndicator: true,
    bottomTerminalDrawer: true,
    curatedFeatureFlags: true,
    onyxSidebarPolish: true,
    inlineCodePills: true,
    runningEmptyIcon: true,
    dayOneUpdaterCohort: true
  };
  const FEATURES = Object.assign(
    {},
    DEFAULT_FEATURES,
    runtimeCfg.features && typeof runtimeCfg.features === 'object' ? runtimeCfg.features : {}
  );
  const isFeatureEnabled = (name) => Boolean(FEATURES[name]);

  const STORAGE_KEY = runtimeCfg.storageKey || 'agy.sidebarNavCollapsed.v1';
  const SHORTCUT_KEY = String(runtimeCfg.shortcutKey || 'm').toLowerCase();
  const CHANGELOG_URL = runtimeCfg.changelogUrl || 'https://antigravity.google/docs/changelog';
  const DEFAULT_COLLAPSED = typeof runtimeCfg.collapsedByDefault === 'boolean' ? runtimeCfg.collapsedByDefault : true;

  const NATIVE_STORAGE_KEY = 'sidebarNavCollapsed';
  const ATTR_COLLAPSED = 'data-agy-nav-collapsed';
  const ATTR_NAV_BLOCK = 'data-agy-sidebar-nav-block';
  const ATTR_TOPBAR_WRAPPER = 'data-agy-topbar-wrapper';
  const ATTR_SETTINGS_FOOTER = 'data-agy-settings-footer';
  const ATTR_CHANGELOG_OPTION = 'data-agy-changelog-option';

  const TOGGLE_TEST_ID = 'sidebar-nav-collapse-toggle';
  const HEADER_SETTINGS_TEST_ID = 'header-settings-button';
  const LEGACY_TOPBAR_TEST_ID = 'title-menubar-collapse-toggle';
  const STYLE_ELEMENT_ID = 'agy-sidebar-toggle-styles';
  const TOOLTIP_ELEMENT_ID = 'agy-sidebar-toggle-tooltip';
  const OPEN_FOLDER_EVENT = 'agy-open-folder-request';
  const OPEN_EXTERNAL_EVENT = 'agy-open-external-request';
  const RESOLVE_THREAD_FOLDER_EVENT = 'agy-resolve-thread-folder-request';

  // Resolve ipcRenderer and webFrame from either TypeScript's emitted `electron_1` binding or `require('electron')`.
  const electronModule =
    (typeof electron_1 !== 'undefined' && electron_1) ||
    (typeof require === 'function'
      ? (() => {
          try {
            return require('electron');
          } catch {
            return null;
          }
        })()
      : null);
  const ipcRenderer = electronModule ? electronModule.ipcRenderer : null;
  const webFrame = electronModule ? electronModule.webFrame : null;

  let isCollapsed = isFeatureEnabled('sidebarNavCollapse') ? readInitialLocalStorageState() : false;
  let hasUserToggled = false;
  let tooltipTimer = null;
  let mainWorldInjected = false;

  /**
   * Reads `localStorage` synchronously so the initial DOM attribute can be applied before
   * React paints the first frame, preventing any flash of unhidden bars.
   */
  function readInitialLocalStorageState() {
    try {
      const raw = g.localStorage?.getItem(STORAGE_KEY);
      if (raw === 'true') return true;
      if (raw === 'false') return false;
    } catch {
      // Ignore storage access errors on about:blank before navigation commits.
    }
    return DEFAULT_COLLAPSED;
  }

  /**
   * Writes the unified collapsed state to all three persistence layers:
   * 1. `localStorage` for synchronous startup restore
   * 2. Antigravity's `storage:update-items` IPC (`%APPDATA%\Antigravity\app_storage.json`)
   * 3. Dedicated `agy-sidebar-toggle:save-config` IPC (`%APPDATA%\Antigravity\sidebar-toggle-config.json`)
   */
  function persistState(collapsed) {
    try {
      g.localStorage?.setItem(STORAGE_KEY, String(Boolean(collapsed)));
    } catch {
      // Ignore if localStorage is temporarily unavailable.
    }

    if (ipcRenderer) {
      try {
        void ipcRenderer
          .invoke('storage:update-items', {
            [NATIVE_STORAGE_KEY]: String(Boolean(collapsed))
          })
          .catch(() => undefined);
      } catch {
        // Ignore if channel is unavailable.
      }

      try {
        void ipcRenderer
          .invoke('agy-sidebar-toggle:save-config', {
            collapsed: Boolean(collapsed)
          })
          .catch(() => undefined);
      } catch {
        // Ignore if main-process hook is unavailable.
      }
    }
  }

  /**
   * Synchronizes the in-memory and DOM state with the main-process JSON config files
   * on initial load, and subscribes to cross-window `storage:changed` broadcasts.
   */
  function syncWithMainProcessStorage() {
    if (!ipcRenderer) {
      return;
    }

    Promise.allSettled([
      ipcRenderer.invoke('agy-sidebar-toggle:get-config'),
      ipcRenderer.invoke('storage:get-items')
    ]).then(([customRes, storageRes]) => {
      if (hasUserToggled) {
        return;
      }

      const hasLocalPref = (() => {
        try {
          const val = g.localStorage?.getItem(STORAGE_KEY);
          return val === 'true' || val === 'false';
        } catch {
          return false;
        }
      })();

      const customCfg = customRes.status === 'fulfilled' ? customRes.value : null;
      const storageItems = storageRes.status === 'fulfilled' ? storageRes.value : null;

      if (customCfg && customCfg.updatedAt && typeof customCfg.collapsed === 'boolean') {
        applyCollapsedState(customCfg.collapsed, false);
        try {
          g.localStorage?.setItem(STORAGE_KEY, String(customCfg.collapsed));
        } catch {}
      } else if (
        storageItems &&
        (storageItems[NATIVE_STORAGE_KEY] === 'true' || storageItems[NATIVE_STORAGE_KEY] === 'false')
      ) {
        const storedBool = storageItems[NATIVE_STORAGE_KEY] === 'true';
        applyCollapsedState(storedBool, false);
        try {
          g.localStorage?.setItem(STORAGE_KEY, String(storedBool));
        } catch {}
      } else if (!hasLocalPref) {
        persistState(isCollapsed);
      } else {
        persistState(isCollapsed);
      }
    });

    // Keep multiple Antigravity windows synchronized when toggled in any window.
    try {
      ipcRenderer.on('storage:changed', (_event, changes) => {
        if (changes && (changes[NATIVE_STORAGE_KEY] === 'true' || changes[NATIVE_STORAGE_KEY] === 'false')) {
          const next = changes[NATIVE_STORAGE_KEY] === 'true';
          if (next !== isCollapsed) {
            applyCollapsedState(next, false);
            try {
              g.localStorage?.setItem(STORAGE_KEY, String(next));
            } catch {}
          }
        }
      });
    } catch {}
  }

  /**
   * Listens for `View in File Explorer` activation across Electron's `contextIsolation: true`
   * boundary (via DOM attributes, `postMessage`, and direct capture-phase DOM click events)
   * and invokes the main-process `agy-sidebar-toggle:open-folder` handler (with a fallback
   * to Antigravity's built-in `shell:reveal-in-file-picker` IPC handler).
   */
  function registerOpenFolderBridgeListener() {
    let lastOpenTs = 0;
    let lastOpenPath = '';

    function triggerOpenFolderIpc(folderPath, cascadeId) {
      if (!folderPath || typeof folderPath !== 'string' || !ipcRenderer) {
        return;
      }
      const now = Date.now();
      if (folderPath === lastOpenPath && now - lastOpenTs < 400) {
        return;
      }
      lastOpenTs = now;
      lastOpenPath = folderPath;

      const fallbackReveal = () => {
        try {
          const normalized = folderPath.replace(/\\/g, '/').replace(/^\/+/, '');
          const encodedSegments = normalized
            .split('/')
            .map((seg, idx) => (idx === 0 && /^[a-zA-Z]:$/.test(seg) ? seg : encodeURIComponent(seg)))
            .join('/');
          const fileUrl = 'file:///' + encodedSegments;
          void ipcRenderer.invoke('shell:reveal-in-file-picker', fileUrl).catch(() => undefined);
        } catch {}
      };

      try {
        void ipcRenderer
          .invoke('agy-sidebar-toggle:open-folder', {
            folderPath,
            cascadeId: cascadeId || null
          })
          .then((res) => {
            if (!res || !res.ok) {
              fallbackReveal();
            }
          })
          .catch(() => {
            fallbackReveal();
          });
      } catch {
        fallbackReveal();
      }
    }

    function triggerOpenExternalIpc(externalUrl) {
      if (!externalUrl || typeof externalUrl !== 'string' || !/^https:\/\/github\.com\//i.test(externalUrl)) {
        return;
      }
      const now = Date.now();
      if (externalUrl === lastOpenPath && now - lastOpenTs < 400) {
        return;
      }
      lastOpenTs = now;
      lastOpenPath = externalUrl;

      if (ipcRenderer) {
        try {
          void ipcRenderer.invoke('shell:open-external', externalUrl).catch(() => undefined);
          return;
        } catch {}
      }
      if (typeof g.open === 'function') {
        try {
          g.open(externalUrl, '_blank', 'noopener,noreferrer');
        } catch {}
      }
    }

    g.addEventListener(OPEN_FOLDER_EVENT, (event) => {
      let folderPath = event && event.detail && event.detail.folderPath ? event.detail.folderPath : null;
      let cascadeId = event && event.detail && event.detail.cascadeId ? event.detail.cascadeId : null;
      if (!folderPath && g.document && g.document.documentElement) {
        try {
          const raw = g.document.documentElement.getAttribute('data-agy-open-folder-payload');
          if (raw) {
            const parsed = JSON.parse(raw);
            folderPath = parsed && parsed.folderPath ? parsed.folderPath : null;
            cascadeId = parsed && parsed.cascadeId ? parsed.cascadeId : null;
          }
        } catch {}
      }
      if (folderPath) {
        triggerOpenFolderIpc(folderPath, cascadeId);
      }
    });

    g.addEventListener(OPEN_EXTERNAL_EVENT, (event) => {
      let externalUrl = event && event.detail && event.detail.externalUrl ? event.detail.externalUrl : null;
      if (!externalUrl && g.document && g.document.documentElement) {
        try {
          const raw = g.document.documentElement.getAttribute('data-agy-open-external-payload');
          if (raw) {
            const parsed = JSON.parse(raw);
            externalUrl = parsed && parsed.externalUrl ? parsed.externalUrl : null;
          }
        } catch {}
      }
      if (externalUrl) {
        triggerOpenExternalIpc(externalUrl);
      }
    });

    g.addEventListener(RESOLVE_THREAD_FOLDER_EVENT, () => {
      if (!g.document || !g.document.documentElement) return;
      g.document.documentElement.removeAttribute('data-agy-thread-folder-result');
      const cid = g.document.documentElement.getAttribute('data-agy-thread-folder-query') || '';
      if (!cid || !ipcRenderer || typeof ipcRenderer.sendSync !== 'function') return;
      try {
        const resolved = ipcRenderer.sendSync('agy-sidebar-toggle:resolve-thread-folder', cid);
        if (resolved && typeof resolved === 'string') {
          g.document.documentElement.setAttribute('data-agy-thread-folder-result', resolved);
        }
      } catch {}
    });

    g.addEventListener('message', (event) => {
      const data = event && event.data;
      if (data && data.type === OPEN_FOLDER_EVENT && data.folderPath) {
        triggerOpenFolderIpc(data.folderPath, data.cascadeId || null);
      } else if (data && data.type === OPEN_EXTERNAL_EVENT && data.externalUrl) {
        triggerOpenExternalIpc(data.externalUrl);
      }
    });

    g.addEventListener(
      'click',
      (event) => {
        const folderItem =
          event.target && typeof event.target.closest === 'function'
            ? event.target.closest('[data-testid="conversation-open-folder-menu-item"]')
            : null;
        if (folderItem) {
          const folderPath = folderItem.getAttribute('data-folder-path');
          const cascadeId = folderItem.getAttribute('data-cascade-id');
          if (folderPath) {
            triggerOpenFolderIpc(folderPath, cascadeId);
          }
          return;
        }
        const githubItem =
          event.target && typeof event.target.closest === 'function'
            ? event.target.closest('[data-testid="conversation-open-github-menu-item"]')
            : null;
        if (githubItem) {
          const externalUrl = githubItem.getAttribute('data-external-url');
          if (externalUrl) {
            triggerOpenExternalIpc(externalUrl);
          }
        }
      },
      true
    );
  }

  /**
   * Main-World script executed via `webFrame.executeJavaScript`.
   *
   * Why this runs in the main world:
   * Electron's `contextIsolation: true` hides React's `__reactFiber$...` properties from the
   * isolated preload context. Running this bridge in the main world gives direct read access to:
   * 1. `Doc` / `Eoc` fiber props (`cascadeId`) on any open 3-dot conversation menu so we can
   *    resolve its local project folder URI from Redux `store.getState()` and `projectManagementService`,
   *    and inject the `View in File Explorer` menu item only when the thread is tied to a local folder.
   * 2. `cloudCodeService.retrieveUserQuotaSummary` and `modelSelectorContext` (`selectedModel.quotaInfo`)
   *    so we can render and update the always-on Usage Limit pill on the left side of the top-right
   *    3-dot and `Open IDE` toolbar (`[data-testid="pane-titlebar-toolbar"]`).
   */
  function initMainWorldBridge(injectedFeatures) {
    if (window.__AGY_MAIN_WORLD_BRIDGE_ACTIVE__) {
      return;
    }
    window.__AGY_MAIN_WORLD_BRIDGE_ACTIVE__ = true;

    const FEATURES = injectedFeatures && typeof injectedFeatures === 'object' ? injectedFeatures : {};
    const hasFeature = (name) => Boolean(FEATURES[name]);

    const OPEN_FOLDER_TEST_ID = 'conversation-open-folder-menu-item';
    const OPEN_GITHUB_TEST_ID = 'conversation-open-github-menu-item';
    const OPEN_FOLDER_MAIN_EVENT = 'agy-open-folder-request';
    const OPEN_EXTERNAL_MAIN_EVENT = 'agy-open-external-request';
    const RESOLVE_THREAD_FOLDER_MAIN_EVENT = 'agy-resolve-thread-folder-request';
    const USAGE_PILL_TEST_ID = 'header-usage-limit-pill';
    const USAGE_POPOVER_ID = 'agy-usage-limit-popover';
    const VOICE_SWITCH_BTN_TEST_ID = 'agy-voice-switch-here-button';
    const VOICE_DOCK_SWITCH_TEST_ID = 'agy-voice-dock-switch-here';
    const HIDDEN_SEND_ATTR = 'data-agy-hidden-for-voice-switch';
    const FOLDER_OPEN_ICON_PATH =
      'M170-180q-29.15,0-49.58-20.42T100-250V-707.69q0-29.15 21.58-50.73T172.31-780H391.92l80,80H787.69q26.85,0 46.31,17.35T856.54-640H447.38l-80-80H172.31q-5.39,0-8.85,3.46T160-707.69v455.38q0,4.23 2.12,6.92t5.58,4.62L261-552.31H927.31L830.46-229.69q-6.85,22.54-25.65,36.11T763.08-180H170Zm60.54-60H770.77l75.46-252.31H306L230.54-240Zm0,0L306-492.31L230.54-240ZM160-640v-67.69q0-5.39 0-8.85t0-3.46v80Z';
    const GITHUB_ICON_PATH =
      'M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z';

    const threadBrainFolderCache = new Map();

    let cachedReduxStore = null;
    let cachedServices = null;
    let cachedSettingsProvider = null;
    let reduxStoreSubscribed = false;
    let isSyncingConversationOrder = false;
    let lastProcessedSummariesRef = null;
    const activeConversationIds = new Set();
    let lastClickedKebabCascadeId = null;
    let quotaGroupsCache = null;
    let quotaFetchInFlight = null;
    let lastQuotaFetchTs = 0;
    let lastExpiredQuotaRefreshTs = 0;
    let lastHoverRefreshTs = 0;
    let popoverPinnedOpen = false;
    let popoverHoverTimer = null;
    let popoverRefreshStatusTimer = null;

    function getReactFiber(el) {
      if (!el || typeof el !== 'object') return null;
      const keys = Object.keys(el);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (k.indexOf('__reactFiber$') === 0 || k.indexOf('__reactInternalInstance$') === 0) {
          return el[k];
        }
      }
      return null;
    }

    /**
     * Walks up `fiber.return` from any DOM element to collect `cascadeId`, Redux `store`,
     * `services` (`qd.Provider`), and `modelSelector` (`jtc.Provider`).
     */
    function inspectFiberAncestors(el) {
      let fiber = getReactFiber(el);
      let cascadeId = null;
      let modelContext = null;
      let menuContext = null;

      while (fiber) {
        const props = fiber.memoizedProps;
        if (props && typeof props === 'object') {
          if (!cascadeId && typeof props.cascadeId === 'string' && props.cascadeId) {
            cascadeId = props.cascadeId;
          }
          const candidateStore =
            props.store && typeof props.store.getState === 'function'
              ? props.store
              : props.value && props.value.store && typeof props.value.store.getState === 'function'
                ? props.value.store
                : null;
          if (candidateStore && candidateStore !== cachedReduxStore) {
            cachedReduxStore = candidateStore;
            reduxStoreSubscribed = false;
          }
          const candidateServices =
            props.services && props.services.core
              ? props.services
              : props.value && props.value.core && props.value.core.cloudCodeService
                ? props.value
                : null;
          if (candidateServices && candidateServices !== cachedServices) {
            if (cachedServices) {
              quotaGroupsCache = null;
            }
            cachedServices = candidateServices;
          }
          const candidateSettingsProvider =
            props.settingsProvider &&
            typeof props.settingsProvider.getPrefValue === 'function' &&
            typeof props.settingsProvider.setPrefValue === 'function'
              ? props.settingsProvider
              : props.value &&
                  typeof props.value === 'object' &&
                  typeof props.value.getPrefValue === 'function' &&
                  typeof props.value.setPrefValue === 'function'
                ? props.value
                : null;
          if (candidateSettingsProvider && candidateSettingsProvider !== cachedSettingsProvider) {
            cachedSettingsProvider = candidateSettingsProvider;
          }
          if (!modelContext && props.value && typeof props.value === 'object' && ('selectedModel' in props.value || 'modelOptions' in props.value)) {
            modelContext = props.value;
          }
          if (!menuContext && props.value && typeof props.value === 'object' && typeof props.value.setIsOpen === 'function') {
            menuContext = props.value;
          }
        }
        fiber = fiber.return;
      }

      return {
        cascadeId,
        store: cachedReduxStore,
        services: cachedServices,
        modelContext,
        menuContext
      };
    }

    /**
     * Ensures `cachedReduxStore` and `cachedServices` are populated by inspecting mounted elements.
     */
    function ensureCoreContexts() {
      if (cachedReduxStore && cachedServices && cachedSettingsProvider) {
        return;
      }
      const probeSelectors = [
        '[data-testid="model-selector-trigger"]',
        '[data-testid="pane-titlebar-toolbar"]',
        '[data-testid="agent-input-box"]',
        '[data-testid="sidebar-search-button"]',
        '[data-testid="conversation-kebab"]',
        '[data-testid="title-menu-bar"]',
        '.agy-shell'
      ];
      for (let i = 0; i < probeSelectors.length; i++) {
        const el = document.querySelector(probeSelectors[i]);
        if (el) {
          inspectFiberAncestors(el);
          if (cachedReduxStore && cachedServices && cachedSettingsProvider) {
            return;
          }
        }
      }
    }

    /**
     * Extracts a raw URI or path string from a string or URI/Workspace object.
     */
    function extractRawUri(val) {
      if (!val) return null;
      if (typeof val === 'string') return val.trim() || null;
      if (typeof val === 'object') {
        if (typeof val.fsPath === 'string' && val.fsPath) return val.fsPath;
        if (typeof val.workspaceFolderAbsoluteUri === 'string' && val.workspaceFolderAbsoluteUri) {
          return val.workspaceFolderAbsoluteUri;
        }
        if (typeof val.folderUri === 'string' && val.folderUri) return val.folderUri;
        if (typeof val.uri === 'string' && val.uri) return val.uri;
        if (val.scheme === 'file' && typeof val.path === 'string' && val.path) {
          return 'file://' + val.path;
        }
        if (typeof val.toString === 'function') {
          try {
            const str = val.toString();
            if (str && str !== '[object Object]') return str;
          } catch {}
        }
      }
      return null;
    }

    /**
     * Converts a `file://` URI or local Windows/POSIX path into a clean local filesystem path.
     * Returns `null` for remote/cloud URIs (`http://`, `https://`, `abfs://`, `google3://`).
     */
    function toLocalFilesystemPath(input) {
      const raw = extractRawUri(input);
      if (!raw) return null;
      if (/^(https?|abfs|citc|google3|ssh|vscode-remote):\/\//i.test(raw)) {
        return null;
      }
      if (/^file:\/\//i.test(raw)) {
        let stripped = raw.replace(/^file:\/\/\/?/i, '');
        try {
          stripped = decodeURIComponent(stripped);
        } catch {}
        if (/^\/[a-zA-Z]:/.test(stripped)) {
          stripped = stripped.slice(1);
        }
        if (/^[a-zA-Z]:/.test(stripped)) {
          return stripped.replace(/\//g, '\\');
        }
        return '/' + stripped.replace(/^\/+/, '');
      }
      if (/^[a-zA-Z]:[\\/]/.test(raw) || /^\\\\[^\\]+/.test(raw)) {
        return raw.replace(/\//g, '\\');
      }
      if (raw.indexOf('/') === 0 && raw.length > 1) {
        return raw;
      }
      return null;
    }

    /**
     * Recursively scans a project resource protobuf object for any `file://` URI.
     */
    function findLocalUriInResource(obj, depth) {
      if (!obj || depth > 4) return null;
      const direct = toLocalFilesystemPath(obj);
      if (direct) return direct;
      if (typeof obj !== 'object') return null;
      const keys = Object.keys(obj);
      for (let i = 0; i < keys.length; i++) {
        const val = obj[keys[i]];
        const found = findLocalUriInResource(val, depth + 1);
        if (found) return found;
      }
      return null;
    }

    /**
     * Synchronously asks the isolated preload + main process whether `~/.gemini/antigravity/brain/<cascadeId>`
     * exists on disk for a local `No Project` conversation thread.
     */
    function resolveThreadBrainFolderViaBridge(cascadeId) {
      if (!cascadeId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cascadeId)) {
        return null;
      }
      if (threadBrainFolderCache.has(cascadeId)) {
        return threadBrainFolderCache.get(cascadeId) || null;
      }
      let result = null;
      try {
        if (document.documentElement) {
          document.documentElement.setAttribute('data-agy-thread-folder-query', cascadeId);
          document.documentElement.removeAttribute('data-agy-thread-folder-result');
          window.dispatchEvent(new Event(RESOLVE_THREAD_FOLDER_MAIN_EVENT));
          const raw = document.documentElement.getAttribute('data-agy-thread-folder-result');
          document.documentElement.removeAttribute('data-agy-thread-folder-query');
          document.documentElement.removeAttribute('data-agy-thread-folder-result');
          if (raw && raw.trim()) {
            result = raw.trim();
          }
        }
      } catch {}
      if (result) {
        threadBrainFolderCache.set(cascadeId, result);
      }
      return result;
    }

    /**
     * Normalizes a GitHub repository URL or `owner/repo` slug (when `allowSlug === true`)
     * into `https://github.com/owner/repo`.
     */
    function normalizeGitHubRepoUrl(raw, allowSlug) {
      if (!raw) return null;
      let str = typeof raw === 'string' ? raw.trim() : '';
      if (!str && typeof raw === 'object') {
        str = extractRawUri(raw) || '';
      }
      if (!str) return null;

      let m = str.match(/^(?:https?:\/\/|ssh:\/\/git@|git:\/\/)?(?:www\.)?github\.com[:/]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:[/?#].*)?$/i);
      if (m) {
        const owner = m[1];
        const repo = m[2].replace(/\.git$/i, '');
        if (owner && repo && owner.toLowerCase() !== 'settings' && owner.toLowerCase() !== 'orgs') {
          return 'https://github.com/' + owner + '/' + repo;
        }
      }

      if (allowSlug) {
        m = str.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/);
        if (m) {
          return 'https://github.com/' + m[1] + '/' + m[2].replace(/\.git$/i, '');
        }
      }
      return null;
    }

    /**
     * Recursively inspects conversation/project metadata (`summary`, `workspaces`, `remoteResource`)
     * for a linked GitHub repository URL.
     */
    function findGitHubRepoUrlInObject(obj, depth, seen) {
      if (!obj || depth > 5) return null;
      if (typeof obj === 'string') {
        return normalizeGitHubRepoUrl(obj, false);
      }
      if (typeof obj !== 'object') return null;
      const visited = seen || new Set();
      if (visited.has(obj)) return null;
      visited.add(obj);

      if (typeof obj.githubRepo === 'string') {
        const u = normalizeGitHubRepoUrl(obj.githubRepo, true);
        if (u) return u;
      }
      if (typeof obj.github_repo === 'string') {
        const u = normalizeGitHubRepoUrl(obj.github_repo, true);
        if (u) return u;
      }

      const rr =
        obj.remoteResource ||
        (obj.type && obj.type.case === 'remoteResource' && obj.type.value) ||
        null;
      if (rr && typeof rr === 'object') {
        const u = normalizeGitHubRepoUrl(rr.url, false);
        if (u) return u;
        const rrType = String((rr.type || '') + ' ' + (rr.iconUrl || '')).toLowerCase();
        if (typeof rr.resourceId === 'string' && rrType.indexOf('github') !== -1) {
          const slugUrl = normalizeGitHubRepoUrl(rr.resourceId, true);
          if (slugUrl) return slugUrl;
        }
      }

      const directKeys = ['url', 'repoUrl', 'repo_url', 'repositoryUrl', 'repository_url', 'gitRootUri', 'uri'];
      for (let i = 0; i < directKeys.length; i++) {
        const val = obj[directKeys[i]];
        if (typeof val === 'string') {
          const u = normalizeGitHubRepoUrl(val, false);
          if (u) return u;
        }
      }

      const keys = Object.keys(obj);
      for (let i = 0; i < keys.length; i++) {
        const val = obj[keys[i]];
        if (val && typeof val === 'object') {
          const found = findGitHubRepoUrlInObject(val, depth + 1, visited);
          if (found) return found;
        }
      }
      return null;
    }

    /**
     * Resolves a conversation's `cascadeId` to an action target for its 3-dot kebab menu:
     * - Attached local project folder -> `{ kind: 'local', label: 'View in File Explorer', path }`
     * - Local `No Project` thread with an existing `~/.gemini/antigravity/brain/<cascadeId>` folder ->
     *   `{ kind: 'local', label: 'View in File Explorer', path }`
     * - Cloud thread connected to a GitHub repository -> `{ kind: 'github', label: 'Show in GitHub', url }`
     * - Cloud non-project or Cloud thread without a folder or GitHub repository -> `null`
     */
    function resolveConversationOpenTarget(cascadeId) {
      if (!cascadeId) return null;
      ensureCoreContexts();

      const state = cachedReduxStore ? cachedReduxStore.getState() : null;
      const summaries = state && state.trajectorySummaries ? state.trajectorySummaries.summaries : null;
      const extSummaries = state && state.trajectorySummaries ? state.trajectorySummaries.externalSummaries : null;
      const summary = (summaries && summaries[cascadeId]) || (extSummaries && extSummaries[cascadeId]) || null;

      const projectId =
        (summary && summary.trajectoryMetadata && summary.trajectoryMetadata.projectId) ||
        (state &&
          state.newConvoWorkspace &&
          state.newConvoWorkspace.projectIdsByCascadeId &&
          state.newConvoWorkspace.projectIdsByCascadeId[cascadeId]) ||
        null;

      let sidebarProj = null;
      let pmsProject = null;
      if (projectId && projectId !== 'outside-of-project') {
        const sidebarProjects =
          state && state.sidebarProjects && Array.isArray(state.sidebarProjects.projects)
            ? state.sidebarProjects.projects
            : [];
        for (let i = 0; i < sidebarProjects.length; i++) {
          if (sidebarProjects[i] && sidebarProjects[i].id === projectId) {
            sidebarProj = sidebarProjects[i];
            break;
          }
        }
        const pms = cachedServices && cachedServices.core && cachedServices.core.projectManagementService;
        if (pms && typeof pms.getProjectStateProvider === 'function') {
          try {
            const prov = pms.getProjectStateProvider(projectId);
            const projState = prov && typeof prov.getState === 'function' ? prov.getState() : null;
            pmsProject = projState && projState.project ? projState.project : null;
          } catch {}
        }
      }

      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cascadeId);
      const isRemoteBackend =
        pmsProject &&
        typeof pmsProject.backendType !== 'undefined' &&
        pmsProject.backendType !== 0 &&
        pmsProject.backendType !== 1 &&
        pmsProject.backendType !== 'BACKEND_TYPE_UNSPECIFIED' &&
        pmsProject.backendType !== 'BACKEND_TYPE_LOCAL';

      const isExplicitCloud =
        Boolean(summary && (summary.cloud || (summary.trajectoryMetadata && summary.trajectoryMetadata.cloud))) ||
        Boolean(pmsProject && (pmsProject.cloud || pmsProject.remote)) ||
        Boolean(sidebarProj && (sidebarProj.cloud || sidebarProj.remote)) ||
        Boolean(isRemoteBackend);

      let explicitLocalFolder = null;
      if (!isExplicitCloud) {
        const metaUris = summary && summary.trajectoryMetadata && summary.trajectoryMetadata.workspaceUris;
        if (Array.isArray(metaUris)) {
          for (let i = 0; i < metaUris.length && !explicitLocalFolder; i++) {
            explicitLocalFolder = toLocalFilesystemPath(metaUris[i]);
          }
        }
        const workspaces = summary && summary.workspaces;
        if (Array.isArray(workspaces)) {
          for (let i = 0; i < workspaces.length && !explicitLocalFolder; i++) {
            explicitLocalFolder = toLocalFilesystemPath(workspaces[i]);
          }
        }
        const newConvoUris =
          state &&
          state.newConvoWorkspace &&
          state.newConvoWorkspace.workspaceUrisByCascadeId &&
          state.newConvoWorkspace.workspaceUrisByCascadeId[cascadeId];
        if (Array.isArray(newConvoUris)) {
          for (let i = 0; i < newConvoUris.length && !explicitLocalFolder; i++) {
            explicitLocalFolder = toLocalFilesystemPath(newConvoUris[i]);
          }
        }
        if (sidebarProj && Array.isArray(sidebarProj.folderUris)) {
          for (let i = 0; i < sidebarProj.folderUris.length && !explicitLocalFolder; i++) {
            explicitLocalFolder = toLocalFilesystemPath(sidebarProj.folderUris[i]);
          }
        }
        const resources =
          pmsProject && pmsProject.projectResources && pmsProject.projectResources.resources;
        if (Array.isArray(resources)) {
          for (let i = 0; i < resources.length && !explicitLocalFolder; i++) {
            explicitLocalFolder = findLocalUriInResource(resources[i], 0);
          }
        }
      }

      // 1. Local thread with an explicitly attached project/workspace folder stays unchanged.
      if (!isExplicitCloud && explicitLocalFolder) {
        return { kind: 'local', label: 'View in File Explorer', path: explicitLocalFolder };
      }

      // 2. Cloud threads (with or without a project): show `Show in GitHub` only if connected to a GitHub repo.
      const isCloud = isExplicitCloud || !isUuid;
      if (isCloud) {
        const githubUrl =
          findGitHubRepoUrlInObject(summary, 0) ||
          findGitHubRepoUrlInObject(sidebarProj, 0) ||
          findGitHubRepoUrlInObject(pmsProject, 0);
        if (githubUrl) {
          return { kind: 'github', label: 'Show in GitHub', url: githubUrl };
        }
        return null;
      }

      // 3. Local `No Project` thread: open `~/.gemini/antigravity/brain/<cascadeId>` when it exists on disk.
      const brainFolder = resolveThreadBrainFolderViaBridge(cascadeId);
      if (brainFolder) {
        return { kind: 'local', label: 'View in File Explorer', path: brainFolder };
      }
      return null;
    }

    function resolveConversationFolderPath(cascadeId) {
      const target = resolveConversationOpenTarget(cascadeId);
      return target && target.kind === 'local' ? target.path : null;
    }

    /**
     * Tracks the `cascadeId` of whichever conversation 3-dot kebab button was most recently clicked.
     */
    if (hasFeature('viewInFileExplorer')) {
      document.addEventListener(
        'pointerdown',
        (e) => {
          const kebab = e.target && e.target.closest ? e.target.closest('[data-testid="conversation-kebab"]') : null;
          if (kebab) {
            const info = inspectFiberAncestors(kebab);
            if (info.cascadeId) {
              lastClickedKebabCascadeId = info.cascadeId;
            }
          }
        },
        true
      );
    }

    /**
     * Injects `View in File Explorer` (for attached project folders or existing local `No Project`
     * thread folders) or `Show in GitHub` (for Cloud threads tied to a GitHub repo) into any open
     * 3-dot conversation menu.
     */
    function injectOpenInExplorerMenuItem() {
      const anchorItem =
        document.querySelector('[data-testid="conversation-rename-menu-item"]') ||
        document.querySelector('[data-testid="conversation-restore-menu-item"]') ||
        document.querySelector('[data-testid="conversation-delete-menu-item"]');
      if (!anchorItem || !anchorItem.parentElement) {
        return;
      }

      const menuContainer = anchorItem.parentElement;
      if (
        menuContainer.querySelector(
          '[data-testid="' + OPEN_FOLDER_TEST_ID + '"], [data-testid="' + OPEN_GITHUB_TEST_ID + '"]'
        )
      ) {
        return;
      }
      if (menuContainer.getAttribute('data-agy-explorer-checked') === 'true') {
        return;
      }

      const info = inspectFiberAncestors(anchorItem);
      const cascadeId = info.cascadeId || lastClickedKebabCascadeId;
      const target = resolveConversationOpenTarget(cascadeId);

      menuContainer.setAttribute('data-agy-explorer-checked', 'true');
      if (!target) {
        return;
      }

      // Clone the non-destructive menu item classes so the button sits flush with Rename / Pin / Mark Unread
      const nonDestructiveSample =
        menuContainer.querySelector('[data-testid="conversation-rename-menu-item"]') ||
        menuContainer.querySelector('[data-testid="conversation-mark-read-menu-item"]') ||
        anchorItem;

      const btn = document.createElement(nonDestructiveSample.tagName.toLowerCase() === 'button' ? 'button' : 'div');
      if (btn.tagName === 'BUTTON') {
        btn.type = 'button';
      } else {
        btn.setAttribute('role', 'menuitem');
        btn.tabIndex = -1;
      }
      const isGitHub = target.kind === 'github';
      btn.setAttribute('data-testid', isGitHub ? OPEN_GITHUB_TEST_ID : OPEN_FOLDER_TEST_ID);
      if (isGitHub) {
        btn.setAttribute('data-external-url', target.url);
        btn.title = target.url;
      } else {
        btn.setAttribute('data-folder-path', target.path);
        btn.title = target.path;
      }
      btn.setAttribute('data-cascade-id', cascadeId || '');
      const baseClasses = (nonDestructiveSample.className || '')
        .replace(/\btext-destructive\b/g, '')
        .replace(/\bfocus:text-destructive\b/g, '')
        .trim();
      btn.className =
        baseClasses +
        ' hover:bg-secondary hover:text-foreground focus:bg-secondary focus:text-foreground data-[highlighted]:bg-secondary data-[highlighted]:text-foreground';

      const iconSvg = isGitHub
        ? '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" fill="currentColor" class="text-secondary-foreground shrink-0"><path d="' +
          GITHUB_ICON_PATH +
          '"></path></svg>'
        : '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 -960 960 960" fill="currentColor" class="text-secondary-foreground shrink-0"><path d="' +
          FOLDER_OPEN_ICON_PATH +
          '"></path></svg>';
      btn.innerHTML =
        '<span data-icon="" class="flex shrink-0 items-center justify-center">' +
        iconSvg +
        '</span><span class="truncate">' +
        escapeHtml(target.label) +
        '</span>';

      const highlightMenuItem = () => {
        const siblings = menuContainer.querySelectorAll('[data-highlighted]');
        for (let i = 0; i < siblings.length; i++) {
          if (siblings[i] !== btn) {
            siblings[i].removeAttribute('data-highlighted');
          }
        }
        btn.setAttribute('data-highlighted', '');
        if (document.activeElement !== btn) {
          try {
            btn.focus({ preventScroll: true });
          } catch {}
        }
      };

      const unhighlightMenuItem = () => {
        btn.removeAttribute('data-highlighted');
        if (document.activeElement === btn) {
          try {
            btn.blur();
          } catch {}
        }
      };

      btn.addEventListener('pointerenter', highlightMenuItem);
      btn.addEventListener('mouseenter', highlightMenuItem);
      btn.addEventListener('mousemove', highlightMenuItem);
      btn.addEventListener('pointerleave', unhighlightMenuItem);
      btn.addEventListener('mouseleave', unhighlightMenuItem);

      menuContainer.addEventListener('pointermove', (e) => {
        if (e.target && !btn.contains(e.target)) {
          unhighlightMenuItem();
        }
      });

      const activateMenuAction = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (isGitHub) {
          try {
            if (document.documentElement) {
              document.documentElement.setAttribute(
                'data-agy-open-external-payload',
                JSON.stringify({ externalUrl: target.url, cascadeId })
              );
            }
          } catch {}
          window.dispatchEvent(new Event(OPEN_EXTERNAL_MAIN_EVENT));
          try {
            window.postMessage({ type: OPEN_EXTERNAL_MAIN_EVENT, externalUrl: target.url, cascadeId }, '*');
          } catch {}
        } else {
          try {
            if (document.documentElement) {
              document.documentElement.setAttribute(
                'data-agy-open-folder-payload',
                JSON.stringify({ folderPath: target.path, cascadeId })
              );
            }
          } catch {}
          window.dispatchEvent(new Event(OPEN_FOLDER_MAIN_EVENT));
          try {
            window.postMessage({ type: OPEN_FOLDER_MAIN_EVENT, folderPath: target.path, cascadeId }, '*');
          } catch {}
        }
        let closedViaContext = false;
        if (info.menuContext && typeof info.menuContext.setIsOpen === 'function') {
          try {
            info.menuContext.setIsOpen(false);
            closedViaContext = true;
          } catch {}
        }
        if (!closedViaContext) {
          document.dispatchEvent(
            new KeyboardEvent('keydown', {
              key: 'Escape',
              code: 'Escape',
              bubbles: true,
              cancelable: true
            })
          );
        }
      };

      btn.addEventListener('click', activateMenuAction);
      btn.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          activateMenuAction(e);
        }
      });

      if (anchorItem.getAttribute('data-testid') === 'conversation-rename-menu-item') {
        anchorItem.after(btn);
      } else {
        menuContainer.insertBefore(btn, anchorItem);
      }
    }

    /**
     * Converts a protobuf Timestamp (`{ seconds, nanos }`), Date, or ISO string into a JS Date.
     */
    function parseResetDate(resetTime) {
      if (!resetTime) return null;
      if (resetTime instanceof Date) return resetTime;
      if (typeof resetTime === 'string' || typeof resetTime === 'number') {
        const d = new Date(resetTime);
        return isNaN(d.getTime()) ? null : d;
      }
      if (typeof resetTime === 'object' && resetTime.seconds !== undefined) {
        const secs = Number(resetTime.seconds);
        if (!isNaN(secs) && secs > 0) {
          return new Date(secs * 1000);
        }
      }
      return null;
    }

    /**
     * Formats a reset Date into a short countdown string (`2h 14m` or `Resets in 2h 14m`).
     */
    function formatResetCountdown(resetDate, includePrefix) {
      if (!resetDate) return '';
      const diffMs = resetDate.getTime() - Date.now();
      if (diffMs <= 0) return includePrefix ? 'Resets in <1m' : '<1m';
      const totalMins = Math.floor(diffMs / 60000);
      const days = Math.floor(totalMins / 1440);
      const hours = Math.floor((totalMins % 1440) / 60);
      const mins = totalMins % 60;
      const shortStr =
        days > 0
          ? hours > 0
            ? days + 'd ' + hours + 'h'
            : days + 'd'
          : hours > 0
            ? mins > 0
              ? hours + 'h ' + mins + 'm'
              : hours + 'h'
            : mins > 0
              ? mins + 'm'
              : '<1m';
      return includePrefix ? 'Resets in ' + shortStr : shortStr;
    }

    /**
     * Formats a bucket window string (`"daily"`, `"weekly"`, `"5h"`) into a clean label.
     */
    function formatBucketWindow(bucket) {
      if (!bucket) return 'Usage limit';
      const win = String(bucket.window || '').trim().toLowerCase();
      if (win === 'daily') return 'Daily limit';
      if (win === 'weekly') return 'Weekly limit';
      if (/^\d+[smhd]$/.test(win)) return win + ' limit';
      return bucket.displayName || 'Usage limit';
    }

    /**
     * Returns true when any cached quota bucket's reset timestamp has already elapsed (`<= Date.now()`),
     * indicating that `retrieveUserQuotaSummary` should bypass cached language-server state (`forceRefresh = true`).
     */
    function hasExpiredQuotaBucket() {
      if (!Array.isArray(quotaGroupsCache) || quotaGroupsCache.length === 0) return false;
      const now = Date.now();
      for (let i = 0; i < quotaGroupsCache.length; i++) {
        const grp = quotaGroupsCache[i];
        const buckets = grp && Array.isArray(grp.buckets) ? grp.buckets : [];
        for (let j = 0; j < buckets.length; j++) {
          const b = buckets[j];
          if (!b || b.disabled) continue;
          const rDate = parseResetDate(b.resetTime);
          if (rDate && rDate.getTime() <= now) {
            return true;
          }
        }
      }
      return false;
    }

    /**
     * Fetches quota groups from `cloudCodeService.retrieveUserQuotaSummary`.
     */
    function fetchQuotaGroups(forceRefresh) {
      ensureCoreContexts();
      const now = Date.now();
      if (!forceRefresh && quotaGroupsCache && now - lastQuotaFetchTs < 45000) {
        return Promise.resolve(quotaGroupsCache);
      }
      if (quotaFetchInFlight && !forceRefresh) {
        return quotaFetchInFlight;
      }

      const ccs = cachedServices && cachedServices.core && cachedServices.core.cloudCodeService;
      if (!ccs || typeof ccs.retrieveUserQuotaSummary !== 'function') {
        return Promise.resolve(quotaGroupsCache || []);
      }

      lastQuotaFetchTs = now;
      const requestPromise = Promise.resolve()
        .then(() => ccs.retrieveUserQuotaSummary(undefined, Boolean(forceRefresh)))
        .then((res) => {
          const groups = (res && res.response && Array.isArray(res.response.groups) ? res.response.groups : []).filter(
            (gItem) => gItem && Array.isArray(gItem.buckets) && gItem.buckets.length > 0
          );
          quotaGroupsCache = groups;
          if (quotaFetchInFlight === requestPromise) {
            quotaFetchInFlight = null;
          }
          updateUsageLimitPillUI();
          return groups;
        })
        .catch(() => {
          if (quotaFetchInFlight === requestPromise) {
            quotaFetchInFlight = null;
          }
          return quotaGroupsCache || [];
        });

      quotaFetchInFlight = requestPromise;
      return requestPromise;
    }

    function escapeHtml(str) {
      if (str === null || str === undefined) return '';
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    /**
     * Checks whether a group/bucket/model name belongs to Gemini (including Carbon / Argon codenames)
     * vs Claude/other models.
     */
    function isGeminiText(str) {
      if (!str) return false;
      const s = String(str).toLowerCase();
      return (
        s.indexOf('gemini') !== -1 ||
        /\b(carbon|argon|m417|m418|m419|m427|m437|m438|m670)\b/.test(s)
      );
    }

    function detectGeminiSubTier(str) {
      if (!str) return null;
      const s = String(str).toLowerCase();
      if (/\b(carbon|m427|m437|m438|m670)\b/.test(s)) return 'carbon';
      if (/\b(argon|m417|m418|m419)\b/.test(s)) return 'argon';
      if (s.indexOf('flash') !== -1) return 'flash';
      if (s.indexOf('pro') !== -1) return 'pro';
      return null;
    }

    function isNonGeminiText(str) {
      if (!str) return false;
      const s = String(str).toLowerCase();
      return (
        /\b(claude|anthropic|gpt|openai|sonnet|opus|haiku|oss|llama|mistral|deepseek)\b/.test(s) ||
        /other\s*-?\s*models?/.test(s)
      );
    }

    /**
     * Collects Gemini 5-hour and 7-day (weekly) quota summaries for the top-bar pill
     * while retaining all quota buckets (Gemini Carbon/Argon/Pro/Flash + Claude/other models) in `rows`.
     */
    function collectUsageSummary() {
      let selectedModel = null;
      let modelOptions = [];
      const triggers = document.querySelectorAll('[data-testid="model-selector-trigger"]');
      const activeEl = document.activeElement;
      let triggerEl = triggers.length > 0 ? triggers[triggers.length - 1] : null;
      if (activeEl && triggers.length > 1) {
        for (let i = 0; i < triggers.length; i++) {
          const pane = triggers[i].closest('.agy-sheet, [data-pane-id]');
          if (pane && pane.contains(activeEl)) {
            triggerEl = triggers[i];
            break;
          }
        }
      }
      if (triggerEl) {
        const info = inspectFiberAncestors(triggerEl);
        if (info.modelContext) {
          selectedModel = info.modelContext.selectedModel || null;
          modelOptions = Array.isArray(info.modelContext.modelOptions) ? info.modelContext.modelOptions : [];
        }
      }

      const selectedModelText = selectedModel
        ? String((selectedModel.label || '') + ' ' + (selectedModel.modelId || '') + ' ' + (selectedModel.value || ''))
        : '';
      const selectedIsGemini =
        selectedModel && isGeminiText(selectedModelText) && !isNonGeminiText(selectedModelText);
      const selectedGeminiTier = selectedIsGemini
        ? detectGeminiSubTier(selectedModelText) || 'pro'
        : 'pro';

      const rows = [];
      let primaryFraction = null;
      let primaryResetDate = null;
      let primaryLabel = 'Gemini (5h limit)';
      let fallbackPrimaryFraction = null;
      let fallbackPrimaryResetDate = null;
      let fallbackPrimaryLabel = 'Gemini (5h limit)';
      let fallbackPrimaryIsExplicit = false;

      let weeklyFraction = null;
      let weeklyResetDate = null;
      let weeklyLabel = 'Gemini (7d limit)';
      let fallbackWeeklyFraction = null;
      let fallbackWeeklyResetDate = null;
      let fallbackWeeklyLabel = 'Gemini (7d limit)';
      let fallbackWeeklyIsExplicit = false;
      let hasExpiredBucket = false;

      // Third-party (Claude / GPT / other non-Gemini) buckets. The pill swaps to these only when
      // the Gemini quota is exhausted, so the user can see what they still have left to work with.
      const thirdPartyBuckets = [];

      if (Array.isArray(quotaGroupsCache) && quotaGroupsCache.length > 0) {
        for (let i = 0; i < quotaGroupsCache.length; i++) {
          const grp = quotaGroupsCache[i];
          if (!grp) continue;
          const grpText = String((grp.displayName || '') + ' ' + (grp.description || '')).toLowerCase();
          const grpIsGemini = isGeminiText(grpText);
          const grpIsNonGemini = isNonGeminiText(grpText);

          const rawBuckets = Array.isArray(grp.buckets) ? grp.buckets : [];
          const validBuckets = [];
          for (let j = 0; j < rawBuckets.length; j++) {
            const b = rawBuckets[j];
            if (!b || b.disabled) continue;
            const bText = String(
              (b.displayName || '') + ' ' + (b.bucketId || '') + ' ' + (b.description || '')
            ).toLowerCase();
            const isNonGeminiBucket = (grpIsNonGemini && !grpIsGemini) || isNonGeminiText(bText);
            validBuckets.push({
              bucket: b,
              isNonGeminiBucket,
              isExplicitGemini: !isNonGeminiBucket && (grpIsGemini || isGeminiText(bText))
            });
          }

          if (validBuckets.length === 0) continue;

          for (let j = 0; j < validBuckets.length; j++) {
            const b = validBuckets[j].bucket;
            const isNonGeminiBucket = validBuckets[j].isNonGeminiBucket;
            const isExplicitGemini = validBuckets[j].isExplicitGemini;
            const frac =
              b && b.remaining && b.remaining.case === 'remainingFraction' && typeof b.remaining.value === 'number'
                ? b.remaining.value
                : typeof b.remainingFraction === 'number'
                  ? b.remainingFraction
                  : null;
            const rDate = parseResetDate(b.resetTime);
            if (rDate && rDate.getTime() <= Date.now()) {
              hasExpiredBucket = true;
            }
            const winStr = String((b && b.window) || '').trim().toLowerCase();
            const metaStr = String(
              grpText +
                ' ' +
                ((b && b.displayName) || '') +
                ' ' +
                ((b && b.bucketId) || '') +
                ' ' +
                ((b && b.description) || '') +
                ' ' +
                winStr
            ).toLowerCase();

            const isExplicitWeekly =
              winStr === 'weekly' ||
              winStr === '7d' ||
              winStr === '1w' ||
              winStr === '168h' ||
              /^([2-9]|\d{2,})d$/.test(winStr) ||
              metaStr.indexOf('week') !== -1 ||
              metaStr.indexOf('7d') !== -1 ||
              metaStr.indexOf('7 day') !== -1 ||
              metaStr.indexOf('7-day') !== -1 ||
              metaStr.indexOf('168h') !== -1;

            const isExplicitFiveHour =
              winStr === '5h' ||
              winStr === 'daily' ||
              metaStr.indexOf('5h') !== -1 ||
              metaStr.indexOf('5 hour') !== -1 ||
              metaStr.indexOf('5-hour') !== -1;

            const isWeeklyBucket =
              isExplicitWeekly ||
              (!isExplicitFiveHour && Boolean(rDate && rDate.getTime() - Date.now() > 6 * 3600 * 1000));

            const bucketTier = detectGeminiSubTier(metaStr);
            const matchesPreferredTier =
              isExplicitGemini &&
              (bucketTier === selectedGeminiTier ||
                (bucketTier === 'pro' && (selectedGeminiTier === 'carbon' || selectedGeminiTier === 'argon')) ||
                bucketTier === null);

            const isExactSubTierMatch = isExplicitGemini && bucketTier === selectedGeminiTier;

            const title = grp.displayName
              ? validBuckets.length > 1
                ? grp.displayName + ' (' + formatBucketWindow(b) + ')'
                : grp.displayName
              : b.displayName || formatBucketWindow(b);

            rows.push({
              title,
              fraction: frac,
              resetDate: rDate,
              isWeekly: isWeeklyBucket,
              isExplicitGemini,
              isNonGeminiBucket,
              subtext: formatResetCountdown(rDate, true) || b.description || ''
            });

            // Collect third-party buckets; the 5h and weekly pair is chosen after the loop.
            if (isNonGeminiBucket && frac !== null) {
              thirdPartyBuckets.push({
                fraction: frac,
                resetDate: rDate,
                label: title,
                group: grp.displayName || '',
                isWeekly: isWeeklyBucket
              });
            }

            // Top-bar pill tracks Gemini 5-hour and 7-day buckets, preferring exact Carbon/Argon/Pro/Flash matches
            if (!isNonGeminiBucket && frac !== null) {
              if (isWeeklyBucket) {
                if (matchesPreferredTier && (weeklyFraction === null || isExactSubTierMatch)) {
                  weeklyFraction = frac;
                  weeklyResetDate = rDate;
                  weeklyLabel = title;
                }
                if (isExplicitGemini && (!fallbackWeeklyIsExplicit || fallbackWeeklyFraction === null)) {
                  fallbackWeeklyFraction = frac;
                  fallbackWeeklyResetDate = rDate;
                  fallbackWeeklyLabel = title;
                  fallbackWeeklyIsExplicit = true;
                } else if (!isExplicitGemini && !fallbackWeeklyIsExplicit && fallbackWeeklyFraction === null) {
                  fallbackWeeklyFraction = frac;
                  fallbackWeeklyResetDate = rDate;
                  fallbackWeeklyLabel = title;
                }
              } else {
                if (matchesPreferredTier && (primaryFraction === null || isExactSubTierMatch)) {
                  primaryFraction = frac;
                  primaryResetDate = rDate;
                  primaryLabel = title;
                }
                if (isExplicitGemini && (!fallbackPrimaryIsExplicit || fallbackPrimaryFraction === null)) {
                  fallbackPrimaryFraction = frac;
                  fallbackPrimaryResetDate = rDate;
                  fallbackPrimaryLabel = title;
                  fallbackPrimaryIsExplicit = true;
                } else if (!isExplicitGemini && !fallbackPrimaryIsExplicit && fallbackPrimaryFraction === null) {
                  fallbackPrimaryFraction = frac;
                  fallbackPrimaryResetDate = rDate;
                  fallbackPrimaryLabel = title;
                }
              }
            }
          }
        }
      }

      if (primaryFraction === null && fallbackPrimaryFraction !== null) {
        primaryFraction = fallbackPrimaryFraction;
        primaryResetDate = fallbackPrimaryResetDate;
        primaryLabel = fallbackPrimaryLabel;
      }

      if (weeklyFraction === null && fallbackWeeklyFraction !== null) {
        weeklyFraction = fallbackWeeklyFraction;
        weeklyResetDate = fallbackWeeklyResetDate;
        weeklyLabel = fallbackWeeklyLabel;
      }

      // Auto-refresh expired quota windows (`Resets in <1m`) via `forceRefresh = true`, throttled to once per 15s
      if (hasExpiredBucket && !quotaFetchInFlight && Date.now() - lastExpiredQuotaRefreshTs > 15000) {
        lastExpiredQuotaRefreshTs = Date.now();
        setTimeout(() => {
          fetchQuotaGroups(true);
        }, 250);
      }

      // Only fall back to `selectedModel.quotaInfo` before `quotaGroupsCache` populates Gemini buckets;
      // `selectedModel.quotaInfo` holds the most restrictive window across all buckets (often the weekly limit),
      // so overwriting `primaryFraction` with it would duplicate the weekly quota into the 5-hour slot.
      if (
        primaryFraction === null &&
        weeklyFraction === null &&
        selectedIsGemini &&
        selectedModel.quotaInfo &&
        typeof selectedModel.quotaInfo.remainingFraction === 'number'
      ) {
        const modelResetDate = parseResetDate(selectedModel.quotaInfo.resetTime);
        const modelIsWeekly = Boolean(modelResetDate && modelResetDate.getTime() - Date.now() > 6 * 3600 * 1000);
        if (modelIsWeekly) {
          weeklyFraction = selectedModel.quotaInfo.remainingFraction;
          weeklyResetDate = modelResetDate;
          weeklyLabel = selectedModel.label;
        } else {
          primaryFraction = selectedModel.quotaInfo.remainingFraction;
          primaryResetDate = modelResetDate;
          primaryLabel = selectedModel.label;
        }
      }

      if (rows.length === 0 && modelOptions.length > 0) {
        const seenLabels = new Set();
        for (let i = 0; i < modelOptions.length; i++) {
          const m = modelOptions[i];
          if (!m || !m.label || seenLabels.has(m.label)) continue;
          if (m.quotaInfo && typeof m.quotaInfo.remainingFraction === 'number') {
            seenLabels.add(m.label);
            const rDate = parseResetDate(m.quotaInfo.resetTime);
            const mIsWeekly = Boolean(rDate && rDate.getTime() - Date.now() > 6 * 3600 * 1000);
            const mIsGemini = isGeminiText(m.label) && !isNonGeminiText(m.label);
            rows.push({
              title: m.label,
              fraction: m.quotaInfo.remainingFraction,
              resetDate: rDate,
              isWeekly: mIsWeekly,
              isExplicitGemini: mIsGemini,
              isNonGeminiBucket: !mIsGemini,
              subtext: formatResetCountdown(rDate, true)
            });
            if (mIsGemini && !selectedIsGemini) {
              if (mIsWeekly && weeklyFraction === null) {
                weeklyFraction = m.quotaInfo.remainingFraction;
                weeklyResetDate = rDate;
                weeklyLabel = m.label;
              } else if (!mIsWeekly && primaryFraction === null) {
                primaryFraction = m.quotaInfo.remainingFraction;
                primaryResetDate = rDate;
                primaryLabel = m.label;
              }
            }
          }
        }
      }

      // Gemini exhausted -> swap the pill to the third-party bucket.
      // Gemini counts as exhausted when EITHER its 5h or weekly window shows 0% (rounded), because
      // either one blocks Gemini models. The swap undoes itself on the next refresh after Gemini
      // resets, since the expired-bucket auto-refresh above re-fetches quota at reset time.
      const isEmpty = (f) => typeof f === 'number' && Math.round(f * 100) <= 0;
      const geminiExhausted = isEmpty(primaryFraction) || isEmpty(weeklyFraction);
      let showingThirdParty = false;
      let thirdPartyGroup = '';
      if (geminiExhausted && thirdPartyBuckets.length > 0) {
        // Anchor on the first third-party group, then take its 5h and weekly buckets so the pill
        // never mixes limits from two different providers.
        thirdPartyGroup = thirdPartyBuckets[0].group;
        const sameGroup = thirdPartyBuckets.filter((t) => t.group === thirdPartyGroup);
        const tpPrimary = sameGroup.find((t) => !t.isWeekly) || null;
        const tpWeekly = sameGroup.find((t) => t.isWeekly) || null;
        showingThirdParty = true;
        primaryFraction = tpPrimary ? tpPrimary.fraction : null;
        primaryResetDate = tpPrimary ? tpPrimary.resetDate : null;
        primaryLabel = tpPrimary ? tpPrimary.label : thirdPartyGroup;
        weeklyFraction = tpWeekly ? tpWeekly.fraction : null;
        weeklyResetDate = tpWeekly ? tpWeekly.resetDate : null;
        weeklyLabel = tpWeekly ? tpWeekly.label : thirdPartyGroup;
      }

      // Order Gemini rows before non-Gemini rows, and within each group order 5h limits before Weekly limits
      // so the popover matches the top-bar pill's left-to-right `5h | Weekly` layout.
      rows.sort((a, b) => {
        if (Boolean(a.isExplicitGemini) !== Boolean(b.isExplicitGemini)) {
          return a.isExplicitGemini ? -1 : 1;
        }
        if (Boolean(a.isWeekly) !== Boolean(b.isWeekly)) {
          return a.isWeekly ? 1 : -1;
        }
        return 0;
      });

      // Read context window usage from active pane indicator
      let contextPct = null;
      const indicators = document.querySelectorAll('[data-testid="context-usage-indicator"]');
      let ctxIndicator = indicators.length > 0 ? indicators[indicators.length - 1] : null;
      if (activeEl && indicators.length > 1) {
        for (let i = 0; i < indicators.length; i++) {
          const pane = indicators[i].closest('.agy-sheet, [data-pane-id]');
          if (pane && pane.contains(activeEl)) {
            ctxIndicator = indicators[i];
            break;
          }
        }
      }
      if (ctxIndicator && ctxIndicator.textContent) {
        const m = ctxIndicator.textContent.match(/(\d+)\s*%/);
        if (m) {
          contextPct = Number(m[1]);
        }
      }

      return {
        selectedModelLabel: showingThirdParty
          ? thirdPartyGroup
          : selectedIsGemini
            ? selectedModel.label
            : primaryLabel,
        primaryFraction,
        primaryResetDate,
        primaryLabel,
        weeklyFraction,
        weeklyResetDate,
        weeklyLabel,
        showingThirdParty,
        thirdPartyGroup,
        rows,
        contextPct
      };
    }

    /**
     * Formats a quota `remainingFraction` (0..1) as a percentage string with up to two
     * decimal places (e.g. `0.9753 -> "97.53"`), clamping 32-bit float noise cleanly and
     * omitting `.00` on exact whole numbers (`100`, `0`, or integer steps).
     */
    function formatQuotaPct(fraction) {
      if (typeof fraction !== 'number' || !isFinite(fraction)) return '0';
      const clamped = Math.max(0, Math.min(1, fraction));
      const basisPoints = Math.round(clamped * 10000);
      if (basisPoints <= 0) return '0';
      if (basisPoints >= 10000) return '100';
      if (basisPoints % 100 === 0) return String(basisPoints / 100);
      return (basisPoints / 100).toFixed(2);
    }

    /**
     * Builds the `14x14` SVG circular progress ring matching Antigravity's `Pub` component.
     */
    function buildQuotaRingSvg(fraction, sizePx) {
      const sz = sizePx || 14;
      const r = 5.5;
      const circum = 2 * Math.PI * r;
      const clamped = typeof fraction === 'number' ? Math.max(0, Math.min(1, fraction)) : 1;
      const offset = circum - clamped * circum;
      const color =
        typeof fraction !== 'number'
          ? 'currentColor'
          : fraction < 0.1
            ? '#ef4444'
            : fraction < 0.25
              ? '#eab308'
              : '#22c55e';

      return (
        '<svg aria-hidden="true" width="' +
        sz +
        '" height="' +
        sz +
        '" viewBox="0 0 16 16" class="shrink-0 -rotate-90">' +
        '<circle cx="8" cy="8" r="' +
        r +
        '" fill="transparent" stroke="currentColor" stroke-opacity="0.25" stroke-width="2"></circle>' +
        '<circle cx="8" cy="8" r="' +
        r +
        '" fill="transparent" stroke="' +
        color +
        '" stroke-width="2.2" stroke-dasharray="' +
        circum.toFixed(2) +
        '" stroke-dashoffset="' +
        offset.toFixed(2) +
        '" stroke-linecap="round"></circle>' +
        '</svg>'
      );
    }

    function setPopoverRefreshBtnState(state) {
      const popover = document.getElementById(USAGE_POPOVER_ID);
      const refreshBtn = popover ? popover.querySelector('[data-action="refresh-quota"]') : null;
      if (!refreshBtn) return;
      if (popoverRefreshStatusTimer) {
        clearTimeout(popoverRefreshStatusTimer);
        popoverRefreshStatusTimer = null;
      }
      if (state === 'refreshing') {
        refreshBtn.disabled = true;
        refreshBtn.textContent = 'Refreshing...';
        refreshBtn.setAttribute('data-refresh-state', 'refreshing');
      } else if (state === 'updated') {
        refreshBtn.disabled = false;
        refreshBtn.textContent = 'Updated';
        refreshBtn.setAttribute('data-refresh-state', 'updated');
        popoverRefreshStatusTimer = setTimeout(() => {
          popoverRefreshStatusTimer = null;
          setPopoverRefreshBtnState('idle');
        }, 900);
      } else {
        refreshBtn.disabled = false;
        refreshBtn.textContent = 'Refresh';
        refreshBtn.removeAttribute('data-refresh-state');
      }
    }

    /**
     * Renders or updates the floating Usage Limit breakdown popover.
     * Keeps the header and `Refresh` button persistent across re-renders so background or
     * hover quota updates never tear out the button mid-click.
     */
    function renderUsagePopover(anchorBtn) {
      let popover = document.getElementById(USAGE_POPOVER_ID);
      if (!popover) {
        popover = document.createElement('div');
        popover.id = USAGE_POPOVER_ID;
        popover.style.webkitAppRegion = 'no-drag';
        popover.innerHTML =
          '<div class="agy-up-header">' +
          '<span class="agy-up-title">Usage Limits</span>' +
          '<button type="button" class="agy-up-refresh" data-action="refresh-quota" title="Refresh usage limits (left-click or hover pill)">Refresh</button>' +
          '</div>' +
          '<div class="agy-up-body" data-agy-up-body="true"></div>';

        const persistentRefreshBtn = popover.querySelector('[data-action="refresh-quota"]');
        if (persistentRefreshBtn) {
          persistentRefreshBtn.style.webkitAppRegion = 'no-drag';
        }

        popover.addEventListener('mouseenter', () => {
          if (popoverHoverTimer) {
            clearTimeout(popoverHoverTimer);
            popoverHoverTimer = null;
          }
        });
        popover.addEventListener('mouseleave', () => {
          if (!popoverPinnedOpen) {
            scheduleHideUsagePopover();
          }
        });
        popover.addEventListener('mousedown', (e) => {
          const refreshEl =
            e.target && typeof e.target.closest === 'function'
              ? e.target.closest('[data-action="refresh-quota"]')
              : null;
          if (refreshEl) {
            e.preventDefault();
            e.stopPropagation();
          }
        });
        popover.addEventListener('click', (e) => {
          const refreshEl =
            e.target && typeof e.target.closest === 'function'
              ? e.target.closest('[data-action="refresh-quota"]')
              : null;
          if (!refreshEl) return;
          e.preventDefault();
          e.stopPropagation();
          if (refreshEl.disabled) return;
          const liveAnchor =
            (anchorBtn && anchorBtn.isConnected ? anchorBtn : null) ||
            document.querySelector('button[data-testid="' + USAGE_PILL_TEST_ID + '"]');
          triggerPillQuotaRefresh(liveAnchor, true);
        });
        document.body.appendChild(popover);
      }

      const bodyEl = popover.querySelector('[data-agy-up-body="true"]');
      if (!bodyEl) return;

      const summary = collectUsageSummary();
      let html = '';

      if (summary.rows.length > 0) {
        html += '<div class="agy-up-list">';
        for (let i = 0; i < summary.rows.length; i++) {
          const row = summary.rows[i];
          const pctText = typeof row.fraction === 'number' ? formatQuotaPct(row.fraction) + '% left' : 'Active';
          html +=
            '<div class="agy-up-row">' +
            '<div class="agy-up-row-top">' +
            '<span class="agy-up-row-name">' +
            escapeHtml(row.title) +
            '</span>' +
            '<span class="agy-up-row-pct">' +
            escapeHtml(pctText) +
            buildQuotaRingSvg(row.fraction, 14) +
            '</span>' +
            '</div>' +
            (row.subtext ? '<div class="agy-up-row-sub">' + escapeHtml(row.subtext) + '</div>' : '') +
            '</div>';
        }
        html += '</div>';
      } else if (typeof summary.primaryFraction === 'number' || typeof summary.weeklyFraction === 'number') {
        const singleFrac =
          typeof summary.primaryFraction === 'number' ? summary.primaryFraction : summary.weeklyFraction;
        const singleReset =
          typeof summary.primaryFraction === 'number' ? summary.primaryResetDate : summary.weeklyResetDate;
        const pct = formatQuotaPct(singleFrac);
        const sub = formatResetCountdown(singleReset, true);
        html +=
          '<div class="agy-up-list">' +
          '<div class="agy-up-row">' +
          '<div class="agy-up-row-top">' +
          '<span class="agy-up-row-name">' +
          escapeHtml(summary.selectedModelLabel || 'Current Model') +
          '</span>' +
          '<span class="agy-up-row-pct">' +
          pct +
          '% left' +
          buildQuotaRingSvg(singleFrac, 14) +
          '</span>' +
          '</div>' +
          (sub ? '<div class="agy-up-row-sub">' + escapeHtml(sub) + '</div>' : '') +
          '</div>' +
          '</div>';
      } else {
        html +=
          '<div class="agy-up-empty">' +
          escapeHtml(
            summary.selectedModelLabel
              ? summary.selectedModelLabel + ' (100% quota available)'
              : '100% quota available'
          ) +
          '</div>';
      }

      if (summary.contextPct !== null) {
        html +=
          '<div class="agy-up-footer">' +
          '<span>Active thread context window</span>' +
          '<span class="tabular-nums">' +
          summary.contextPct +
          '% used</span>' +
          '</div>';
      }

      bodyEl.innerHTML = html;

      const resolvedAnchor =
        anchorBtn && anchorBtn.isConnected
          ? anchorBtn
          : document.querySelector('button[data-testid="' + USAGE_PILL_TEST_ID + '"]');
      if (resolvedAnchor) {
        const rect = resolvedAnchor.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const topPx = Math.round(rect.bottom + 6);
          const popWidth = popover.offsetWidth || 364;
          const maxRight = Math.max(8, window.innerWidth - popWidth - 8);
          const rightPx = Math.max(8, Math.min(maxRight, Math.round(window.innerWidth - rect.right)));
          popover.style.top = topPx + 'px';
          popover.style.right = rightPx + 'px';
        }
      }
      popover.setAttribute('data-visible', 'true');
    }

    function scheduleHideUsagePopover() {
      if (popoverHoverTimer) clearTimeout(popoverHoverTimer);
      popoverHoverTimer = setTimeout(() => {
        const popover = document.getElementById(USAGE_POPOVER_ID);
        if (popover) {
          popover.setAttribute('data-visible', 'false');
        }
        popoverPinnedOpen = false;
      }, 220);
    }

    /**
     * Updates the text and progress rings inside all mounted `[data-testid="header-usage-limit-pill"]` buttons,
     * showing both the primary (5-hour) window and the weekly window side-by-side.
     */
    function updateUsageLimitPillUI() {
      const pills = document.querySelectorAll('button[data-testid="' + USAGE_PILL_TEST_ID + '"]');
      if (pills.length === 0) return;

      const summary = collectUsageSummary();
      const hasPrimary = typeof summary.primaryFraction === 'number';
      const hasWeekly = typeof summary.weeklyFraction === 'number';

      // When both 5h and Weekly buckets exist, display `5h | Weekly` side-by-side.
      // When only a Weekly bucket exists (e.g. cold boot before quotaGroupsCache loads), display it alone
      // rather than fabricating a 100% primary slot or duplicating the weekly bucket.
      const leftFrac = hasPrimary ? summary.primaryFraction : hasWeekly ? summary.weeklyFraction : 1;
      const leftResetDate = hasPrimary
        ? summary.primaryResetDate
        : hasWeekly
          ? summary.weeklyResetDate
          : null;
      const showWeeklySlot = hasPrimary && hasWeekly;

      const pct = formatQuotaPct(leftFrac);
      const resetShort = formatResetCountdown(leftResetDate, false);
      const primaryText = resetShort
        ? pct + '% \u00b7 ' + resetShort
        : !hasPrimary && hasWeekly
          ? pct + '% \u00b7 Wk'
          : pct + '% left';

      const weeklyFrac = showWeeklySlot ? summary.weeklyFraction : 1;
      const weeklyPct = formatQuotaPct(weeklyFrac);
      const weeklyResetShort = formatResetCountdown(summary.weeklyResetDate, false);
      const weeklyText = showWeeklySlot
        ? weeklyResetShort
          ? weeklyPct + '% \u00b7 ' + weeklyResetShort
          : weeklyPct + '% \u00b7 Wk'
        : '';

      // Short provider tag shown at the left of the pill while it displays third-party quota,
      // e.g. "Claude and GPT models" -> "Claude/GPT". Keeps the pill narrow in the title bar.
      let providerTag = '';
      if (summary.showingThirdParty) {
        const g = String(summary.thirdPartyGroup || '').toLowerCase();
        const names = [];
        if (g.indexOf('claude') !== -1) names.push('Claude');
        if (g.indexOf('gpt') !== -1) names.push('GPT');
        providerTag = names.length > 0 ? names.join('/') : 'Other';
      }

      const stateSignature =
        primaryText + '|' + weeklyText + '|' + (summary.selectedModelLabel || '') + '|' + providerTag;

      for (let i = 0; i < pills.length; i++) {
        const pill = pills[i];
        if (pill.getAttribute('data-usage-sig') === stateSignature && pill.childElementCount > 0) {
          continue;
        }
        pill.setAttribute('data-usage-sig', stateSignature);
        pill.setAttribute('data-provider', summary.showingThirdParty ? 'third-party' : 'gemini');
        pill.title = summary.showingThirdParty
          ? 'Gemini quota is used up. Showing ' + (summary.thirdPartyGroup || 'third-party') + ' limits until Gemini resets.'
          : '';
        pill.setAttribute(
          'aria-label',
          'Usage limit: ' +
            primaryText +
            (weeklyText ? ' | Weekly: ' + weeklyText : '') +
            (summary.selectedModelLabel ? ' (' + summary.selectedModelLabel + ')' : '')
        );

        let inner = providerTag
          ? '<span class="agy-usage-provider-tag">' + escapeHtml(providerTag) + '</span>'
          : '';
        inner +=
          '<span class="inline-flex items-center gap-1.5">' +
          buildQuotaRingSvg(leftFrac, 14) +
          '<span class="tabular-nums leading-none">' +
          escapeHtml(primaryText) +
          '</span>' +
          '</span>';

        if (showWeeklySlot) {
          inner +=
            '<span aria-hidden="true" class="h-3.5 w-px bg-border mx-0.5 shrink-0"></span>' +
            '<span class="inline-flex items-center gap-1.5">' +
            buildQuotaRingSvg(weeklyFrac, 14) +
            '<span class="tabular-nums leading-none">' +
            escapeHtml(weeklyText) +
            '</span>' +
            '</span>';
        }

        pill.innerHTML = inner;
      }

      const openPopover = document.getElementById(USAGE_POPOVER_ID);
      if (openPopover && openPopover.getAttribute('data-visible') === 'true') {
        renderUsagePopover(pills[0]);
      }
    }

    /**
     * Forces an immediate live quota fetch (`fetchQuotaGroups(true)`) with a brief spin animation
     * on the pill's SVG progress rings, without toggling or pinning the breakdown popover.
     */
    function triggerPillQuotaRefresh(anchorBtn, fromPopoverBtn) {
      const pills = document.querySelectorAll('button[data-testid="' + USAGE_PILL_TEST_ID + '"]');
      for (let i = 0; i < pills.length; i++) {
        pills[i].setAttribute('data-refreshing', 'true');
      }
      if (fromPopoverBtn) {
        setPopoverRefreshBtnState('refreshing');
      }
      const minSpinDelay = new Promise((resolve) => setTimeout(resolve, 450));
      Promise.all([fetchQuotaGroups(true), minSpinDelay]).finally(() => {
        const currentPills = document.querySelectorAll('button[data-testid="' + USAGE_PILL_TEST_ID + '"]');
        for (let i = 0; i < currentPills.length; i++) {
          currentPills[i].removeAttribute('data-refreshing');
          currentPills[i].removeAttribute('data-usage-sig');
        }
        updateUsageLimitPillUI();
        const popover = document.getElementById(USAGE_POPOVER_ID);
        if (popover && popover.getAttribute('data-visible') === 'true') {
          renderUsagePopover(anchorBtn || currentPills[0] || null);
        }
        if (fromPopoverBtn) {
          setPopoverRefreshBtnState('updated');
        }
      });
    }

    /**
     * Creates a `button[data-testid="header-usage-limit-pill"]` styled flush with `Open IDE` (`h-7`).
     * Refreshes live quota on hover (1s cooldown) and immediately on left-click (plus middle-click / Alt+Click).
     */
    function createUsageLimitPill() {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('data-testid', USAGE_PILL_TEST_ID);
      btn.className =
        'flex items-center gap-1.5 px-2 h-7 border border-border rounded-md transition-colors text-[12px] whitespace-nowrap hover:bg-secondary text-secondary-foreground hover:text-foreground cursor-pointer select-none outline-none shrink-0';
      btn.style.webkitAppRegion = 'no-drag';

      btn.addEventListener('mouseenter', () => {
        if (popoverHoverTimer) {
          clearTimeout(popoverHoverTimer);
          popoverHoverTimer = null;
        }
        renderUsagePopover(btn);
        const now = Date.now();
        if (!btn.hasAttribute('data-refreshing') && now - lastHoverRefreshTs > 1000) {
          lastHoverRefreshTs = now;
          triggerPillQuotaRefresh(btn);
        }
      });
      btn.addEventListener('mouseleave', () => {
        if (!popoverPinnedOpen) {
          scheduleHideUsagePopover();
        }
      });
      btn.addEventListener('mousedown', (e) => {
        if (e.button === 1 || (e.button === 0 && e.altKey)) {
          e.preventDefault();
          e.stopPropagation();
        }
      });
      btn.addEventListener('auxclick', (e) => {
        if (e.button === 1) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          triggerPillQuotaRefresh(btn);
        }
      });
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        lastHoverRefreshTs = Date.now();
        triggerPillQuotaRefresh(btn);
      });

      return btn;
    }

    /**
     * Mounts a single always-on Usage Limit pill:
     * - When the 35px top menu bar (`[data-testid="title-menu-bar"]`) is visible
     *   (`data-agy-nav-collapsed !== "true"`), mounts the pill at the right end of
     *   `[data-testid="title-menu-bar"]` immediately to the left of Windows' `- [] X` caption controls.
     * - When the 35px top menu bar is collapsed (`data-agy-nav-collapsed === "true"`), mounts the
     *   single pill inside the top-rightmost `[data-testid="pane-titlebar-toolbar"] > div.flex.items-center`
     *   (never duplicating across multiple split panes), or falls back to the top-right floating cluster.
     */
    function mountUsageLimitPill() {
      const isTopBarCollapsed =
        hasFeature('sidebarNavCollapse') &&
        document.documentElement.getAttribute('data-agy-nav-collapsed') === 'true';
      const candidateMenuBar = !isTopBarCollapsed ? document.querySelector('[data-testid="title-menu-bar"]') : null;
      const menuBar =
        candidateMenuBar && getComputedStyle(candidateMenuBar).display !== 'none' ? candidateMenuBar : null;

      if (menuBar) {
        let pill =
          menuBar.querySelector('button[data-testid="' + USAGE_PILL_TEST_ID + '"]') ||
          document.querySelector('button[data-testid="' + USAGE_PILL_TEST_ID + '"]');
        if (!pill) {
          pill = createUsageLimitPill();
        }
        const targetMarginRight = 'max(138px, calc(100vw - env(titlebar-area-width, 100vw)))';
        if (pill.style.marginLeft !== 'auto') {
          pill.style.marginLeft = 'auto';
        }
        if (pill.style.marginRight !== targetMarginRight) {
          pill.style.marginRight = targetMarginRight;
        }
        if (pill.parentElement !== menuBar || menuBar.lastElementChild !== pill) {
          menuBar.appendChild(pill);
        }
        const allPills = document.querySelectorAll('button[data-testid="' + USAGE_PILL_TEST_ID + '"]');
        for (let i = 0; i < allPills.length; i++) {
          if (allPills[i] !== pill) {
            allPills[i].remove();
          }
        }
        if (!quotaGroupsCache && !quotaFetchInFlight) {
          fetchQuotaGroups(false);
        }
        updateUsageLimitPillUI();
        return;
      }

      const toolbars = document.querySelectorAll('[data-testid="pane-titlebar-toolbar"] > div.flex.items-center');
      if (toolbars.length > 0) {
        let candidates = [];
        for (let i = 0; i < toolbars.length; i++) {
          const container = toolbars[i];
          const parentToolbar = container.parentElement;
          const inlineStyle = (parentToolbar && parentToolbar.getAttribute('style')) || '';
          if (!inlineStyle.includes('padding-right: 8px')) {
            candidates.push(container);
          }
        }
        if (candidates.length === 0) {
          candidates = Array.from(toolbars);
        }

        let targetContainer = candidates[0];
        if (candidates.length > 1) {
          let minTop = Infinity;
          const measured = candidates.map((c) => {
            const p = c.parentElement || c;
            const rect = p.getBoundingClientRect();
            if (rect.width > 0 || rect.height > 0) {
              if (rect.top < minTop) minTop = rect.top;
            }
            return { container: c, rect };
          });
          if (minTop < Infinity) {
            let best = null;
            for (let i = 0; i < measured.length; i++) {
              const item = measured[i];
              if (item.rect.top <= minTop + 12) {
                if (!best || item.rect.right >= best.rect.right) {
                  best = item;
                }
              }
            }
            targetContainer = best ? best.container : candidates[candidates.length - 1];
          } else {
            targetContainer = candidates[candidates.length - 1];
          }
        }

        let pill =
          targetContainer.querySelector('button[data-testid="' + USAGE_PILL_TEST_ID + '"]') ||
          document.querySelector('button[data-testid="' + USAGE_PILL_TEST_ID + '"]');
        if (!pill) {
          pill = createUsageLimitPill();
        }
        if (pill.style.marginLeft) {
          pill.style.marginLeft = '';
        }
        if (pill.style.marginRight) {
          pill.style.marginRight = '';
        }
        if (pill.parentElement !== targetContainer || targetContainer.firstElementChild !== pill) {
          targetContainer.insertBefore(pill, targetContainer.firstChild);
        }
        const allPills = document.querySelectorAll('button[data-testid="' + USAGE_PILL_TEST_ID + '"]');
        for (let i = 0; i < allPills.length; i++) {
          if (allPills[i] !== pill) {
            allPills[i].remove();
          }
        }
        if (!quotaGroupsCache && !quotaFetchInFlight) {
          fetchQuotaGroups(false);
        }
        updateUsageLimitPillUI();
        return;
      }

      // Fallback when no pane-titlebar-toolbar is mounted in the DOM
      const rightCluster = document.querySelector('.agy-shell > div.flex-1 > div.absolute.right-0.z-50 > div');
      if (rightCluster) {
        let pill =
          rightCluster.querySelector('button[data-testid="' + USAGE_PILL_TEST_ID + '"]') ||
          document.querySelector('button[data-testid="' + USAGE_PILL_TEST_ID + '"]');
        if (!pill) {
          pill = createUsageLimitPill();
        }
        if (pill.style.marginLeft) {
          pill.style.marginLeft = '';
        }
        if (pill.style.marginRight) {
          pill.style.marginRight = '';
        }
        if (pill.parentElement !== rightCluster || rightCluster.firstElementChild !== pill) {
          rightCluster.insertBefore(pill, rightCluster.firstChild);
        }
        const allPills = document.querySelectorAll('button[data-testid="' + USAGE_PILL_TEST_ID + '"]');
        for (let i = 0; i < allPills.length; i++) {
          if (allPills[i] !== pill) {
            allPills[i].remove();
          }
        }
        if (!quotaGroupsCache && !quotaFetchInFlight) {
          fetchQuotaGroups(false);
        }
        updateUsageLimitPillUI();
      }
    }

    // Close pinned popover when clicking outside
    if (hasFeature('usageLimitPill')) {
      document.addEventListener('pointerdown', (e) => {
        if (!popoverPinnedOpen) return;
        const popover = document.getElementById(USAGE_POPOVER_ID);
        const pill = e.target && e.target.closest ? e.target.closest('[data-testid="' + USAGE_PILL_TEST_ID + '"]') : null;
        if (pill || (popover && popover.contains(e.target))) {
          return;
        }
        popoverPinnedOpen = false;
        if (popover) {
          popover.setAttribute('data-visible', 'false');
        }
      });
    }

    /**
     * Returns Antigravity's native `tuc` Voice Agent SVG (`18x18`, 3 audio bars + sparkle).
     */
    function buildVoiceAgentIconSvg() {
      return (
        '<svg width="18" height="18" viewBox="0 -960 960 960" fill="none" aria-hidden="true" class="w-[18px] h-[18px] pointer-events-none">' +
        '<g transform="translate(34, -48)">' +
        '<rect x="167.8" y="-575.2" width="82" height="350" rx="41" fill="currentColor"></rect>' +
        '<rect x="359.8" y="-662.7" width="82" height="525" rx="41" fill="currentColor"></rect>' +
        '<rect x="551.8" y="-512.7" width="82" height="225" rx="41" fill="currentColor"></rect>' +
        '<g transform="translate(724, -718) scale(0.96) translate(-729.61, 729.61)">' +
        '<path d="M729.61-557.69q-6,0-8-6Q706.38-622 664.19-664.19t-100.5-57.42q-6-2-6-8q0-7 6-8q58.31-15.23 100.5-57.42t57.42-100.5q2-6 8-6q7,0 8,6q15.85,58.31 57.8,100.53t100.12,57.4q6,1 6,8q0,6-6,8q-58.31,15.23-100.5,57.42t-57.42,100.5q-1,6-8,6Z" fill="currentColor"></path>' +
        '</g>' +
        '</g>' +
        '</svg>'
      );
    }

    /**
     * Walks up the React Fiber tree from a composer footer to locate `<S4.Provider value={Dd}>`
     * (`{ isOn: false, convId, start, stop }`) and invokes `.start()` directly when the input box
     * contains text (so `Suc` does not mount `[data-testid="voice-start-button"]`).
     */
    function tryStartVoiceViaFiber(scopeEl) {
      const footerEl =
        scopeEl && scopeEl.classList && scopeEl.classList.contains('agy-composer-footer')
          ? scopeEl
          : (scopeEl && scopeEl.querySelector ? scopeEl.querySelector('.agy-composer-footer') : null) ||
            document.querySelector('.agy-composer-footer');
      if (!footerEl) return false;

      let curr = getReactFiber(footerEl);
      let depth = 0;
      while (curr && depth < 45) {
        const props = curr.memoizedProps;
        const val = props && props.value;
        if (
          val &&
          typeof val === 'object' &&
          typeof val.start === 'function' &&
          typeof val.stop === 'function' &&
          val.isOn === false
        ) {
          try {
            val.start();
            return true;
          } catch {}
        }
        curr = curr.return;
        depth++;
      }
      return false;
    }

    let voiceSwitchTimer = null;

    /**
     * Ends the Voice Agent session in the previous conversation thread (`[data-testid="voice-dock-end"]`)
     * and immediately starts Voice Agent mode in the current conversation thread (`composerFooterEl`).
     */
    function switchVoiceAgentToCurrentThread(composerFooterEl) {
      if (voiceSwitchTimer) {
        clearInterval(voiceSwitchTimer);
        voiceSwitchTimer = null;
      }

      const dockEndBtn = document.querySelector('[data-testid="voice-dock-end"]');
      if (dockEndBtn) {
        dockEndBtn.click();
      } else {
        const otherEndBtn = document.querySelector('[data-testid="voice-call-end"], [data-testid="voice-end-button"]');
        if (otherEndBtn && (!composerFooterEl || !composerFooterEl.contains(otherEndBtn))) {
          otherEndBtn.click();
        }
      }

      let attempts = 0;
      const maxAttempts = 60; // 60 * 25ms = 1.5s max wait

      const tryActivateHere = () => {
        attempts++;
        const scope =
          composerFooterEl && document.body.contains(composerFooterEl)
            ? composerFooterEl.closest('[data-testid="agent-input-box"]') || composerFooterEl
            : document;

        // 1. Prefer clicking the native `[data-testid="voice-start-button"]` once React mounts it
        const nativeStartBtn =
          scope.querySelector('[data-testid="voice-start-button"]') ||
          scope.querySelector('[data-testid="voice-live-pill"] button:not([data-testid="voice-end-button"])');
        if (nativeStartBtn) {
          if (voiceSwitchTimer) {
            clearInterval(voiceSwitchTimer);
            voiceSwitchTimer = null;
          }
          nativeStartBtn.click();
          return true;
        }

        // 2. Fallback: if the composer has text so `Suc` hides `Muc`, invoke `S4.Provider.value.start()` directly
        if (attempts >= 2 && !document.querySelector('[data-testid="voice-dock-end"]')) {
          if (tryStartVoiceViaFiber(scope)) {
            if (voiceSwitchTimer) {
              clearInterval(voiceSwitchTimer);
              voiceSwitchTimer = null;
            }
            return true;
          }
        }

        if (attempts >= maxAttempts && voiceSwitchTimer) {
          clearInterval(voiceSwitchTimer);
          voiceSwitchTimer = null;
        }
        return false;
      };

      requestAnimationFrame(() => {
        if (!tryActivateHere()) {
          voiceSwitchTimer = setInterval(tryActivateHere, 25);
        }
      });
    }

    /**
     * Restores any disabled send buttons that were temporarily hidden while our Voice Agent
     * switch button was occupying the native Voice Agent slot.
     */
    function restoreHiddenSendButtons(rootScope) {
      const scope = rootScope || document;
      const hiddenEls = scope.querySelectorAll('[' + HIDDEN_SEND_ATTR + '="true"]');
      for (let i = 0; i < hiddenEls.length; i++) {
        hiddenEls[i].removeAttribute(HIDDEN_SEND_ATTR);
        hiddenEls[i].style.display = '';
      }
    }

    /**
     * Updates the React state (`G`) and internal position refs (`I.current`, `J.current`) of
     * Antigravity's `jJc` floating `[data-testid="voice-dock"]` component so repositioning
     * persists across ResizeObserver ticks and pointer drags without jumping.
     */
    function updateVoiceDockReactPosition(voiceDock, nextPos) {
      voiceDock.style.bottom = nextPos.bottom + 'px';
      if (typeof nextPos.left === 'number' && !Number.isNaN(nextPos.left)) {
        voiceDock.style.left = nextPos.left + 'px';
        voiceDock.style.right = '';
      }
      const fiberKey = Object.keys(voiceDock).find(
        (k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')
      );
      if (!fiberKey) return;

      let fiber = voiceDock[fiberKey];
      let depth = 0;
      while (fiber && depth < 15) {
        let hook = fiber.memoizedState;
        while (hook) {
          const st = hook.memoizedState;
          if (
            st &&
            typeof st === 'object' &&
            typeof st.left === 'number' &&
            typeof st.bottom === 'number' &&
            hook.queue &&
            typeof hook.queue.dispatch === 'function'
          ) {
            // `hook` is `[G, H] = useState(B)` in `jJc`; `hook.next` is `I = useRef(G)` and `hook.next.next` is `J = useRef(B)`
            if (hook.next && hook.next.memoizedState && typeof hook.next.memoizedState === 'object' && 'current' in hook.next.memoizedState) {
              hook.next.memoizedState.current = nextPos;
              if (
                hook.next.next &&
                hook.next.next.memoizedState &&
                typeof hook.next.next.memoizedState === 'object' &&
                'current' in hook.next.next.memoizedState
              ) {
                hook.next.next.memoizedState.current = nextPos;
              }
            }
            hook.queue.dispatch(nextPos);
            return;
          }
          hook = hook.next;
        }
        fiber = fiber.return;
        depth++;
      }
    }

    let observedComposerBox = null;
    let composerResizeObserver = null;
    let observedBottomTerminalEl = null;

    /**
     * Lifts the floating `[data-testid="voice-dock"]` cleanly above the conversation composer
     * card (`#antigravity.agentSidePanelInputBox`) whenever its bottom-right default position
     * would collide with `.agy-composer-footer` (`Turbo` and the Voice Agent button).
     */
    function repositionVoiceDockAboveComposer(dockEndBtn) {
      const voiceDock = dockEndBtn ? dockEndBtn.closest('[data-testid="voice-dock"]') : document.querySelector('[data-testid="voice-dock"]');
      if (!voiceDock || voiceDock.classList.contains('cursor-grabbing')) {
        return;
      }

      if (voiceDock.getAttribute('data-agy-dock-drag-bound') !== 'true') {
        voiceDock.setAttribute('data-agy-dock-drag-bound', 'true');
        voiceDock.addEventListener(
          'pointerdown',
          (e) => {
            if (e.button !== 0) return;
            const startX = e.clientX;
            const startY = e.clientY;
            const onMove = (moveEvt) => {
              if (Math.hypot(moveEvt.clientX - startX, moveEvt.clientY - startY) >= 4) {
                voiceDock.removeAttribute('data-agy-auto-lifted');
                window.removeEventListener('pointermove', onMove, true);
              }
            };
            const onUp = () => {
              window.removeEventListener('pointermove', onMove, true);
              window.removeEventListener('pointerup', onUp, true);
              window.removeEventListener('pointercancel', onUp, true);
              requestAnimationFrame(() => repositionVoiceDockAboveComposer(null));
            };
            window.addEventListener('pointermove', onMove, true);
            window.addEventListener('pointerup', onUp, true);
            window.addEventListener('pointercancel', onUp, true);
          },
          true
        );
      }

      const dockRect = voiceDock.getBoundingClientRect();
      if (dockRect.width <= 0 || dockRect.height <= 0) {
        return;
      }

      const allComposers = document.querySelectorAll(
        '#antigravity\\.agentSidePanelInputBox, [data-testid="agent-input-box"]'
      );
      let composerBox = null;
      let composerRect = null;
      for (let i = 0; i < allComposers.length; i++) {
        const cand = allComposers[i];
        const r = cand.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        if (!composerBox) {
          composerBox = cand;
          composerRect = r;
        }
        if (dockRect.right > r.left + 4 && dockRect.left < r.right - 4) {
          composerBox = cand;
          composerRect = r;
          break;
        }
      }
      if (!composerBox || !composerRect) return;

      if (typeof ResizeObserver === 'function' && observedComposerBox !== composerBox) {
        if (!composerResizeObserver) {
          composerResizeObserver = new ResizeObserver(() => {
            repositionVoiceDockAboveComposer(null);
          });
        } else if (observedComposerBox) {
          try {
            composerResizeObserver.unobserve(observedComposerBox);
          } catch {}
        }
        observedComposerBox = composerBox;
        try {
          composerResizeObserver.observe(composerBox);
        } catch {}
      }
      const bottomTermEl = document.getElementById('bottom-terminal-panel');
      if (typeof ResizeObserver === 'function' && composerResizeObserver && observedBottomTerminalEl !== bottomTermEl) {
        if (observedBottomTerminalEl) {
          try {
            composerResizeObserver.unobserve(observedBottomTerminalEl);
          } catch {}
        }
        observedBottomTerminalEl = bottomTermEl;
        if (bottomTermEl) {
          try {
            composerResizeObserver.observe(bottomTermEl);
          } catch {}
        }
      }

      // Clamp horizontal position inside viewport when window shrinks or snaps
      const maxLeft = Math.max(12, Math.round(window.innerWidth - dockRect.width - 12));
      const rawLeft = Math.round(parseFloat(voiceDock.style.left) || dockRect.left);
      const clampedLeft = Math.max(12, Math.min(maxLeft, rawLeft));

      const horizontalOverlap =
        clampedLeft + dockRect.width > composerRect.left + 4 && clampedLeft < composerRect.right - 4;
      if (!horizontalOverlap) {
        voiceDock.removeAttribute('data-agy-auto-lifted');
        if (voiceDock.style.left && Math.abs(rawLeft - clampedLeft) > 2) {
          const curBot = Math.round(parseFloat(voiceDock.style.bottom) || window.innerHeight - dockRect.bottom);
          updateVoiceDockReactPosition(voiceDock, { left: clampedLeft, bottom: Math.max(16, curBot) });
        }
        return;
      }

      const verticalCollision =
        dockRect.bottom > composerRect.top - 8 && dockRect.top < composerRect.bottom + 8;
      const isAutoLifted = voiceDock.getAttribute('data-agy-auto-lifted') === 'true';

      if (verticalCollision || isAutoLifted) {
        const maxBottom = Math.max(16, window.innerHeight - Math.round(dockRect.height) - 12);
        const targetBottom = Math.max(
          16,
          Math.min(Math.round(window.innerHeight - composerRect.top + 10), maxBottom)
        );
        const currentBottom = Math.round(
          parseFloat(voiceDock.style.bottom) || window.innerHeight - dockRect.bottom
        );

        voiceDock.setAttribute('data-agy-auto-lifted', 'true');
        if (Math.abs(currentBottom - targetBottom) > 2 || Math.abs(rawLeft - clampedLeft) > 2) {
          updateVoiceDockReactPosition(voiceDock, {
            left: clampedLeft,
            bottom: targetBottom
          });
        }
      }
    }

    /**
     * Checks whether a `.agy-composer-footer` belongs to a Cloud conversation (or a conversation
     * where `conversationCapabilities.voice === false` or `cascadeId` is not a local UUID).
     */
    function isFooterInCloudConversation(footerEl) {
      if (!footerEl) return false;
      let curr = getReactFiber(footerEl);
      let depth = 0;
      let foundCascadeId = null;
      while (curr && depth < 45) {
        const props = curr.memoizedProps;
        if (props && typeof props === 'object') {
          if (props.isCloudProject === true) {
            return true;
          }
          if (
            props.conversationCapabilities &&
            typeof props.conversationCapabilities === 'object' &&
            props.conversationCapabilities.voice === false
          ) {
            return true;
          }
          if (!foundCascadeId && typeof props.cascadeId === 'string' && props.cascadeId) {
            foundCascadeId = props.cascadeId;
          }
          if (!foundCascadeId && typeof props.conversationId === 'string' && props.conversationId) {
            foundCascadeId = props.conversationId;
          }
        }
        curr = curr.return;
        depth++;
      }

      if (foundCascadeId) {
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(foundCascadeId)) {
          return true;
        }
        if (cachedReduxStore && typeof cachedReduxStore.getState === 'function') {
          try {
            const st = cachedReduxStore.getState();
            const sum =
              st &&
              st.trajectorySummaries &&
              st.trajectorySummaries.summaries &&
              st.trajectorySummaries.summaries[foundCascadeId];
            if (sum && sum.cloud === true) {
              return true;
            }
          } catch {}
        }
      }
      return false;
    }

    function isVoiceAgentSvg(el) {
      const svg = el && el.querySelector ? el.querySelector('svg[viewBox="0 -960 960 960"]') : null;
      return Boolean(svg && svg.querySelector('rect[x="167.8"]'));
    }

    /**
     * Locates Antigravity's native Voice Agent pill or button inside a `.agy-composer-footer`
     * (covering both `[data-testid="voice-live-pill"]` and direct Voice buttons without that
     * wrapper in newer desktop builds), ignoring our injected switch button.
     */
    function findNativeVoiceControlInFooter(footer) {
      if (!footer) return null;
      const direct = footer.querySelector(
        '[data-testid="voice-live-pill"], [data-testid="voice-start-button"], [data-testid="voice-end-button"], [data-testid="voice-call-end"]'
      );
      if (direct && direct.getAttribute('data-testid') !== VOICE_SWITCH_BTN_TEST_ID) {
        return direct;
      }

      const buttons = footer.querySelectorAll('button');
      for (let i = 0; i < buttons.length; i++) {
        const btn = buttons[i];
        if (btn.getAttribute('data-testid') === VOICE_SWITCH_BTN_TEST_ID) continue;
        if (btn.closest('[data-testid="model-selector-trigger"]')) continue;
        const tid = (btn.getAttribute('data-testid') || '').toLowerCase();
        const label = ((btn.getAttribute('aria-label') || '') + ' ' + (btn.getAttribute('title') || '')).toLowerCase();
        if (tid.indexOf('voice') !== -1 || /\b(voice|live)\b/.test(label) || isVoiceAgentSvg(btn)) {
          return btn;
        }
      }
      return null;
    }

    /**
     * Finds the right-hand action button cluster and Send/Stop anchor inside `.agy-composer-footer`.
     * Guards against matching `[data-testid="model-selector-trigger"]` or any left-hand element when
     * the composer is streaming and only a Stop button is rendered instead of `send-button`.
     */
    function findComposerRightActionTarget(footer) {
      if (!footer) return { actionGroup: null, anchorControl: null, sendBtn: null };

      const isOnLeftSide = (el) => {
        if (!el) return true;
        if (el.closest('[data-testid="model-selector-trigger"]')) return true;
        if (el.querySelector && el.querySelector('[data-testid="model-selector-trigger"]')) return true;
        return false;
      };

      const sendBtn = footer.querySelector(
        '[data-testid="send-button"], [data-testid="send-button-loading"], [data-testid="send-button-pending"], .agy-send-button'
      );
      const stopBtn = !sendBtn
        ? footer.querySelector(
            '[data-testid="stop-button"], [data-testid="cancel-button"], [data-testid*="stop"], [data-testid*="cancel"], button[aria-label*="Stop" i], button[aria-label*="Cancel" i], button[title*="Stop" i], button[title*="Cancel" i]'
          )
        : null;
      const primaryBtn =
        (sendBtn && !isOnLeftSide(sendBtn) ? sendBtn : null) ||
        (stopBtn && !isOnLeftSide(stopBtn) ? stopBtn : null);

      let actionGroup = null;
      if (primaryBtn) {
        const candGroup = primaryBtn.closest('.flex.items-center.gap-1\\.5') || primaryBtn.parentElement;
        if (candGroup && candGroup !== footer && !isOnLeftSide(candGroup)) {
          actionGroup = candGroup;
        }
      }

      if (!actionGroup) {
        const rightRoot = footer.lastElementChild;
        if (rightRoot && !isOnLeftSide(rightRoot)) {
          actionGroup = rightRoot.querySelector('.flex.items-center.gap-1\\.5') || rightRoot;
        }
      }

      if (!actionGroup || isOnLeftSide(actionGroup)) {
        return { actionGroup: null, anchorControl: null, sendBtn: null };
      }

      const anchorControl =
        primaryBtn && primaryBtn.parentElement && primaryBtn.parentElement !== actionGroup
          ? primaryBtn.parentElement
          : primaryBtn;

      return {
        actionGroup,
        anchorControl: anchorControl && anchorControl.parentElement === actionGroup ? anchorControl : null,
        sendBtn: sendBtn && !isOnLeftSide(sendBtn) ? sendBtn : null
      };
    }

    /**
     * Synchronizes the one-click Voice Agent switch button inside `.agy-composer-footer`
     * (`[data-testid="agy-voice-switch-here-button"]`) in the exact native Voice Agent slot,
     * removes any redundant duplicate switch button from `[data-testid="voice-dock"]` when
     * the composer footer is present, and lifts `[data-testid="voice-dock"]` above the
     * composer card so they never collide.
     */
    function syncVoiceAgentSwitchButtons() {
      const footers = document.querySelectorAll('.agy-composer-footer');
      for (let i = 0; i < footers.length; i++) {
        const f = footers[i];
        const nativeControl = findNativeVoiceControlInFooter(f);
        if (nativeControl) {
          const pillWrap =
            nativeControl.parentElement &&
            nativeControl.parentElement !== f &&
            nativeControl.parentElement.querySelectorAll('button').length <= 1
              ? nativeControl.parentElement
              : nativeControl;
          if (isFooterInCloudConversation(f)) {
            if (pillWrap.style.display !== 'none') {
              pillWrap.style.display = 'none';
            }
          } else if (pillWrap.style.display === 'none') {
            pillWrap.style.display = '';
          }
        }
      }

      const dockEndBtn = document.querySelector('[data-testid="voice-dock-end"]');

      if (!dockEndBtn) {
        const staleComposerBtns = document.querySelectorAll('[data-testid="' + VOICE_SWITCH_BTN_TEST_ID + '"]');
        for (let i = 0; i < staleComposerBtns.length; i++) {
          const wrapper = staleComposerBtns[i].closest('[data-agy-voice-switch-wrapper="true"]') || staleComposerBtns[i];
          wrapper.remove();
        }
        const staleDockBtns = document.querySelectorAll('[data-testid="' + VOICE_DOCK_SWITCH_TEST_ID + '"]');
        for (let i = 0; i < staleDockBtns.length; i++) {
          staleDockBtns[i].remove();
        }
        restoreHiddenSendButtons(document);
        return;
      }

      // 1. Mount `[data-testid="agy-voice-switch-here-button"]` inside each visible local `.agy-composer-footer`
      //    right action cluster that lacks a native Voice Agent control.
      for (let i = 0; i < footers.length; i++) {
        const footer = footers[i];
        const isCloud = isFooterInCloudConversation(footer);
        const hasNativeVoicePill = Boolean(findNativeVoiceControlInFooter(footer));
        if (isCloud || hasNativeVoicePill) {
          const existing = footer.querySelector('[data-testid="' + VOICE_SWITCH_BTN_TEST_ID + '"]');
          if (existing) {
            const wrap = existing.closest('[data-agy-voice-switch-wrapper="true"]') || existing;
            wrap.remove();
          }
          restoreHiddenSendButtons(footer);
          continue;
        }

        const rightTarget = findComposerRightActionTarget(footer);
        const actionGroup = rightTarget.actionGroup;
        const sendBtn = rightTarget.sendBtn;
        if (!actionGroup) continue;

        let switchBtn = footer.querySelector('[data-testid="' + VOICE_SWITCH_BTN_TEST_ID + '"]');
        let switchWrapper = switchBtn ? switchBtn.closest('[data-agy-voice-switch-wrapper="true"]') : null;
        if (switchWrapper && switchWrapper.parentElement !== actionGroup) {
          switchWrapper.remove();
          switchBtn = null;
          switchWrapper = null;
        }

        if (!switchBtn) {
          switchWrapper = document.createElement('span');
          switchWrapper.className = 'relative flex';
          switchWrapper.setAttribute('data-agy-voice-switch-wrapper', 'true');

          const pillSpan = document.createElement('span');
          pillSpan.className =
            'relative flex h-7 rounded-full text-xs font-medium transition-colors duration-150 ease-expo-out bg-foreground text-background hover:opacity-85';

          switchBtn = document.createElement('button');
          switchBtn.type = 'button';
          switchBtn.setAttribute('data-testid', VOICE_SWITCH_BTN_TEST_ID);
          switchBtn.setAttribute('aria-label', 'Switch Voice Agent to this conversation');
          switchBtn.title = 'Switch Voice Agent to this conversation (ends active session in previous thread)';
          switchBtn.className =
            'h-7 w-7 rounded-full flex items-center justify-center cursor-pointer select-none outline-none transition-colors duration-150 ease-expo-out focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 focus-visible:ring-offset-card';
          switchBtn.innerHTML = buildVoiceAgentIconSvg();

          switchBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            switchVoiceAgentToCurrentThread(footer);
          });

          pillSpan.appendChild(switchBtn);
          switchWrapper.appendChild(pillSpan);

          if (rightTarget.anchorControl && rightTarget.anchorControl.parentElement === actionGroup) {
            actionGroup.insertBefore(switchWrapper, rightTarget.anchorControl);
          } else {
            actionGroup.appendChild(switchWrapper);
          }
        }

        // Match native `Suc` behavior: when the input box is empty (`send-button` is disabled),
        // hide the disabled send button so the Voice Agent button occupies its exact native slot.
        // When the user types text (`send-button` becomes enabled), show both side-by-side.
        if (sendBtn && sendBtn.getAttribute('data-testid') === 'send-button') {
          const sendTarget =
            sendBtn.parentElement && sendBtn.parentElement !== actionGroup ? sendBtn.parentElement : sendBtn;
          if (sendBtn.disabled) {
            if (sendTarget.getAttribute(HIDDEN_SEND_ATTR) !== 'true') {
              sendTarget.setAttribute(HIDDEN_SEND_ATTR, 'true');
              sendTarget.style.display = 'none';
            }
          } else if (sendTarget.getAttribute(HIDDEN_SEND_ATTR) === 'true') {
            sendTarget.removeAttribute(HIDDEN_SEND_ATTR);
            sendTarget.style.display = '';
          }
        }
      }

      // 2. Keep `[data-testid="voice-dock"]` compact without a duplicate white switch button
      //    whenever `.agy-composer-footer` is present on screen, and lift the floating dock
      //    cleanly above the composer card so it never covers `Turbo` or the composer footer.
      const existingDockBtns = document.querySelectorAll('[data-testid="' + VOICE_DOCK_SWITCH_TEST_ID + '"]');
      for (let i = 0; i < existingDockBtns.length; i++) {
        existingDockBtns[i].remove();
      }
      repositionVoiceDockAboveComposer(dockEndBtn);
    }

    /**
     * Keeps newly finished conversations (and cloud/background-updated conversations whose
     * `lastUserInputTime` is missing or older than `lastModifiedTime`) at the top of the
     * sidebar `Idle` list instead of letting `xm(summary)` (`projectsSortBy === "last_user_prompt"`)
     * or `projectsConversationOrder` (`projectsSortBy === "custom"`) drop them down.
     */
    let hasSeededInitialConversationSnapshot = false;
    let pendingOrderSyncScheduled = false;

    function syncFinishedConversationsToTop() {
      if (isSyncingConversationOrder) {
        return;
      }
      ensureCoreContexts();
      if (
        !cachedReduxStore ||
        typeof cachedReduxStore.getState !== 'function' ||
        typeof cachedReduxStore.dispatch !== 'function'
      ) {
        return;
      }

      if (!reduxStoreSubscribed && typeof cachedReduxStore.subscribe === 'function') {
        reduxStoreSubscribed = true;
        try {
          cachedReduxStore.subscribe(() => {
            if (pendingOrderSyncScheduled || isSyncingConversationOrder) return;
            pendingOrderSyncScheduled = true;
            queueMicrotask(() => {
              pendingOrderSyncScheduled = false;
              syncFinishedConversationsToTop();
            });
          });
        } catch {}
      }

      const state = cachedReduxStore.getState();
      const ts = state && state.trajectorySummaries;
      const summaries = ts && ts.summaries;
      if (!summaries || typeof summaries !== 'object') {
        return;
      }
      if (summaries === lastProcessedSummariesRef) {
        return;
      }
      lastProcessedSummariesRef = summaries;

      const keys = Object.keys(summaries);
      if (keys.length === 0) {
        return;
      }

      // On initial snapshot hydration, only record currently active conversations without rewriting
      // historical `lastUserInputTime` across idle conversations.
      if (!hasSeededInitialConversationSnapshot) {
        hasSeededInitialConversationSnapshot = true;
        for (let i = 0; i < keys.length; i++) {
          const cascadeId = keys[i];
          const summary = summaries[cascadeId];
          if (!summary || typeof summary !== 'object') continue;
          if (summary.annotations && summary.annotations.archived) continue;
          const meta = summary.trajectoryMetadata;
          if (meta && (meta.parentConversationId || meta.isBattleModeFork)) continue;
          const status = summary.status;
          const hasWaiting = Array.isArray(summary.waitingSteps) && summary.waitingSteps.length > 0;
          const isWorking = Boolean(
            !summary.killed &&
              (summary.notFullyIdle ||
                status === 'CASCADE_RUN_STATUS_RUNNING' ||
                status === 'CASCADE_RUN_STATUS_BUSY' ||
                status === 'CASCADE_RUN_STATUS_CANCELING' ||
                status === 2 ||
                status === 3 ||
                status === 4 ||
                hasWaiting)
          );
          if (isWorking) {
            activeConversationIds.add(cascadeId);
          }
        }
        return;
      }

      const pendingUpdates = [];
      const justFinishedIds = [];

      for (let i = 0; i < keys.length; i++) {
        const cascadeId = keys[i];
        const summary = summaries[cascadeId];
        if (!summary || typeof summary !== 'object') continue;
        if (summary.annotations && summary.annotations.archived) {
          activeConversationIds.delete(cascadeId);
          continue;
        }
        const meta = summary.trajectoryMetadata;
        if (meta && (meta.parentConversationId || meta.isBattleModeFork)) {
          continue;
        }

        const status = summary.status;
        const hasWaiting = Array.isArray(summary.waitingSteps) && summary.waitingSteps.length > 0;
        const isWorking = Boolean(
          !summary.killed &&
            (summary.notFullyIdle ||
              status === 'CASCADE_RUN_STATUS_RUNNING' ||
              status === 'CASCADE_RUN_STATUS_BUSY' ||
              status === 'CASCADE_RUN_STATUS_CANCELING' ||
              status === 2 ||
              status === 3 ||
              status === 4 ||
              hasWaiting)
        );

        const modDate = parseResetDate(summary.lastModifiedTime);
        const userDate = parseResetDate(summary.lastUserInputTime);
        const modMs = modDate ? modDate.getTime() : 0;
        const userMs = userDate ? userDate.getTime() : 0;
        const wasWorking = activeConversationIds.has(cascadeId);

        if (isWorking) {
          if (!wasWorking) {
            activeConversationIds.add(cascadeId);
            if (modMs > 0 && modMs > userMs + 1000) {
              pendingUpdates.push({ cascadeId, targetMs: modMs });
            }
          }
        } else if (wasWorking) {
          activeConversationIds.delete(cascadeId);
          const finishMs = Math.max(Date.now(), modMs, userMs);
          justFinishedIds.push(cascadeId);
          if (finishMs > userMs + 500) {
            pendingUpdates.push({ cascadeId, targetMs: finishMs });
          }
        }
      }

      if (pendingUpdates.length === 0 && justFinishedIds.length === 0) {
        return;
      }

      isSyncingConversationOrder = true;
      try {
        for (let i = 0; i < pendingUpdates.length; i++) {
          const item = pendingUpdates[i];
          cachedReduxStore.dispatch({
            type: 'trajectorySummaries/applyOptimisticLastUserInputTime',
            payload: {
              cascadeId: item.cascadeId,
              time: new Date(item.targetMs)
            }
          });
        }
        const nextState = cachedReduxStore.getState();
        lastProcessedSummariesRef =
          nextState && nextState.trajectorySummaries ? nextState.trajectorySummaries.summaries : summaries;

        if (justFinishedIds.length > 0) {
          const storageSvc = cachedServices && cachedServices.core && cachedServices.core.storageService;
          if (storageSvc && typeof storageSvc.get === 'function' && typeof storageSvc.store === 'function') {
            const sortBy = storageSvc.get('projectsSortBy');
            if (sortBy === 'custom') {
              const rawOrder = storageSvc.get('projectsConversationOrder');
              let orderArr = [];
              if (Array.isArray(rawOrder)) {
                orderArr = rawOrder.slice();
              } else if (typeof rawOrder === 'string' && rawOrder.trim()) {
                try {
                  const parsed = JSON.parse(rawOrder);
                  if (Array.isArray(parsed)) orderArr = parsed;
                } catch {}
              }
              const finishedSet = new Set(justFinishedIds);
              const nextOrder = justFinishedIds.concat(orderArr.filter((id) => !finishedSet.has(id)));
              storageSvc.store('projectsConversationOrder', JSON.stringify(nextOrder));
            }
          }
        }
      } catch {} finally {
        isSyncingConversationOrder = false;
      }
    }

    const CONTEXT_INDICATOR_DISABLED_MIGRATION_KEY = 'agy.contextIndicatorDisabled.v1';

    function ensureDefaultCustomFlagOverrides() {
      try {
        if (!window.localStorage) return;
        const storageKey = 'jetski.developer.customFlagOverrides';
        const raw = window.localStorage.getItem(storageKey);
        let current = {};
        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              current = parsed;
            }
          } catch {}
        }
        const defaultFlags = {
          'enable-developer-mode': true,
          'enable-context-usage-indicator': false,
          'enable-compact-slash-command': true,
          'enable-resource-manager': true,
          'enable-conversation-navigator': true,
          'enable-conversation-navigator-chapter-titles': true,
          'enable-input-autocomplete': true,
          'markdown-table-v2': true,
          'enable-aux-pane-redesign': true,
          'enable-jetbox-terminal-v2': true,
          'enable-bottom-terminal-panel': true,
          'enable-conversation-forking': true,
          'enable-fork-at-historical-step': true,
          'enable-fork-in-new-worktree': true,
          'enable-side-question-rework': true
        };
        let changed = false;
        // Force `enable-voice-remote: false` and `enable-voice-remote-control: false` because
        // `language_server.exe` blocks remote voice in `(*Server).isVoiceAllowedIn` (`0x30d6160`)
        // and rejects slash-delimited Cloud conversation IDs against `^[A-Za-z0-9_-]+$` in `voice.init`
        // (`0x2c20fc0`), while Mendel enables it by default.
        if (current['enable-voice-remote'] !== false) {
          current['enable-voice-remote'] = false;
          changed = true;
        }
        if (current['enable-voice-remote-control'] !== false) {
          current['enable-voice-remote-control'] = false;
          changed = true;
        }
        if (window.localStorage.getItem(CONTEXT_INDICATOR_DISABLED_MIGRATION_KEY) !== 'true') {
          window.localStorage.setItem(CONTEXT_INDICATOR_DISABLED_MIGRATION_KEY, 'true');
          if (current['enable-context-usage-indicator'] !== false) {
            current['enable-context-usage-indicator'] = false;
            changed = true;
          }
        }
        for (const [flagName, defaultVal] of Object.entries(defaultFlags)) {
          if (typeof current[flagName] !== 'boolean') {
            current[flagName] = defaultVal;
            changed = true;
          }
        }
        if (changed) {
          const nextRaw = JSON.stringify(current);
          window.localStorage.setItem(storageKey, nextRaw);
          try {
            window.dispatchEvent(new Event('agy-flag-overrides-write'));
          } catch {}
          try {
            window.dispatchEvent(
              new StorageEvent('storage', {
                key: storageKey,
                oldValue: raw,
                newValue: nextRaw,
                storageArea: window.localStorage
              })
            );
          } catch {}
        }
      } catch {}
    }

    if (hasFeature('curatedFeatureFlags')) {
      ensureDefaultCustomFlagOverrides();
    }

    let hasCleanedLegacyContextLimits = false;
    function cleanLegacyContextLimitStorage() {
      if (hasCleanedLegacyContextLimits) return;
      hasCleanedLegacyContextLimits = true;
      try {
        if (window.localStorage) {
          window.localStorage.removeItem('agy.contextWindowLimit.v1');
          window.localStorage.removeItem('agy.contextWindowLimitByConvo.v1');
        }
        if (window.nativeStorage && typeof window.nativeStorage.getItems === 'function' && typeof window.nativeStorage.updateItems === 'function') {
          Promise.resolve(window.nativeStorage.getItems())
            .then((items) => {
              if (!items || typeof items !== 'object') return;
              const updates = {};
              let needsUpdate = false;
              if ('agy.contextWindowLimit.v1' in items) {
                updates['agy.contextWindowLimit.v1'] = null;
                needsUpdate = true;
              }
              if ('agy.contextWindowLimitByConvo.v1' in items) {
                updates['agy.contextWindowLimitByConvo.v1'] = null;
                needsUpdate = true;
              }
              if (items[CONTEXT_INDICATOR_DISABLED_MIGRATION_KEY] !== 'true') {
                updates[CONTEXT_INDICATOR_DISABLED_MIGRATION_KEY] = 'true';
                updates.contextUsageIndicatorEnabled = 'false';
                needsUpdate = true;
              }
              if (needsUpdate) {
                void Promise.resolve(window.nativeStorage.updateItems(updates)).catch(() => undefined);
              }
            })
            .catch(() => undefined);
        }
      } catch {}
    }

    const BOTTOM_TERMINAL_SEEDED_KEY = 'agy.bottomTerminalPlacementSeeded.v1';
    let hasSeededBottomTerminalPlacement = false;
    let bottomTerminalSeedTimer = null;

    /**
     * Seeds `terminalPlacement` to `"bottomPanel"` (`UserSettings.terminalPlacement = 2` via `jetboxWriteState`)
     * once on first activation when `enable-bottom-terminal-panel` is enabled, recording a persistent marker
     * in `storageService` (`app_storage.json`) so manual switches back to `Side Panel` in
     * `Settings -> Appearance -> Terminal -> Terminal Placement` are never overwritten.
     */
    function ensureBottomTerminalPlacementDefault() {
      if (hasSeededBottomTerminalPlacement || bottomTerminalSeedTimer !== null) return;
      try {
        if (window.localStorage) {
          const rawFlags = window.localStorage.getItem('jetski.developer.customFlagOverrides');
          if (rawFlags) {
            const parsedFlags = JSON.parse(rawFlags);
            if (parsedFlags && parsedFlags['enable-bottom-terminal-panel'] === false) {
              hasSeededBottomTerminalPlacement = true;
              return;
            }
          }
        }
        if (!cachedServices || !cachedSettingsProvider) {
          ensureCoreContexts();
        }
        const storageSvc = cachedServices && cachedServices.core && cachedServices.core.storageService;
        if (
          !storageSvc ||
          typeof storageSvc.get !== 'function' ||
          typeof storageSvc.store !== 'function' ||
          !cachedSettingsProvider
        ) {
          return;
        }
        if (storageSvc.get(BOTTOM_TERMINAL_SEEDED_KEY) === 'true') {
          hasSeededBottomTerminalPlacement = true;
          return;
        }
        if (cachedSettingsProvider.getPrefValue('terminalPlacement') === 'bottomPanel') {
          hasSeededBottomTerminalPlacement = true;
          storageSvc.store(BOTTOM_TERMINAL_SEEDED_KEY, 'true');
          return;
        }
        bottomTerminalSeedTimer = setTimeout(() => {
          bottomTerminalSeedTimer = null;
          try {
            if (hasSeededBottomTerminalPlacement || !cachedSettingsProvider) return;
            if (storageSvc.get(BOTTOM_TERMINAL_SEEDED_KEY) === 'true') {
              hasSeededBottomTerminalPlacement = true;
              return;
            }
            if (cachedSettingsProvider.getPrefValue('terminalPlacement') === 'bottomPanel') {
              hasSeededBottomTerminalPlacement = true;
              storageSvc.store(BOTTOM_TERMINAL_SEEDED_KEY, 'true');
              return;
            }
            Promise.resolve(cachedSettingsProvider.setPrefValue('terminalPlacement', 'bottomPanel'))
              .then(() => {
                hasSeededBottomTerminalPlacement = true;
                try {
                  storageSvc.store(BOTTOM_TERMINAL_SEEDED_KEY, 'true');
                } catch {}
              })
              .catch(() => undefined);
          } catch {}
        }, 650);
      } catch {}
    }

    const STATIC_PROMPT_SENTENCES = [
      'Can you check if there are any issues with this implementation?',
      'Can you check why this is not working and fix it?',
      'Can you explain how this works step by step?',
      'Can you fix the bug and verify that all tests pass?',
      'Can you update the README and push the changes to GitHub?',
      'Could you check if this is working properly?',
      'Could you explain what caused this issue?',
      'Would you mind checking the logs for any errors?',
      'Should we refactor this into a separate module?',
      'Please review the changes and run the verification suite.',
      'Please re-apply the patches and verify everything passes.',
      'Please package the code and push it to GitHub.',
      'Make sure all existing functionality continues to work.',
      'Check if there are any edge cases or regressions we missed.',
      'Refactor this module to be cleaner and more modular.',
      'Run the tests and check the output for any errors.',
      'What is the root cause of this issue?',
      'Why is this not working as expected?',
      'Where is this function defined in the codebase?',
      'When does this state get updated?',
      'How does this component handle state updates?',
      'How do I configure this setting?',
      'Show me a summary of what changed.',
      'Commit these changes and push to the repository.',
      'Let us implement this cleanly without breaking existing behavior.',
      'Let\'s test this and verify everything works.',
      'Test the changes and verify that all checks pass.',
      'Testing inline prompt autocomplete in the chat box.',
      'Fix the issue and verify that all tests pass.',
      'Update the implementation and run the verification script.',
      'Create a clean modular solution for this task.',
      'Build and package the project, then push to GitHub.',
      'Add error handling and verify edge cases.',
      'Remove the unused code and clean up the file.',
      'Search the codebase for all references to this symbol.',
      'Find where this configuration is loaded and applied.',
      'Explain how this feature works in detail.',
      'Summarize the changes we made in this session.',
      'Review the code for any potential bugs or edge cases.',
      'Optimize this logic for better performance.',
      'Debug why this feature flag is not taking effect.',
      'Analyze the root cause before making changes.',
      'Verify that the patch is installed and working properly.',
      'Open the project folder and inspect the files.',
      'Tell me what options are available for this setting.',
      'Give me a quick overview of how this works.',
      'Help me troubleshoot and fix this issue.',
      'Write a test script to verify this behavior.',
      'Install the missing dependencies and run the project.',
      'I don\'t think this one is working, could you check?',
      'I want to customize this behavior and test it.',
      'I need you to check the codebase and fix this bug.',
      'We should verify that all tests pass before pushing.',
      'The current implementation needs to handle this edge case.',
      'This feature should work seamlessly across updates.',
      'Is there any issue with the current configuration?',
      'Are there any other places where this is used?',
      'Do we need to re-apply the patch after updating?',
      'Does this work with the latest version of Antigravity?',
      'Hello, can you check the current status of the project?',
      'Hi, let\'s review the latest changes in the workspace.'
    ];

    const PHRASE_CONTINUATIONS = [
      ['i don\'t think this', ' is working, could you check?'],
      ['i don\'t think', ' this is working, could you check?'],
      ['i want to', ' make sure this works properly'],
      ['i need to', ' verify that everything is working'],
      ['i need you to', ' check and fix this issue'],
      ['could you check', ' if this is working properly?'],
      ['could you', ' check if this is working?'],
      ['can you check', ' why this is happening?'],
      ['can you fix', ' this issue and verify it works?'],
      ['can you explain', ' how this works?'],
      ['can you update', ' the documentation and push to GitHub?'],
      ['can you', ' check if there are any issues with this?'],
      ['please check', ' if there are any issues with this.'],
      ['please fix', ' this bug and run the tests.'],
      ['please update', ' the README and commit the changes.'],
      ['re-apply the', ' patches and verify everything works.'],
      ['reapply the', ' patches and verify everything works.'],
      ['apply the', ' patches and verify the build.'],
      ['push it to', ' GitHub'],
      ['push to', ' GitHub'],
      ['commit and', ' push to GitHub'],
      ['package the', ' code and push it to GitHub'],
      ['run the', ' verification tests'],
      ['fix the', ' issue and verify everything passes'],
      ['check the', ' implementation for any edge cases'],
      ['update the', ' version and push a new release'],
      ['test the', ' implementation and verify it works'],
      ['verify that', ' everything is working properly'],
      ['in the', ' current workspace'],
      ['without breaking', ' existing functionality'],
      ['make sure', ' all tests pass before finishing'],
      ['what is the', ' root cause of this issue?'],
      ['why is this', ' not working as expected?'],
      ['how do i', ' configure this option?'],
      ['how does', ' this work under the hood?'],
      ['is there any', ' issue with the current setup?'],
      ['let\'s', ' test this and verify it works'],
      ['look into', ' why this is happening'],
      ['figure out', ' the root cause of this issue']
    ];

    const LAST_WORD_CONTINUATIONS = {
      'check': ' if this is working properly',
      'verify': ' that all tests pass',
      'test': ' the latest changes',
      'testing': ' inline autocomplete in the input box',
      'fix': ' the issue and run the tests',
      'update': ' the code and verify everything works',
      'run': ' the verification suite',
      'build': ' and package the project',
      'push': ' the changes to GitHub',
      'commit': ' the changes and push to GitHub',
      'create': ' a clean implementation',
      'add': ' support for this feature',
      'remove': ' the unused code',
      'refactor': ' this to be cleaner and more modular',
      'explain': ' how this works',
      'review': ' the implementation for edge cases',
      'debug': ' why this is happening',
      'search': ' the codebase for references',
      'find': ' where this is defined',
      'open': ' the file and inspect the code',
      'show': ' me what changed',
      'please': ' check if everything is working',
      'because': ' of the configuration override',
      'whether': ' this works as expected',
      'should': ' work properly now',
      'would': ' like to test this feature',
      'could': ' you check if this works?'
    };

    const WORD_CONTINUATIONS = [
      ['autocomp', 'autocomplete'],
      ['antigrav', 'Antigravity'],
      ['convers', 'conversation'],
      ['config', 'configuration'],
      ['customiz', 'customization'],
      ['implem', 'implementation'],
      ['verif', 'verify that everything works'],
      ['refac', 'refactor'],
      ['worksp', 'workspace'],
      ['subag', 'subagent'],
      ['featu', 'feature flags'],
      ['settin', 'settings'],
      ['termin', 'terminal'],
      ['artif', 'artifact'],
      ['depend', 'dependencies'],
      ['patch', 'patches'],
      ['releas', 'release'],
      ['repos', 'repository'],
      ['docum', 'documentation'],
      ['perfor', 'performance'],
      ['compo', 'component'],
      ['funct', 'function'],
      ['probl', 'problem'],
      ['solut', 'solution'],
      ['behav', 'behavior'],
      ['envir', 'environment'],
      ['avail', 'available'],
      ['working', 'working properly'],
      ['check', 'check if this works'],
      ['test', 'test this feature'],
      ['expl', 'explain how this works'],
      ['upda', 'update the implementation'],
      ['crea', 'create a new module'],
      ['revi', 'review the changes'],
      ['debu', 'debug this issue'],
      ['opti', 'optimize performance'],
      ['pack', 'package and push to GitHub'],
      ['comm', 'commit and push the changes'],
      ['inst', 'install the patch']
    ];

    let cachedDynamicCorpus = { ts: 0, phrases: [], words: [] };

    function isInputAutocompleteFlagEnabled() {
      try {
        if (!window.localStorage) return true;
        const raw = window.localStorage.getItem('jetski.developer.customFlagOverrides');
        if (!raw) return true;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && parsed['enable-input-autocomplete'] === false) {
          return false;
        }
      } catch {}
      return true;
    }

    /**
     * Collects recent conversation titles from Redux and code/file tokens from the active DOM
     * so inline ghost-text completions adapt to the user's current project and history.
     */
    function getDynamicAutocompleteCorpus() {
      const now = Date.now();
      if (now - cachedDynamicCorpus.ts < 3000) {
        return cachedDynamicCorpus;
      }

      const phraseSet = new Set();
      const wordSet = new Set();

      const addTextTokens = (txt) => {
        if (!txt || typeof txt !== 'string') return;
        const cleaned = txt.replace(/\s+/g, ' ').trim();
        if (cleaned.length >= 6 && cleaned.length <= 140) {
          phraseSet.add(cleaned);
        }
        const matches = cleaned.match(/[A-Za-z][A-Za-z0-9_.-]{3,36}/g);
        if (matches) {
          for (let i = 0; i < matches.length; i++) {
            wordSet.add(matches[i]);
          }
        }
      };

      try {
        if (cachedReduxStore && typeof cachedReduxStore.getState === 'function') {
          const state = cachedReduxStore.getState();
          const summaries = state && state.trajectorySummaries && state.trajectorySummaries.summaries;
          if (summaries && typeof summaries === 'object') {
            const keys = Object.keys(summaries);
            for (let i = 0; i < Math.min(keys.length, 40); i++) {
              const s = summaries[keys[i]];
              if (s && typeof s.summary === 'string') {
                addTextTokens(s.summary);
              }
            }
          }
        }
      } catch {}

      try {
        const codeEls = document.querySelectorAll('code, [data-testid="breadcrumb-segment"]');
        for (let i = 0; i < Math.min(codeEls.length, 60); i++) {
          const t = codeEls[i].textContent ? codeEls[i].textContent.trim() : '';
          if (t && t.length >= 4 && t.length <= 48 && !/\s/.test(t)) {
            wordSet.add(t);
          }
        }
      } catch {}

      cachedDynamicCorpus = {
        ts: now,
        phrases: Array.from(phraseSet),
        words: Array.from(wordSet)
      };
      return cachedDynamicCorpus;
    }

    /**
     * Computes a fast, context-aware inline ghost-text completion (`replacement`) when
     * `language_server.exe`'s `GetInputCompletion` returns `{}` on external builds
     * (because `s.config.EnvironmentConfig.IsGoogleEnvironment` is `false`).
     */
    function computeLocalInputCompletion(req) {
      if (!req || !isInputAutocompleteFlagEnabled()) return null;
      const content = typeof req.content === 'string' ? req.content : '';
      const cursor = typeof req.cursor === 'bigint' ? Number(req.cursor) : Number(req.cursor ?? -1);
      if (!content || !Number.isFinite(cursor) || cursor < 2 || cursor > content.length) {
        return null;
      }

      const afterCursor = content.slice(cursor);
      // Only show inline ghost text when typing at the end of the input or end of the current line
      if (afterCursor.length > 0 && !/^\s*(\n|$)/.test(afterCursor)) {
        return null;
      }

      const beforeCursor = content.slice(0, cursor);
      const lastNewline = beforeCursor.lastIndexOf('\n');
      const linePrefix = beforeCursor.slice(lastNewline + 1);
      const trimmedLine = linePrefix.trimStart();
      if (trimmedLine.length < 2) {
        return null;
      }

      // Do not interfere with `@` mention or `/` command dropdown popups
      if (/^\/[^\s]*$/.test(trimmedLine) || /(?:^|\s)@[^\s]*$/.test(linePrefix)) {
        return null;
      }

      const lowerLine = trimmedLine.toLowerCase();
      const corpus = getDynamicAutocompleteCorpus();

      // 1. Full line prefix match against dynamic conversation phrases and static prompt sentences
      const allSentences = corpus.phrases.concat(STATIC_PROMPT_SENTENCES);
      for (let i = 0; i < allSentences.length; i++) {
        const candidate = allSentences[i];
        if (
          candidate.length > trimmedLine.length + 2 &&
          candidate.toLowerCase().indexOf(lowerLine) === 0
        ) {
          const suffix = candidate.slice(trimmedLine.length);
          if (suffix && suffix.trim().length > 0) {
            return suffix;
          }
        }
      }

      // 2. Trailing clause / multi-word phrase continuation
      const normalizedTail = linePrefix.toLowerCase().replace(/\s+/g, ' ');
      for (let i = 0; i < PHRASE_CONTINUATIONS.length; i++) {
        const trigger = PHRASE_CONTINUATIONS[i][0];
        const continuation = PHRASE_CONTINUATIONS[i][1];
        if (
          normalizedTail === trigger ||
          normalizedTail.endsWith(' ' + trigger)
        ) {
          return continuation;
        }
        if (
          normalizedTail === trigger + ' ' ||
          normalizedTail.endsWith(' ' + trigger + ' ')
        ) {
          return continuation.replace(/^\s+/, '');
        }
        // Also match when the user has typed `trigger` plus 1-5 characters of `continuation`
        if (continuation.startsWith(' ')) {
          const fullPhrase = trigger + continuation.toLowerCase();
          const tailIdx = normalizedTail.lastIndexOf(trigger + ' ');
          if (tailIdx !== -1 && (tailIdx === 0 || normalizedTail[tailIdx - 1] === ' ')) {
            const typedPart = normalizedTail.slice(tailIdx);
            if (typedPart.length > trigger.length + 1 && fullPhrase.indexOf(typedPart) === 0) {
              const rem = (trigger + continuation).slice(typedPart.length);
              if (rem.length >= 2) return rem;
            }
          }
        }
      }

      // 3. Last-word clause continuation (only after an explicit trailing space so partial identifiers complete via corpus.words)
      const lastWordMatch = linePrefix.match(/(?:^|\s)([a-zA-Z']+)(\s+)$/);
      if (lastWordMatch && lastWordMatch[1]) {
        const lw = lastWordMatch[1].toLowerCase();
        const lwCont = LAST_WORD_CONTINUATIONS[lw];
        if (lwCont) {
          return lwCont.replace(/^\s+/, '');
        }
      }

      // 4. Current word prefix completion (when typing a word of 3+ characters)
      const wordMatch = linePrefix.match(/(?:^|[\s(])([A-Za-z][A-Za-z0-9_.-]{2,})$/);
      if (wordMatch && wordMatch[1]) {
        const wordPrefix = wordMatch[1];
        const lowerWord = wordPrefix.toLowerCase();

        // Check dynamic workspace/code tokens first
        for (let i = 0; i < corpus.words.length; i++) {
          const w = corpus.words[i];
          if (w.length > wordPrefix.length + 1 && w.toLowerCase().indexOf(lowerWord) === 0) {
            return w.slice(wordPrefix.length);
          }
        }

        // Check curated developer/prompt vocabulary
        for (let i = 0; i < WORD_CONTINUATIONS.length; i++) {
          const fullWord = WORD_CONTINUATIONS[i][1];
          if (
            fullWord.length > wordPrefix.length + 1 &&
            fullWord.toLowerCase().indexOf(lowerWord) === 0
          ) {
            return fullWord.slice(wordPrefix.length);
          }
        }
      }

      return null;
    }

    /**
     * Fixes the two upstream gates that prevent `enable-input-autocomplete` (`<zkb />` Lexical
     * ghost-text Tab autocomplete) from working on external desktop builds:
     * 1. Frontend `oka(a, b)` precedence bug in `F8c`: `inputComponent.applyAll` sets
     *    `{ customFlag: "enable-input-autocomplete", feature: { disableInlineCompletion: false } }`,
     *    but `oka()` evaluates `applyFirst` AFTER `applyAll`, so `{ userCohort: ["external"],
     *    feature: { hideAgentSelectorIfEmpty: true, disableInlineCompletion: true } }` overwrites
     *    `disableInlineCompletion` back to `true`. We strip `disableInlineCompletion` from the
     *    `userCohort: ["external"]` `applyFirst` rule and refresh `ana`'s `Rka` feature cache.
     * 2. Backend `(*Server).GetInputCompletion` gate in `language_server.exe`: checks
     *    `s.config.EnvironmentConfig.IsGoogleEnvironment` and returns `{}` when `false`. We wrap
     *    `agentService.getAgentInputCompletion` on `kB.Provider` so that whenever the backend
     *    returns an empty response, our local context-aware completion engine provides instant
     *    inline ghost-text suggestions for `<zkb />`.
     */
    const COMPACT_CONTAINER_TEST_ID = 'context-usage-compact-container';
    const COMPACT_BUTTON_TEST_ID = 'context-usage-compact-button';

    let cachedAgentService = null;
    let cachedOptimisticTrajectory = null;
    let cachedTrajectoriesContext = null;
    let lastGlobalCascadeConfig = null;
    const lastCascadeConfigByConvo = new Map();
    const lastCustomAgentSpecByConvo = new Map();
    const compactingConvoIds = new Set();
    const compactErrorByConvo = new Map();

    /**
     * Observes `provider.setState` on loaded conversation providers only when the optional
     * context indicator flag is manually turned on, without ever modifying `maxContextTokens`.
     */
    function observeTrajectoryStateUpdates(trajectoriesCtx) {
      const ctx = trajectoriesCtx || cachedTrajectoriesContext;
      if (!ctx || typeof ctx.getAgentStates !== 'function') return;
      cachedTrajectoriesContext = ctx;
      if (!isContextUsageIndicatorEnabled()) return;

      let statesMap = null;
      try {
        statesMap = ctx.getAgentStates();
      } catch {}
      if (!statesMap || typeof statesMap.entries !== 'function') return;

      for (const [, entry] of statesMap.entries()) {
        const provider = entry && entry.provider;
        if (
          !provider ||
          typeof provider.getState !== 'function' ||
          typeof provider.setState !== 'function'
        ) {
          continue;
        }
        if (!provider._agySetStateWrapped) {
          provider._agySetStateWrapped = true;
          const origSetState = provider.setState.bind(provider);
          provider.setState = function (nextState) {
            const res = origSetState(nextState);
            if (isContextUsageIndicatorEnabled()) {
              requestAnimationFrame(() => {
                syncCustomContextUsageIndicators();
                customizeContextUsagePanel();
              });
            }
            return res;
          };
        }
      }
    }

    /**
     * Clones a `CascadeConfig` object without `$typeName` on the outer `CascadeConfig`,
     * `CascadePlannerConfig`, and `Experiments` wrappers so `@bufbuild/protobuf`'s
     * `$b()` factory constructs genuine protobuf message instances with
     * `plannerConfig.experiments.values["enable-compact-slash-command"] = true`,
     * leaving Antigravity's native default `checkpointConfig` untouched.
     */
    function buildCascadeConfigWithCompactExperiment(baseCfg) {
      const rawCfg = {};
      if (baseCfg && typeof baseCfg === 'object') {
        const cfgKeys = Object.keys(baseCfg);
        for (let i = 0; i < cfgKeys.length; i++) {
          const k = cfgKeys[i];
          if (k !== '$typeName') rawCfg[k] = baseCfg[k];
        }
      }
      const rawPlanner = {};
      if (rawCfg.plannerConfig && typeof rawCfg.plannerConfig === 'object') {
        const plannerKeys = Object.keys(rawCfg.plannerConfig);
        for (let i = 0; i < plannerKeys.length; i++) {
          const k = plannerKeys[i];
          if (k !== '$typeName') rawPlanner[k] = rawCfg.plannerConfig[k];
        }
      }
      const rawExp = {};
      if (rawPlanner.experiments && typeof rawPlanner.experiments === 'object') {
        const expKeys = Object.keys(rawPlanner.experiments);
        for (let i = 0; i < expKeys.length; i++) {
          const k = expKeys[i];
          if (k !== '$typeName') rawExp[k] = rawPlanner.experiments[k];
        }
      }
      const existingValues =
        rawExp.values && typeof rawExp.values === 'object' ? rawExp.values : {};
      rawExp.values = {
        ...existingValues,
        'enable-compact-slash-command': {
          value: { case: 'boolValue', value: true }
        }
      };
      rawPlanner.experiments = rawExp;
      rawCfg.plannerConfig = rawPlanner;

      return rawCfg;
    }

    /**
     * Wraps `agentService` (`kB.Provider`) methods so `enable-compact-slash-command: true` is
     * always present on `CascadeConfig` for `sendUserCascadeMessage`, `getSlashCommands`,
     * and `sendAllQueuedMessages` while preserving the default context window configuration.
     */
    function ensureAgentServiceCompactWrapped(agentService) {
      if (!agentService || typeof agentService !== 'object') return;
      cachedAgentService = agentService;
      if (agentService._agyCompactWrapped) return;
      agentService._agyCompactWrapped = true;

      if (typeof agentService.sendUserCascadeMessage === 'function') {
        const origSend = agentService.sendUserCascadeMessage.bind(agentService);
        agentService.sendUserCascadeMessage = async function (req, ...rest) {
          if (req && typeof req === 'object') {
            if (req.cascadeConfig && req.cascadeConfig.$typeName === 'exa.cortex_pb.CascadeConfig') {
              lastGlobalCascadeConfig = req.cascadeConfig;
              if (req.cascadeId) {
                lastCascadeConfigByConvo.set(req.cascadeId, req.cascadeConfig);
              }
            }
            if (req.customAgentSpec && req.cascadeId) {
              lastCustomAgentSpecByConvo.set(req.cascadeId, req.customAgentSpec);
            }
            const baseCfg =
              req.cascadeConfig ||
              (req.cascadeId && lastCascadeConfigByConvo.get(req.cascadeId)) ||
              lastGlobalCascadeConfig;
            req = {
              ...req,
              cascadeConfig: buildCascadeConfigWithCompactExperiment(baseCfg)
            };
          }
          return origSend(req, ...rest);
        };
      }

      if (typeof agentService.getSlashCommands === 'function') {
        const origGetSlash = agentService.getSlashCommands.bind(agentService);
        agentService.getSlashCommands = async function (req, ...rest) {
          if (req && typeof req === 'object') {
            if (req.cascadeConfig && req.cascadeConfig.$typeName === 'exa.cortex_pb.CascadeConfig') {
              lastGlobalCascadeConfig = req.cascadeConfig;
              if (req.cascadeId) {
                lastCascadeConfigByConvo.set(req.cascadeId, req.cascadeConfig);
              }
            }
            if (req.customAgentSpec && req.cascadeId) {
              lastCustomAgentSpecByConvo.set(req.cascadeId, req.customAgentSpec);
            }
            const baseCfg =
              req.cascadeConfig ||
              (req.cascadeId && lastCascadeConfigByConvo.get(req.cascadeId)) ||
              lastGlobalCascadeConfig;
            req = {
              ...req,
              cascadeConfig: buildCascadeConfigWithCompactExperiment(baseCfg)
            };
          }
          return origGetSlash(req, ...rest);
        };
      }

      if (typeof agentService.sendAllQueuedMessages === 'function') {
        const origSendQueued = agentService.sendAllQueuedMessages.bind(agentService);
        agentService.sendAllQueuedMessages = async function (cascadeId, cascadeConfig, ...rest) {
          const baseCfg =
            cascadeConfig ||
            (cascadeId && lastCascadeConfigByConvo.get(cascadeId)) ||
            lastGlobalCascadeConfig;
          return origSendQueued(
            cascadeId,
            buildCascadeConfigWithCompactExperiment(baseCfg),
            ...rest
          );
        };
      }
    }

    /**
     * Scans a fiber's hook linked list (`fiber.memoizedState`) for `i0`'s memoized result
     * (`{ agentScript, conversationId, cascadeConfig, customAgentSpec }`) so we always have
     * the exact `CascadeConfig` for the active conversation even before a message is sent.
     */
    function harvestCascadeConfigFromFiberHooks(fiber) {
      if (!fiber || !fiber.memoizedState) return null;
      let hook = fiber.memoizedState;
      let steps = 0;
      while (hook && steps < 60) {
        steps++;
        const st = hook.memoizedState;
        const val = Array.isArray(st) && st.length === 2 ? st[0] : st;
        if (
          val &&
          typeof val === 'object' &&
          val.cascadeConfig &&
          typeof val.cascadeConfig === 'object' &&
          val.cascadeConfig.$typeName === 'exa.cortex_pb.CascadeConfig'
        ) {
          lastGlobalCascadeConfig = val.cascadeConfig;
          if (val.conversationId && typeof val.conversationId === 'string') {
            lastCascadeConfigByConvo.set(val.conversationId, val.cascadeConfig);
            if (val.customAgentSpec) {
              lastCustomAgentSpecByConvo.set(val.conversationId, val.customAgentSpec);
            }
          }
          return val;
        }
        hook = hook.next;
      }
      return null;
    }

    function enableNativeInlineAutocomplete() {
      const probeEl =
        document.querySelector('[data-testid="agent-input-box"] [data-lexical-editor="true"]') ||
        document.querySelector('[data-testid="agent-input-box"]') ||
        document.querySelector('.agy-shell');
      if (!probeEl) return;

      let fiber = getReactFiber(probeEl);
      let tkaValue = null;
      let anaFiber = null;
      let agentService = null;
      let unbFiber = null;
      let zkbDisabled = null;

      while (fiber) {
        const props = fiber.memoizedProps;
        if (props && typeof props === 'object') {
          if (
            unbFiber === null &&
            'lexicalRef' in props &&
            'handleEnter' in props &&
            'slashCommandItems' in props
          ) {
            unbFiber = fiber;
          }
          if (
            !tkaValue &&
            props.value &&
            typeof props.value === 'object' &&
            props.value.config &&
            props.value.getCache instanceof Map &&
            typeof props.value.get === 'function'
          ) {
            tkaValue = props.value;
          }
          if (
            !anaFiber &&
            props.featureManagerV2 &&
            typeof props.featureManagerV2 === 'object' &&
            'userCohort' in props
          ) {
            anaFiber = fiber;
          }
          if (
            !agentService &&
            props.value &&
            typeof props.value === 'object' &&
            typeof props.value.getAgentInputCompletion === 'function'
          ) {
            agentService = props.value;
          }
          if (
            props.value &&
            typeof props.value === 'object' &&
            typeof props.value.appendOptimisticUserMessage === 'function'
          ) {
            cachedOptimisticTrajectory = props.value;
          }
          if (
            props.value &&
            typeof props.value === 'object' &&
            typeof props.value.getAgentStates === 'function' &&
            typeof props.value.peek === 'function' &&
            typeof props.value.listen === 'function'
          ) {
            cachedTrajectoriesContext = props.value;
          }
          if (
            isContextUsageIndicatorEnabled() &&
            props.value &&
            typeof props.value === 'object' &&
            typeof props.value.getAppVariant === 'function' &&
            'contextUsageIndicator' in props.value &&
            !props.value.contextUsageIndicator
          ) {
            props.value.contextUsageIndicator = { enabled: true };
          }
        }
        harvestCascadeConfigFromFiberHooks(fiber);
        fiber = fiber.return;
      }

      if (agentService) {
        ensureAgentServiceCompactWrapped(agentService);
      }
      if (cachedTrajectoriesContext) {
        observeTrajectoryStateUpdates(cachedTrajectoriesContext);
      }

      // 1. Wrap `agentService.getAgentInputCompletion` on `kB.Provider` FIRST so any subsequent
      //    re-render of `<zkb />` destructures the wrapped function via `lB()`.
      if (agentService && !agentService._agyAutocompleteWrapped) {
        const origGetCompletion = agentService.getAgentInputCompletion.bind(agentService);
        agentService._agyAutocompleteWrapped = true;
        agentService.getAgentInputCompletion = async function (req, opts) {
          let res = null;
          try {
            res = await origGetCompletion(req, opts);
          } catch {}
          if (res && typeof res.replacement === 'string' && res.replacement.length > 0) {
            return res;
          }
          if (opts && opts.signal && opts.signal.aborted) {
            return res || {};
          }
          const replacement = computeLocalInputCompletion(req);
          if (!replacement) {
            return res || {};
          }
          return {
            ...(res && typeof res === 'object' ? res : {}),
            completionId: (req && req.completionId) || '',
            replacement,
            startOffset: req.cursor,
            endOffset: req.cursor
          };
        };
      }

      // 2. Remove `disableInlineCompletion` from `inputComponent.applyFirst`'s `userCohort: ["external"]`
      //    rule so `applyAll`'s `customFlag: "enable-input-autocomplete"` rule is no longer overwritten,
      //    and set `showModelUsage: false` on `inputComponent` so `bqc` does not render the redundant
      //    `<Tpc />` Usage section inside the Context Window popover.
      let configPatched = false;
      const patchInputComponentConfig = (icConfig) => {
        if (!icConfig || typeof icConfig !== 'object') return;
        if (icConfig.default && typeof icConfig.default === 'object' && icConfig.default.showModelUsage === true) {
          icConfig.default.showModelUsage = false;
          configPatched = true;
        }
        if (Array.isArray(icConfig.applyFirst)) {
          for (let i = 0; i < icConfig.applyFirst.length; i++) {
            const rule = icConfig.applyFirst[i];
            if (rule && rule.feature) {
              if ('disableInlineCompletion' in rule.feature) {
                delete rule.feature.disableInlineCompletion;
                configPatched = true;
              }
              if (rule.feature.showModelUsage === true) {
                rule.feature.showModelUsage = false;
                configPatched = true;
              }
            }
          }
        }
        if (Array.isArray(icConfig.applyAll)) {
          for (let i = 0; i < icConfig.applyAll.length; i++) {
            const rule = icConfig.applyAll[i];
            if (rule && rule.feature && rule.feature.showModelUsage === true) {
              rule.feature.showModelUsage = false;
              configPatched = true;
            }
          }
        }
      };

      if (tkaValue && tkaValue.config) {
        patchInputComponentConfig(tkaValue.config.inputComponent);
      }
      if (anaFiber && anaFiber.memoizedProps && anaFiber.memoizedProps.featureManagerV2) {
        const fm = anaFiber.memoizedProps.featureManagerV2;
        if (fm.features) patchInputComponentConfig(fm.features.inputComponent);
        if (fm.platformComponents) patchInputComponentConfig(fm.platformComponents.inputComponent);
      }

      if (tkaValue && tkaValue.getCache instanceof Map) {
        if (configPatched) {
          tkaValue.getCache.delete('inputComponent');
          if (tkaValue.baselineCache instanceof Map) {
            tkaValue.baselineCache.delete('inputComponent');
          }
        }
        const evaluatedIc = tkaValue.get('inputComponent');
        if (evaluatedIc && typeof evaluatedIc === 'object') {
          if (isInputAutocompleteFlagEnabled() && evaluatedIc.disableInlineCompletion === true) {
            evaluatedIc.disableInlineCompletion = false;
            configPatched = true;
          }
          if (evaluatedIc.showModelUsage === true) {
            evaluatedIc.showModelUsage = false;
            configPatched = true;
          }
        }
      }

      // 3. Check if any mounted `<zkb />` inside `Unb` still has `disabled: true` while
      //    `enable-input-autocomplete` is enabled; if so, trigger a state bump on `ana` (or `Unb`)
      //    so `<zkb />` re-renders with `disabled: false` and our wrapped `getAgentInputCompletion`.
      if (unbFiber && isInputAutocompleteFlagEnabled() && !unbFiber.memoizedProps.disabled) {
        const stack = [unbFiber.child];
        let steps = 0;
        while (stack.length > 0 && steps < 60) {
          const node = stack.pop();
          if (!node) continue;
          steps++;
          if (node.sibling) stack.push(node.sibling);
          if (node.child) stack.push(node.child);
          const p = node.memoizedProps;
          if (
            p &&
            typeof p === 'object' &&
            'disabled' in p &&
            'cascadeId' in p &&
            Object.keys(p).length <= 3
          ) {
            zkbDisabled = Boolean(p.disabled);
            break;
          }
        }
      }

      if ((configPatched || zkbDisabled === true) && isInputAutocompleteFlagEnabled()) {
        if (anaFiber && !anaFiber._agyAutocompleteBumped) {
          let hook = anaFiber.memoizedState;
          while (hook) {
            if (
              typeof hook.memoizedState === 'number' &&
              hook.queue &&
              typeof hook.queue.dispatch === 'function'
            ) {
              anaFiber._agyAutocompleteBumped = true;
              if (anaFiber.alternate) anaFiber.alternate._agyAutocompleteBumped = true;
              try {
                hook.queue.dispatch((prev) => (typeof prev === 'number' ? prev + 1 : 1));
              } catch {}
              break;
            }
            hook = hook.next;
          }
        }
        if (unbFiber && !unbFiber._agyAutocompleteBumped) {
          const firstHook = unbFiber.memoizedState;
          if (
            firstHook &&
            typeof firstHook.memoizedState === 'boolean' &&
            firstHook.queue &&
            typeof firstHook.queue.dispatch === 'function'
          ) {
            unbFiber._agyAutocompleteBumped = true;
            if (unbFiber.alternate) unbFiber.alternate._agyAutocompleteBumped = true;
            const cur = firstHook.memoizedState;
            try {
              firstHook.queue.dispatch(!cur);
              requestAnimationFrame(() => {
                try {
                  firstHook.queue.dispatch(cur);
                } catch {}
              });
            } catch {}
          }
        }
      }
    }

    /**
     * Returns the SVG markup for the native `Compact context` button inside
     * `[data-testid="context-usage-panel"]` based on the current state (`ready`, `compacting`, `compacted`).
     */
    function getCompactButtonInnerHtml(state, errorMsg) {
      if (state === 'compacting') {
        return (
          '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 16 16" fill="none" class="agy-compact-spinner shrink-0">' +
          '<circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="2" class="opacity-25"></circle>' +
          '<path d="M14 8a6 6 0 0 0-6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round"></path>' +
          '</svg>' +
          '<span>Compacting context...</span>'
        );
      }
      if (state === 'compacted') {
        return (
          '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 -960 960 960" fill="currentColor" class="shrink-0">' +
          '<path d="M382-240 154-468l57-57 171 171 367-367 57 57-424 424Z"></path>' +
          '</svg>' +
          '<span>Compacted</span>'
        );
      }
      if (state === 'error') {
        return (
          '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 -960 960 960" fill="currentColor" class="shrink-0">' +
          '<path d="M440-40v-167l-64 63-56-56 160-160 160 160-56 56-64-63v167h-80Zm0-520L280-720l56-56 64 63v-167h80v167l64-63 56 56-160 160ZM160-440v-80h640v80H160Z"></path>' +
          '</svg>' +
          '<span>' + (errorMsg || 'Compaction failed — Retry') + '</span>'
        );
      }
      // Native Google Material Symbols `compress` icon used by `/compact` in `language_server.exe`
      return (
        '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 -960 960 960" fill="currentColor" class="shrink-0">' +
        '<path d="M440-40v-167l-64 63-56-56 160-160 160 160-56 56-64-63v167h-80Zm0-520L280-720l56-56 64 63v-167h80v167l64-63 56 56-160 160ZM160-440v-80h640v80H160Z"></path>' +
        '</svg>' +
        '<span>Compact context</span>'
      );
    }

    /**
     * Triggers on-demand trajectory compaction (`/compact`) for `conversationId` using
     * Antigravity's native `SlashCommandScopeItem` (`name: "compact"`, `type: 1` `SYSTEM`)
     * and `CascadeConfig.PlannerConfig.Experiments.Values["enable-compact-slash-command"] = true`.
     */
    async function triggerConversationCompaction(conversationId, panelContext) {
      if (!conversationId || compactingConvoIds.has(conversationId)) {
        return;
      }

      const agentService = (panelContext && panelContext.agentService) || cachedAgentService;
      if (!agentService || typeof agentService.sendUserCascadeMessage !== 'function') {
        return;
      }
      ensureAgentServiceCompactWrapped(agentService);

      const optimisticTrajectory =
        (panelContext && panelContext.optimisticTrajectory) || cachedOptimisticTrajectory;
      const baseCfg =
        (panelContext && panelContext.cascadeConfig) ||
        lastCascadeConfigByConvo.get(conversationId) ||
        lastGlobalCascadeConfig;
      const customAgentSpec =
        (panelContext && panelContext.customAgentSpec) ||
        lastCustomAgentSpecByConvo.get(conversationId);

      const compactItems = [
        {
          chunk: {
            case: 'item',
            value: {
              scopeItem: {
                case: 'slashCommand',
                value: {
                  info: {
                    name: 'compact',
                    type: 1
                  },
                  argumentValues: {}
                }
              }
            }
          }
        }
      ];

      compactingConvoIds.add(conversationId);
      compactErrorByConvo.delete(conversationId);
      customizeContextUsagePanel();

      let optHandle = null;
      if (
        optimisticTrajectory &&
        typeof optimisticTrajectory.appendOptimisticUserMessage === 'function'
      ) {
        try {
          optHandle = optimisticTrajectory.appendOptimisticUserMessage({
            cascadeId: conversationId,
            items: compactItems,
            media: []
          });
        } catch {}
      }

      try {
        await agentService.sendUserCascadeMessage({
          cascadeId: conversationId,
          items: compactItems,
          media: [],
          ...(baseCfg ? { cascadeConfig: baseCfg } : {}),
          ...(customAgentSpec ? { customAgentSpec } : {})
        });
      } catch (err) {
        const msg = err && err.message ? String(err.message) : 'Compaction failed';
        if (optHandle && typeof optHandle.markAsFailed === 'function') {
          try {
            optHandle.markAsFailed(msg);
          } catch {}
        }
        compactErrorByConvo.set(conversationId, 'Retry compact');
      } finally {
        compactingConvoIds.delete(conversationId);
        customizeContextUsagePanel();
      }
    }

    const CUSTOM_CONTEXT_INDICATOR_ATTR = 'data-agy-custom-context-indicator';
    const CUSTOM_CONTEXT_POPOVER_ATTR = 'data-agy-custom-context-popover';
    const CONTEXT_RING_CIRCUMFERENCE = 2 * Math.PI * 6;
    let activeCustomContextPopover = null;
    let activeCustomContextTriggerBtn = null;
    let activeCustomContextConvoId = null;

    function formatContextTokens(tokens) {
      const n = Math.max(0, Math.round(Number(tokens) || 0));
      if (n < 1000) return String(n);
      if (n < 1000000) {
        const s = (n / 1000).toFixed(1);
        return (s.endsWith('.0') ? s.slice(0, -2) : s) + 'K';
      }
      const s = (n / 1000000).toFixed(1);
      return (s.endsWith('.0') ? s.slice(0, -2) : s) + 'M';
    }

    function isContextUsageIndicatorEnabled() {
      let flagEnabled = false;
      try {
        if (window.localStorage) {
          const raw = window.localStorage.getItem('jetski.developer.customFlagOverrides');
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object' && parsed['enable-context-usage-indicator'] === true) {
              flagEnabled = true;
            }
          }
        }
      } catch {}
      if (!flagEnabled) {
        return false;
      }
      try {
        if (!cachedServices) ensureCoreContexts();
        const storageSvc = cachedServices && cachedServices.core && cachedServices.core.storageService;
        if (storageSvc && typeof storageSvc.get === 'function') {
          const val = storageSvc.get('contextUsageIndicatorEnabled');
          if (val === 'false' || val === false) {
            return false;
          }
        }
      } catch {}
      return true;
    }

    function getFooterConversationInfo(footerEl) {
      const info = {
        conversationId: null,
        isRunning: false,
        cascadeConfig: null,
        customAgentSpec: null
      };
      if (!footerEl) return info;

      let curr = getReactFiber(footerEl);
      let depth = 0;
      while (curr && depth < 50) {
        const props = curr.memoizedProps;
        if (props && typeof props === 'object') {
          if (!info.conversationId && typeof props.cascadeId === 'string' && props.cascadeId) {
            info.conversationId = props.cascadeId;
          }
          if (!info.conversationId && typeof props.conversationId === 'string' && props.conversationId) {
            info.conversationId = props.conversationId;
          }
          if (props.isRunning === true) {
            info.isRunning = true;
          }
          if (
            props.value &&
            typeof props.value === 'object' &&
            typeof props.value.sendUserCascadeMessage === 'function'
          ) {
            ensureAgentServiceCompactWrapped(props.value);
          }
          if (
            props.value &&
            typeof props.value === 'object' &&
            typeof props.value.appendOptimisticUserMessage === 'function'
          ) {
            cachedOptimisticTrajectory = props.value;
          }
          if (
            props.value &&
            typeof props.value === 'object' &&
            typeof props.value.getAgentStates === 'function' &&
            typeof props.value.peek === 'function' &&
            typeof props.value.listen === 'function'
          ) {
            cachedTrajectoriesContext = props.value;
          }
        }
        const hookedCfg = harvestCascadeConfigFromFiberHooks(curr);
        if (hookedCfg && !info.cascadeConfig) {
          info.cascadeConfig = hookedCfg.cascadeConfig;
          info.customAgentSpec = hookedCfg.customAgentSpec;
        }
        curr = curr.return;
        depth++;
      }
      return info;
    }

    /**
     * Computes the exact `Upc` / `Vpc` context window usage summary for `conversationId` from
     * `cachedTrajectoriesContext.getAgentStates().get(conversationId).provider.getState()`.
     */
    function computeContextWindowSummaryForConvo(conversationId) {
      if (!conversationId || !cachedTrajectoriesContext || typeof cachedTrajectoriesContext.getAgentStates !== 'function') {
        return null;
      }
      let statesMap = null;
      try {
        statesMap = cachedTrajectoriesContext.getAgentStates();
      } catch {}
      if (!statesMap || typeof statesMap.get !== 'function') return null;

      const entry = statesMap.get(conversationId);
      const provider = entry && entry.provider;
      if (!provider || typeof provider.getState !== 'function') return null;

      let state = null;
      try {
        state = provider.getState();
      } catch {}
      const usage = state && state.contextWindowUsage;
      const maxTokens = (usage && Number(usage.maxContextTokens)) || 256000;
      if (maxTokens <= 0) {
        return null;
      }

      const usedTokens = Math.max(0, Number(usage && usage.estimatedTokensUsed) || 0);
      if (usedTokens === 0) {
        return {
          usedTokens: 0,
          maxTokens,
          usedFraction: 0,
          instructionTokens: 0,
          conversationTokens: 0,
          freeTokens: maxTokens,
          compactedSinceLastCall: false
        };
      }

      const tokenGroups = Array.isArray(usage.tokenGroups) ? usage.tokenGroups : [];
      let rawChatTokens = 0;
      for (let i = 0; i < tokenGroups.length; i++) {
        const g = tokenGroups[i];
        if (
          g &&
          (g.type === 7 || g.type === 'TOKEN_TYPE_CHAT_MESSAGES' || g.type === 'CHAT_MESSAGES')
        ) {
          rawChatTokens += Number(g.numTokens) || 0;
        }
      }
      const conversationTokens = Math.min(rawChatTokens, usedTokens);
      const instructionTokens = Math.max(0, usedTokens - conversationTokens);
      const freeTokens = Math.max(0, maxTokens - usedTokens);
      const usedFraction = Math.min(1, usedTokens / maxTokens);

      let compactedSinceLastCall = false;
      const lastStepIndex = typeof usage.lastStepIndex === 'number' ? usage.lastStepIndex : 0;
      const steps =
        state.trajectorySlice && Array.isArray(state.trajectorySlice.stepsInSlice)
          ? state.trajectorySlice.stepsInSlice
          : [];
      for (let d = steps.length - 1; d >= 0; d--) {
        const step = steps[d];
        const stepIdx =
          step &&
          step.metadata &&
          step.metadata.sourceTrajectoryStepInfo &&
          typeof step.metadata.sourceTrajectoryStepInfo.stepIndex === 'number'
            ? step.metadata.sourceTrajectoryStepInfo.stepIndex
            : -1;
        if (stepIdx >= 0 && stepIdx < lastStepIndex) {
          break;
        }
        if (
          stepIdx >= 0 &&
          (step.type === 23 || step.type === 'CORTEX_STEP_TYPE_CHECKPOINT') &&
          (step.status === 3 || step.status === 'CORTEX__STEP_STATUS_DONE' || step.status === 'CORTEX_STEP_STATUS_DONE') &&
          (!step.step || step.step.case !== 'checkpoint' || !step.step.value || !step.step.value.intentOnly)
        ) {
          compactedSinceLastCall = true;
          break;
        }
      }
      if (
        !compactedSinceLastCall &&
        Array.isArray(state.compactedAtStepIndices) &&
        state.compactedAtStepIndices.some((idx) => Number(idx) >= lastStepIndex)
      ) {
        compactedSinceLastCall = true;
      }

      return {
        usedTokens,
        maxTokens,
        usedFraction,
        instructionTokens,
        conversationTokens,
        freeTokens,
        compactedSinceLastCall
      };
    }

    function closeCustomContextUsagePopover() {
      if (activeCustomContextPopover) {
        activeCustomContextPopover.remove();
        activeCustomContextPopover = null;
      }
      if (activeCustomContextTriggerBtn) {
        activeCustomContextTriggerBtn.setAttribute('aria-expanded', 'false');
        activeCustomContextTriggerBtn = null;
      }
      activeCustomContextConvoId = null;
    }

    function updateCustomContextPopoverPosition() {
      if (!activeCustomContextPopover || !activeCustomContextTriggerBtn || !document.body.contains(activeCustomContextTriggerBtn)) {
        closeCustomContextUsagePopover();
        return;
      }
      const rect = activeCustomContextTriggerBtn.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        closeCustomContextUsagePopover();
        return;
      }
      const bottomPx = Math.max(
        8,
        Math.min(Math.max(8, window.innerHeight - 280), Math.round(window.innerHeight - rect.top + 8))
      );
      const rightPx = Math.max(
        8,
        Math.min(Math.max(8, window.innerWidth - 328), Math.round(window.innerWidth - rect.right))
      );
      activeCustomContextPopover.style.bottom = bottomPx + 'px';
      activeCustomContextPopover.style.right = rightPx + 'px';
    }

    function updateCustomContextPopoverContent(panel, summary, footerInfo) {
      if (!panel || !summary) return;
      const percent = Math.round(summary.usedFraction * 100);
      const instPct = summary.maxTokens > 0 ? (summary.instructionTokens / summary.maxTokens) * 100 : 0;
      const convoPct = summary.maxTokens > 0 ? (summary.conversationTokens / summary.maxTokens) * 100 : 0;

      panel._agySummary = summary;
      if (footerInfo) {
        if (footerInfo.conversationId) {
          panel._agyConversationId = footerInfo.conversationId;
          panel.setAttribute('data-conversation-id', footerInfo.conversationId);
        }
        panel._agyIsRunning = Boolean(footerInfo.isRunning);
        if (footerInfo.cascadeConfig) panel._agyCascadeConfig = footerInfo.cascadeConfig;
        if (footerInfo.customAgentSpec) panel._agyCustomAgentSpec = footerInfo.customAgentSpec;
      }

      const pctEl = panel.querySelector('[data-agy-cw-metric="percent"]');
      if (pctEl && pctEl.textContent !== percent + '%') {
        pctEl.textContent = percent + '%';
      }
      const usedOfMaxEl = panel.querySelector('[data-agy-cw-metric="used-of-max"]');
      const usedOfMaxText =
        formatContextTokens(summary.usedTokens) + ' of ' + formatContextTokens(summary.maxTokens) + ' tokens used';
      if (usedOfMaxEl && usedOfMaxEl.textContent !== usedOfMaxText) {
        usedOfMaxEl.textContent = usedOfMaxText;
      }
      const barContainer = panel.querySelector('[data-agy-cw-metric="bar"]');
      if (barContainer) {
        const barAria = percent + '% of the context window used';
        if (barContainer.getAttribute('aria-label') !== barAria) {
          barContainer.setAttribute('aria-label', barAria);
        }
      }
      const instBar = panel.querySelector('[data-agy-cw-metric="bar-inst"]');
      if (instBar) {
        instBar.style.width = instPct + '%';
      }
      const convoBar = panel.querySelector('[data-agy-cw-metric="bar-convo"]');
      if (convoBar) {
        convoBar.style.width = convoPct + '%';
      }
      const instVal = panel.querySelector('[data-agy-cw-metric="val-inst"]');
      const instStr = formatContextTokens(summary.instructionTokens);
      if (instVal && instVal.textContent !== instStr) {
        instVal.textContent = instStr;
      }
      const convoVal = panel.querySelector('[data-agy-cw-metric="val-convo"]');
      const convoStr = formatContextTokens(summary.conversationTokens);
      if (convoVal && convoVal.textContent !== convoStr) {
        convoVal.textContent = convoStr;
      }
      const freeVal = panel.querySelector('[data-agy-cw-metric="val-free"]');
      const freeStr = formatContextTokens(summary.freeTokens);
      if (freeVal && freeVal.textContent !== freeStr) {
        freeVal.textContent = freeStr;
      }
      const descEl = panel.querySelector('[data-agy-cw-metric="desc"]');
      const descStr = summary.compactedSinceLastCall
        ? 'Compacted since the last response; counts update after the next one.'
        : 'When it fills up, older turns are summarized to make room.';
      if (descEl && descEl.textContent !== descStr) {
        descEl.textContent = descStr;
      }
    }

    function openCustomContextUsagePopover(triggerBtn, footerEl) {
      closeCustomContextUsagePopover();
      // Fallback for menus that ignore outside presses inside the composer footer. Any other
      // footer trigger still marked aria-expanded="true" (model selector, mode picker) owns an
      // open native menu, so toggling its trigger closes that menu before this popover mounts.
      try {
        const openTriggers = (footerEl || document).querySelectorAll('[aria-expanded="true"]');
        for (let i = 0; i < openTriggers.length; i++) {
          const t = openTriggers[i];
          if (t === triggerBtn || t.hasAttribute(CUSTOM_CONTEXT_INDICATOR_ATTR)) continue;
          if (typeof t.click === 'function') t.click();
        }
      } catch {}
      const footerInfo = getFooterConversationInfo(footerEl);
      const conversationId = footerInfo.conversationId || triggerBtn.getAttribute('data-conversation-id');
      const summary = computeContextWindowSummaryForConvo(conversationId);
      if (!summary) return;

      const wrapper = document.createElement('div');
      wrapper.setAttribute(CUSTOM_CONTEXT_POPOVER_ATTR, 'true');
      wrapper.className = 'fixed z-[6000]';

      const popup = document.createElement('div');
      popup.setAttribute('data-popover-popup', '');
      popup.className =
        'agy-overlay surface-glass bg-card text-foreground outline-none rounded-lg border border-border shadow-md no-focus-ring flex flex-col gap-px w-80 p-0 animate-slideIn';

      const scrollWrap = document.createElement('div');
      scrollWrap.className =
        'overflow-y-auto overscroll-y-none w-full max-h-96 flex flex-col gap-px scrollbar-none';

      const panel = document.createElement('div');
      panel.setAttribute('data-testid', 'context-usage-panel');
      panel.className = 'flex flex-col gap-2 p-3 text-xs';
      panel.innerHTML =
        '<div class="flex items-center justify-between">' +
          '<span class="font-medium uppercase tracking-wide text-muted-foreground">Context window</span>' +
          '<span data-agy-cw-metric="percent" class="font-medium tabular-nums text-foreground"></span>' +
        '</div>' +
        '<div data-agy-cw-metric="used-of-max" class="text-foreground tabular-nums"></div>' +
        '<div data-agy-cw-metric="bar" class="flex h-1.5 w-full overflow-hidden rounded-full bg-muted" role="img">' +
          '<div data-agy-cw-metric="bar-inst" class="h-full bg-foreground/70"></div>' +
          '<div data-agy-cw-metric="bar-convo" class="h-full bg-foreground/40"></div>' +
        '</div>' +
        '<dl class="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1">' +
          '<span aria-hidden="true" class="h-2 w-2 rounded-full bg-foreground/70"></span>' +
          '<dt class="text-foreground">Instructions and tools</dt>' +
          '<dd data-agy-cw-metric="val-inst" class="text-right tabular-nums text-foreground"></dd>' +
          '<span aria-hidden="true" class="h-2 w-2 rounded-full bg-foreground/40"></span>' +
          '<dt class="text-foreground">Conversation</dt>' +
          '<dd data-agy-cw-metric="val-convo" class="text-right tabular-nums text-foreground"></dd>' +
          '<span aria-hidden="true" class="h-2 w-2 rounded-full border border-foreground/30 bg-muted"></span>' +
          '<dt class="text-foreground">Free</dt>' +
          '<dd data-agy-cw-metric="val-free" class="text-right tabular-nums text-foreground"></dd>' +
        '</dl>' +
        '<p data-agy-cw-metric="desc" class="text-muted-foreground"></p>';

      scrollWrap.appendChild(panel);
      popup.appendChild(scrollWrap);
      wrapper.appendChild(popup);
      document.body.appendChild(wrapper);

      activeCustomContextPopover = wrapper;
      activeCustomContextTriggerBtn = triggerBtn;
      activeCustomContextConvoId = conversationId;
      triggerBtn.setAttribute('aria-expanded', 'true');

      updateCustomContextPopoverContent(panel, summary, footerInfo);
      updateCustomContextPopoverPosition();
      customizeContextUsagePanel();
    }

    /**
     * Mounts and updates `[data-testid="context-usage-indicator"]` inside `.agy-composer-footer`
     * on Antigravity 2.30.0+ where `buildBindings.contextUsageIndicator` is omitted from the external
     * bundle (`f_0000ca`), while automatically deferring to any native indicator if present.
     */
    function syncCustomContextUsageIndicators() {
      const enabled = isContextUsageIndicatorEnabled();
      const footers = document.querySelectorAll('.agy-composer-footer');

      for (let i = 0; i < footers.length; i++) {
        const footer = footers[i];
        const nativeIndicator = footer.querySelector(
          '[data-testid="context-usage-indicator"]:not([' + CUSTOM_CONTEXT_INDICATOR_ATTR + '="true"])'
        );
        const existingCustom = footer.querySelector(
          'button[' + CUSTOM_CONTEXT_INDICATOR_ATTR + '="true"]'
        );

        if (nativeIndicator || !enabled) {
          if (existingCustom) {
            if (activeCustomContextTriggerBtn === existingCustom) {
              closeCustomContextUsagePopover();
            }
            existingCustom.remove();
          }
          continue;
        }

        const footerInfo = getFooterConversationInfo(footer);
        const conversationId = footerInfo.conversationId;
        const summary = conversationId ? computeContextWindowSummaryForConvo(conversationId) : null;

        if (!summary) {
          if (existingCustom) {
            if (activeCustomContextTriggerBtn === existingCustom) {
              closeCustomContextUsagePopover();
            }
            existingCustom.remove();
          }
          continue;
        }

        const rightToolbar =
          footer.querySelector('.shrink-0.flex.items-center') || footer.lastElementChild;
        if (!rightToolbar) continue;

        let btn = existingCustom;
        if (!btn) {
          btn = document.createElement('button');
          btn.type = 'button';
          btn.setAttribute('data-testid', 'context-usage-indicator');
          btn.setAttribute(CUSTOM_CONTEXT_INDICATOR_ATTR, 'true');
          btn.setAttribute('aria-expanded', 'false');
          btn.innerHTML =
            '<svg aria-hidden="true" viewBox="0 0 16 16" class="h-3.5 w-3.5 -rotate-90">' +
              '<circle cx="8" cy="8" r="6" fill="none" stroke-width="2" class="stroke-current opacity-25"></circle>' +
              '<circle data-agy-cw-ring="fg" cx="8" cy="8" r="6" fill="none" stroke-width="2" stroke-linecap="round" stroke-dasharray="' +
                CONTEXT_RING_CIRCUMFERENCE +
                '" stroke-dashoffset="' +
                CONTEXT_RING_CIRCUMFERENCE +
                '" class="stroke-current"></circle>' +
            '</svg>' +
            '<span data-agy-cw-label="true">0%</span>';

          btn.addEventListener('click', (e) => {
            // Do NOT call stopPropagation here. Native Base UI / Floating UI menus such as the
            // model selector dismiss themselves through a document-level outside-press listener.
            // Swallowing the click left the model menu open underneath this popover, so both
            // overlays stacked on top of each other.
            e.preventDefault();
            if (activeCustomContextPopover && activeCustomContextTriggerBtn === btn) {
              closeCustomContextUsagePopover();
            } else {
              openCustomContextUsagePopover(btn, footer);
            }
          });

          const anchorBefore = rightToolbar.lastElementChild;
          if (anchorBefore) {
            rightToolbar.insertBefore(btn, anchorBefore);
          } else {
            rightToolbar.appendChild(btn);
          }
        } else {
          const anchorBefore = rightToolbar.lastElementChild;
          if (anchorBefore && anchorBefore !== btn && btn.nextElementSibling !== anchorBefore) {
            rightToolbar.insertBefore(btn, anchorBefore);
          }
        }

        const percent = Math.round(summary.usedFraction * 100);
        const isWarning = summary.usedFraction >= 0.8;
        const targetClass =
          'agy-button agy-button-xs inline-flex items-center font-medium transition-colors select-none outline-none cursor-pointer justify-center disabled:opacity-50 bg-transparent hover:text-foreground hover:bg-secondary focus-visible:text-foreground focus-visible:bg-secondary h-6 text-xs rounded-md px-2.5 gap-1 tabular-nums ' +
          (isWarning ? 'text-warning' : 'text-muted-foreground');
        if (btn.className !== targetClass) {
          btn.className = targetClass;
        }
        if (btn.getAttribute('data-conversation-id') !== conversationId) {
          btn.setAttribute('data-conversation-id', conversationId);
        }
        const targetAria = summary.compactedSinceLastCall
          ? 'Context window about ' + percent + '% full, compacted since the last response'
          : 'Context window ' + percent + '% full';
        if (btn.getAttribute('aria-label') !== targetAria) {
          btn.setAttribute('aria-label', targetAria);
        }

        const fgCircle = btn.querySelector('[data-agy-cw-ring="fg"]');
        const targetOffset = String(CONTEXT_RING_CIRCUMFERENCE * (1 - summary.usedFraction));
        if (fgCircle && fgCircle.getAttribute('stroke-dashoffset') !== targetOffset) {
          fgCircle.setAttribute('stroke-dashoffset', targetOffset);
        }

        const labelSpan = btn.querySelector('[data-agy-cw-label="true"]');
        const targetLabel = (summary.compactedSinceLastCall ? '~' : '') + percent + '%';
        if (labelSpan && labelSpan.textContent !== targetLabel) {
          labelSpan.textContent = targetLabel;
        }

        if (activeCustomContextPopover && activeCustomContextTriggerBtn === btn) {
          const panel = activeCustomContextPopover.querySelector('[data-testid="context-usage-panel"]');
          if (panel) {
            updateCustomContextPopoverContent(panel, summary, footerInfo);
          }
          updateCustomContextPopoverPosition();
        }
      }

      if (
        activeCustomContextPopover &&
        (!activeCustomContextTriggerBtn || !document.body.contains(activeCustomContextTriggerBtn))
      ) {
        closeCustomContextUsagePopover();
      }
    }

    if (hasFeature('contextUsageIndicator')) {
      document.addEventListener(
        'pointerdown',
        (e) => {
          if (!activeCustomContextPopover) return;
          const target = e.target;
          if (
            target &&
            (activeCustomContextPopover.contains(target) ||
              (activeCustomContextTriggerBtn && activeCustomContextTriggerBtn.contains(target)))
          ) {
            return;
          }
          closeCustomContextUsagePopover();
        },
        true
      );

      document.addEventListener(
        'keydown',
        (e) => {
          if (e.key === 'Escape' && activeCustomContextPopover) {
            closeCustomContextUsagePopover();
          }
        },
        true
      );
    }

    /**
     * Customizes `[data-testid="context-usage-panel"]` inside the Context Window popover:
     * 1. Removes any sibling `div.border-t` (`<Tpc />` Usage section) if present.
     * 2. Mounts and updates a native `Compact context` action button (`[data-testid="context-usage-compact-button"]`)
     *    at the bottom of `[data-testid="context-usage-panel"]`.
     */
    function customizeContextUsagePanel() {
      const panels = document.querySelectorAll('[data-testid="context-usage-panel"]');
      if (panels.length === 0) return;

      for (let i = 0; i < panels.length; i++) {
        const panel = panels[i];

        // Remove any sibling `<Tpc />` Usage section wrapper if it was rendered before config patch
        const nextSib = panel.nextElementSibling;
        if (nextSib && nextSib.classList && nextSib.classList.contains('border-t')) {
          nextSib.style.display = 'none';
        }

        // Walk up the React fiber tree from `panel` (`dqc`) through the portal to `bqc`, `hwc`, `kwc`,
        // `M1a.Provider`, and `kB.Provider` (or read attached `_agy*` metadata on 2.30.0+ custom popover).
        let fiber = getReactFiber(panel);
        let summary = panel._agySummary || null;
        let conversationId = panel._agyConversationId || panel.getAttribute('data-conversation-id') || null;
        let isRunning = Boolean(panel._agyIsRunning);
        let cascadeConfig = panel._agyCascadeConfig || null;
        let customAgentSpec = panel._agyCustomAgentSpec || null;
        let agentService = cachedAgentService;
        let optimisticTrajectory = cachedOptimisticTrajectory;

        while (fiber) {
          const props = fiber.memoizedProps;
          if (props && typeof props === 'object') {
            if (
              !summary &&
              props.summary &&
              typeof props.summary === 'object' &&
              typeof props.summary.usedTokens === 'number'
            ) {
              summary = props.summary;
            }
            if (
              !conversationId &&
              typeof props.conversationId === 'string' &&
              props.conversationId
            ) {
              conversationId = props.conversationId;
            }
            if ('contextUsageIndicator' in props && 'cascadeId' in props) {
              if (!conversationId && typeof props.cascadeId === 'string') {
                conversationId = props.cascadeId;
              }
              if (props.isRunning) {
                isRunning = true;
              }
            }
            if (
              props.value &&
              typeof props.value === 'object' &&
              typeof props.value.sendUserCascadeMessage === 'function'
            ) {
              agentService = props.value;
              ensureAgentServiceCompactWrapped(agentService);
            }
            if (
              props.value &&
              typeof props.value === 'object' &&
              typeof props.value.appendOptimisticUserMessage === 'function'
            ) {
              optimisticTrajectory = props.value;
              cachedOptimisticTrajectory = optimisticTrajectory;
            }
            if (
              props.value &&
              typeof props.value === 'object' &&
              typeof props.value.getAgentStates === 'function' &&
              typeof props.value.peek === 'function' &&
              typeof props.value.listen === 'function'
            ) {
              cachedTrajectoriesContext = props.value;
            }
          }
          const hookedCfg = harvestCascadeConfigFromFiberHooks(fiber);
          if (hookedCfg && !cascadeConfig) {
            cascadeConfig = hookedCfg.cascadeConfig;
            customAgentSpec = hookedCfg.customAgentSpec;
          }
          fiber = fiber.return;
        }

        if (cachedTrajectoriesContext) {
          observeTrajectoryStateUpdates(cachedTrajectoriesContext);
        }

        // Also check Redux `trajectorySummaries` run status for `conversationId`
        if (
          conversationId &&
          cachedReduxStore &&
          typeof cachedReduxStore.getState === 'function'
        ) {
          try {
            const st = cachedReduxStore.getState();
            const trajSum =
              st &&
              st.trajectorySummaries &&
              st.trajectorySummaries.summaries &&
              st.trajectorySummaries.summaries[conversationId];
            if (trajSum) {
              const s = trajSum.status;
              if (
                s === 'CASCADE_RUN_STATUS_RUNNING' ||
                s === 'CASCADE_RUN_STATUS_CANCELING' ||
                s === 'CASCADE_RUN_STATUS_BUSY' ||
                s === 2 ||
                s === 3 ||
                s === 4
              ) {
                isRunning = true;
              }
            }
          } catch {}
        }

        const isCompacting = Boolean(conversationId && compactingConvoIds.has(conversationId));
        const isCompacted = Boolean(summary && summary.compactedSinceLastCall && !isCompacting);
        const hasConvoTokens = !summary || summary.conversationTokens > 0;
        const errText = conversationId ? compactErrorByConvo.get(conversationId) : null;

        let btnState = 'ready';
        if (isCompacting) {
          btnState = 'compacting';
        } else if (isCompacted) {
          btnState = 'compacted';
        } else if (errText) {
          btnState = 'error';
        }

        const isDisabled = Boolean(
          !conversationId || isCompacting || isRunning || !hasConvoTokens
        );

        let container = panel.querySelector('[data-testid="' + COMPACT_CONTAINER_TEST_ID + '"]');
        let btn = container
          ? container.querySelector('[data-testid="' + COMPACT_BUTTON_TEST_ID + '"]')
          : null;

        if (!container || !btn) {
          if (container) {
            container.remove();
          }
          container = document.createElement('div');
          container.setAttribute('data-testid', COMPACT_CONTAINER_TEST_ID);
          container.className = 'pt-2 mt-0.5 border-t border-border/60 flex flex-col gap-2';

          btn = document.createElement('button');
          btn.type = 'button';
          btn.setAttribute('data-testid', COMPACT_BUTTON_TEST_ID);
          btn.className =
            'agy-button inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-border bg-secondary/50 px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary active:bg-secondary/80 disabled:pointer-events-none disabled:opacity-50 cursor-pointer select-none outline-none focus-visible:ring-1 focus-visible:ring-primary';

          btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const cid = btn.getAttribute('data-conversation-id');
            if (!cid || btn.disabled) return;
            void triggerConversationCompaction(cid, btn._agyPanelContext);
          });

          container.appendChild(btn);
          panel.appendChild(container);
        }

        if (conversationId) {
          panel._agyConversationId = conversationId;
          panel.setAttribute('data-conversation-id', conversationId);
          container.setAttribute('data-conversation-id', conversationId);
          btn.setAttribute('data-conversation-id', conversationId);
        }

        btn._agyPanelContext = {
          agentService,
          optimisticTrajectory,
          cascadeConfig,
          customAgentSpec
        };

        const prevState = btn.getAttribute('data-compact-state');
        if (prevState !== btnState) {
          btn.setAttribute('data-compact-state', btnState);
          btn.innerHTML = getCompactButtonInnerHtml(btnState, errText);
        }

        if (btn.disabled !== isDisabled) {
          btn.disabled = isDisabled;
        }

        const tooltipText = isCompacting
          ? 'Summarizing and compacting older conversation turns...'
          : isCompacted
            ? 'Context window was compacted since the last response'
            : !hasConvoTokens
              ? 'No conversation turns to compact yet'
              : isRunning
                ? 'Wait for the current response to finish before compacting'
                : 'Summarize older turns to free up context window tokens (/compact)';
        if (btn.title !== tooltipText) {
          btn.title = tooltipText;
          btn.setAttribute('aria-label', tooltipText);
        }
      }
    }

    function runMainWorldPass() {
      if (hasFeature('viewInFileExplorer')) {
        injectOpenInExplorerMenuItem();
      }
      if (hasFeature('usageLimitPill')) {
        mountUsageLimitPill();
      }
      if (hasFeature('voiceLiveButton')) {
        syncVoiceAgentSwitchButtons();
      }
      if (hasFeature('keepFinishedAtTop')) {
        syncFinishedConversationsToTop();
      }
      if (hasFeature('curatedFeatureFlags')) {
        cleanLegacyContextLimitStorage();
      }
      if (hasFeature('bottomTerminalDrawer')) {
        ensureBottomTerminalPlacementDefault();
      }
      if (hasFeature('inlineAutocomplete')) {
        enableNativeInlineAutocomplete();
      }
      if (hasFeature('contextUsageIndicator')) {
        syncCustomContextUsageIndicators();
        customizeContextUsagePanel();
      }
      if (hasFeature('runningEmptyIcon')) {
        const runningEmptyPath = document.querySelector('[data-testid="running-empty"] > svg > path');
        if (runningEmptyPath && !runningEmptyPath.hasAttribute('data-agy-task-alt')) {
          runningEmptyPath.setAttribute('data-agy-task-alt', 'true');
          runningEmptyPath.setAttribute(
            'd',
            'M480.07-100q-78.84,0-148.2-29.92T211.18-211.13T129.93-331.76T100-479.93t29.92-148.2t81.22-120.68T331.8-830.07T480-860q63.2,0 119.6,19t103.47,53l-43.38,44.38q-38.77-26.69-83.99-41.54T480-800q-133,0-226.5,93.5T160-480t93.5,226.5T480-160t226.5-93.5T800-480q0-21.08-2.77-41.69t-8.31-40.08l48.46-48.84q11,30.85 16.81,63.46T860-480q0,78.85-29.92,148.2T748.87-211.15T628.24-129.93T480.07-100ZM423.23-309.85L267.08-466l42.15-42.15l114,114L817.85-789.38L860-747.23L423.23-309.85Z'
          );
        }
      }
    }

    let rafId = null;
    const obs = new MutationObserver(() => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        runMainWorldPass();
      });
    });

    if (document.body) {
      obs.observe(document.body, {
        childList: true,
        subtree: true
      });
      if (document.documentElement && hasFeature('usageLimitPill') && hasFeature('sidebarNavCollapse')) {
        const rootAttrObs = new MutationObserver(() => {
          mountUsageLimitPill();
        });
        rootAttrObs.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ['data-agy-nav-collapsed']
        });
      }
      if (hasFeature('usageLimitPill') || hasFeature('voiceLiveButton') || hasFeature('contextUsageIndicator')) {
        window.addEventListener('resize', () => {
          requestAnimationFrame(() => {
            if (hasFeature('usageLimitPill')) {
              mountUsageLimitPill();
            }
            if (hasFeature('voiceLiveButton')) {
              repositionVoiceDockAboveComposer(null);
            }
            if (hasFeature('contextUsageIndicator')) {
              updateCustomContextPopoverPosition();
            }
          });
        });
      }
      if (hasFeature('usageLimitPill')) {
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            const forceExpired =
              hasExpiredQuotaBucket() && Date.now() - lastExpiredQuotaRefreshTs > 15000;
            if (forceExpired) {
              lastExpiredQuotaRefreshTs = Date.now();
              fetchQuotaGroups(true);
            } else if (Date.now() - lastQuotaFetchTs > 55000) {
              fetchQuotaGroups(false);
            }
            updateUsageLimitPillUI();
          }
        });
      }
      runMainWorldPass();
      if (hasFeature('usageLimitPill')) {
        setTimeout(() => fetchQuotaGroups(false), 1200);
        setInterval(() => {
          if (document.visibilityState !== 'hidden') {
            const forceExpired =
              hasExpiredQuotaBucket() && Date.now() - lastExpiredQuotaRefreshTs > 15000;
            if (forceExpired) {
              lastExpiredQuotaRefreshTs = Date.now();
            }
            fetchQuotaGroups(forceExpired);
            updateUsageLimitPillUI();
          }
        }, 60000);
      }
    }
  }

  /**
   * Injects `initMainWorldBridge` into the renderer's main JavaScript world.
   */
  function ensureMainWorldBridgeInjected() {
    const needsMainWorld =
      isFeatureEnabled('usageLimitPill') ||
      isFeatureEnabled('voiceLiveButton') ||
      isFeatureEnabled('viewInFileExplorer') ||
      isFeatureEnabled('keepFinishedAtTop') ||
      isFeatureEnabled('bottomTerminalDrawer') ||
      isFeatureEnabled('inlineAutocomplete') ||
      isFeatureEnabled('contextUsageIndicator') ||
      isFeatureEnabled('curatedFeatureFlags') ||
      isFeatureEnabled('runningEmptyIcon');
    if (!needsMainWorld || mainWorldInjected || !g.document || !g.document.body) {
      return;
    }
    mainWorldInjected = true;
    const code = '(' + initMainWorldBridge.toString() + ')(' + JSON.stringify(FEATURES) + ');';
    if (webFrame && typeof webFrame.executeJavaScript === 'function') {
      try {
        void webFrame.executeJavaScript(code).catch(() => undefined);
        return;
      } catch {}
    }
    try {
      const scriptEl = g.document.createElement('script');
      scriptEl.textContent = code;
      (g.document.head || g.document.documentElement).appendChild(scriptEl);
      scriptEl.remove();
    } catch {}
  }

  /**
   * Injects the stylesheet into `<head>` that handles:
   * 1. Hiding `[data-testid="sidebar-navigation-items"]` and collapsing surrounding margins.
   * 2. Hiding `[data-testid="title-menu-bar"]` and its 35px wrapper when `data-agy-nav-collapsed="true"`,
   *    adding `padding-right` for Windows' native `-  []  X` `titleBarOverlay` controls so `Open IDE`
   *    and right-hand buttons never overlap the caption buttons, and enabling `-webkit-app-region: drag`
   *    on the exposed 40px top header bar.
   * 3. Hiding the bottom Settings footer bar in `[role="navigation"][aria-label="Sidebar"]` so the
   *    Conversations list extends all the way to the bottom edge.
   * 4. Styling our header buttons, Usage Limit popover, and native-matched tooltip.
   */
  function ensureStylesInjected() {
    const doc = g.document;
    if (!doc || !doc.head || doc.getElementById(STYLE_ELEMENT_ID)) {
      return;
    }

    const cssParts = [];

    if (isFeatureEnabled('sidebarNavCollapse')) {
      cssParts.push(`
      /* 1. Hide the 3-item top navigation block (+ New Conversation, Automations, Customizations) */
      html[${ATTR_COLLAPSED}="true"] [data-testid="sidebar-navigation-items"],
      html[${ATTR_COLLAPSED}="true"] div.px-2:has(> [data-testid="sidebar-navigation-items"]),
      html[${ATTR_COLLAPSED}="true"] [${ATTR_NAV_BLOCK}="true"] {
        display: none !important;
      }

      /* Remove extra vertical gap between the 40px top bar and the Conversations scroll area when collapsed */
      html[${ATTR_COLLAPSED}="true"] [role="navigation"][aria-label="Sidebar"] > div.mb-3:first-child {
        margin-bottom: 0 !important;
      }
      html[${ATTR_COLLAPSED}="true"] div.px-2:has(> [data-testid="sidebar-navigation-items"]) + div.mt-3,
      html[${ATTR_COLLAPSED}="true"] [${ATTR_NAV_BLOCK}="true"] + div.mt-3 {
        margin-top: 0 !important;
      }

      /* 2. Hide the 35px top application menu bar (Antigravity, Workspace, View, Window) */
      html[${ATTR_COLLAPSED}="true"] [data-testid="title-menu-bar"],
      html[${ATTR_COLLAPSED}="true"] .agy-shell > div.shrink-0:has(> [data-testid="title-menu-bar"]),
      html[${ATTR_COLLAPSED}="true"] [${ATTR_TOPBAR_WRAPPER}="true"] {
        display: none !important;
      }

      /* Reserve space on the top-right for Windows native titleBarOverlay (- [] X) when the 35px top bar is hidden. */
      html[${ATTR_COLLAPSED}="true"] .agy-shell > div.flex-1 > div.absolute.right-0.z-50 > div {
        padding-right: max(138px, calc(100vw - env(titlebar-area-width, 100vw))) !important;
      }
      html[${ATTR_COLLAPSED}="true"] [data-testid="pane-titlebar-toolbar"]:not([style*="padding-right: 8px"]),
      html[${ATTR_COLLAPSED}="true"] [data-testid="pane-titlebar-toolbar"]:has([data-testid="header-usage-limit-pill"]) {
        padding-right: max(8px, calc(var(--right-cluster-width, 146px) - 4px - var(--aux-pane-width, 0px) - var(--card-gap-right, 0px))) !important;
      }
      html[${ATTR_COLLAPSED}="true"] [data-side-panel-focus-scope="true"] > div[data-active-tab-id] {
        padding-right: calc(var(--right-cluster-width, 218px) + 4px) !important;
      }

      /* Keep the window draggable along the exposed 40px top header row when the 35px menu bar is hidden */
      html[${ATTR_COLLAPSED}="true"] [role="navigation"][aria-label="Sidebar"] > div:first-child,
      html[${ATTR_COLLAPSED}="true"] .agy-sheet [class*="@container/titlebar"],
      html[${ATTR_COLLAPSED}="true"] [data-side-panel-focus-scope="true"] > div[data-active-tab-id],
      html[${ATTR_COLLAPSED}="true"] [data-testid="plugin-view-title-bar"] {
        -webkit-app-region: drag !important;
      }

      /* Ensure interactive controls inside the 40px header row remain clickable (no-drag) */
      html[${ATTR_COLLAPSED}="true"] .agy-shell > div.flex-1 > div.absolute.left-0.z-50,
      html[${ATTR_COLLAPSED}="true"] .agy-shell > div.flex-1 > div.absolute.right-0.z-50,
      html[${ATTR_COLLAPSED}="true"] [data-testid="pane-titlebar-toolbar"],
      html[${ATTR_COLLAPSED}="true"] [data-testid="sidebar-sash"],
      html[${ATTR_COLLAPSED}="true"] [data-testid="side-panel-sash"],
      html[${ATTR_COLLAPSED}="true"] [role="navigation"][aria-label="Sidebar"] > div:first-child button,
      html[${ATTR_COLLAPSED}="true"] [role="navigation"][aria-label="Sidebar"] > div:first-child [role="button"],
      html[${ATTR_COLLAPSED}="true"] [data-testid="plugin-view-title-bar"] button,
      html[${ATTR_COLLAPSED}="true"] [data-testid="plugin-view-title-bar"] [role="button"],
      html[${ATTR_COLLAPSED}="true"] [data-side-panel-focus-scope="true"] > div[data-active-tab-id] button,
      html[${ATTR_COLLAPSED}="true"] [data-side-panel-focus-scope="true"] > div[data-active-tab-id] [role="button"],
      html[${ATTR_COLLAPSED}="true"] [data-side-panel-focus-scope="true"] > div[data-active-tab-id] [role="tab"],
      html[${ATTR_COLLAPSED}="true"] .agy-sheet [class*="@container/titlebar"] button,
      html[${ATTR_COLLAPSED}="true"] .agy-sheet [class*="@container/titlebar"] a,
      html[${ATTR_COLLAPSED}="true"] .agy-sheet [class*="@container/titlebar"] input,
      html[${ATTR_COLLAPSED}="true"] .agy-sheet [class*="@container/titlebar"] [role="button"] {
        -webkit-app-region: no-drag !important;
      }

      button[data-testid="${TOGGLE_TEST_ID}"] {
        -webkit-app-region: no-drag !important;
        position: relative;
      }
      `);
    }

    if (isFeatureEnabled('headerSettings')) {
      cssParts.push(`
      /* 3. Hide the bottom Settings footer bar in the left sidebar so Conversations extends to the bottom */
      [role="navigation"][aria-label="Sidebar"] {
        padding-bottom: 0 !important;
      }
      [role="navigation"][aria-label="Sidebar"] [data-testid="settings-button"],
      [role="navigation"][aria-label="Sidebar"] > div:has([data-testid="settings-button"]),
      [role="navigation"][aria-label="Sidebar"] > div.h-px:has(+ div [data-testid="settings-button"]),
      [${ATTR_SETTINGS_FOOTER}="true"] {
        display: none !important;
      }

      button[data-testid="${HEADER_SETTINGS_TEST_ID}"] {
        -webkit-app-region: no-drag !important;
        position: relative;
      }
      `);
    }

    if (isFeatureEnabled('usageLimitPill')) {
      cssParts.push(`
      [data-testid="pane-titlebar-toolbar"]:has([data-testid="header-usage-limit-pill"]) {
        opacity: 1 !important;
        pointer-events: auto !important;
      }

      button[data-testid="header-usage-limit-pill"] {
        -webkit-app-region: no-drag !important;
        position: relative;
      }

      @keyframes agy-quota-ring-spin {
        0% { transform: rotate(-90deg); }
        100% { transform: rotate(270deg); }
      }
      button[data-testid="header-usage-limit-pill"][data-refreshing="true"] svg {
        animation: agy-quota-ring-spin 0.6s linear infinite;
      }
      button[data-testid="header-usage-limit-pill"][data-refreshing="true"] {
        border-color: rgba(34, 197, 94, 0.55) !important;
      }

      /* Third-party fallback: Gemini quota is used up, so the pill shows Claude/GPT limits.
         A violet border and tag make the switch obvious at a glance. */
      button[data-testid="header-usage-limit-pill"][data-provider="third-party"] {
        border-color: rgba(167, 139, 250, 0.6) !important;
      }
      button[data-testid="header-usage-limit-pill"] .agy-usage-provider-tag {
        font-size: 10.5px;
        font-weight: 600;
        line-height: 1;
        padding: 2px 5px;
        border-radius: 4px;
        color: #a78bfa;
        background: rgba(139, 92, 246, 0.18);
        letter-spacing: 0.01em;
      }

      /* Floating Usage Limit breakdown popover */
      #agy-usage-limit-popover {
        position: fixed;
        z-index: 99998;
        -webkit-app-region: no-drag !important;
        width: 364px;
        max-width: calc(100vw - 16px);
        opacity: 0;
        pointer-events: none;
        transform: translateY(-4px);
        transition: opacity 130ms ease, transform 130ms ease;
        background-color: var(--popover, #18181b);
        color: var(--popover-foreground, #f4f4f5);
        border: 1px solid var(--border, rgba(255, 255, 255, 0.12));
        border-radius: 8px;
        padding: 8px;
        font-size: 12px;
        line-height: 16px;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.38);
        user-select: none;
      }
      #agy-usage-limit-popover[data-visible="true"] {
        opacity: 1;
        pointer-events: auto;
        transform: translateY(0);
      }
      #agy-usage-limit-popover .agy-up-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 2px 4px 6px 4px;
        border-bottom: 1px solid var(--border, rgba(255, 255, 255, 0.08));
        margin-bottom: 6px;
        -webkit-app-region: no-drag !important;
      }
      #agy-usage-limit-popover .agy-up-title {
        font-weight: 600;
        font-size: 11px;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--muted-foreground, #a1a1aa);
      }
      #agy-usage-limit-popover .agy-up-refresh {
        -webkit-app-region: no-drag !important;
        background: transparent;
        border: none;
        color: var(--muted-foreground, #a1a1aa);
        font-size: 11px;
        cursor: pointer;
        padding: 2px 6px;
        border-radius: 4px;
      }
      #agy-usage-limit-popover .agy-up-refresh:hover:not(:disabled) {
        background-color: var(--secondary, rgba(255, 255, 255, 0.08));
        color: var(--foreground, #ffffff);
      }
      #agy-usage-limit-popover .agy-up-refresh[data-refresh-state="updated"] {
        color: #22c55e;
      }
      #agy-usage-limit-popover .agy-up-refresh:disabled {
        opacity: 0.7;
        cursor: default;
      }
      #agy-usage-limit-popover .agy-up-list {
        display: flex;
        flex-direction: column;
        gap: 4px;
        max-height: 240px;
        overflow-y: auto;
      }
      #agy-usage-limit-popover .agy-up-row {
        padding: 4px 6px;
        border-radius: 6px;
        background-color: rgba(255, 255, 255, 0.02);
      }
      #agy-usage-limit-popover .agy-up-row-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      #agy-usage-limit-popover .agy-up-row-name {
        font-weight: 500;
        color: var(--foreground, #f4f4f5);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      #agy-usage-limit-popover .agy-up-row-pct {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-variant-numeric: tabular-nums;
        color: var(--foreground, #f4f4f5);
        flex-shrink: 0;
      }
      #agy-usage-limit-popover .agy-up-row-sub {
        margin-top: 2px;
        font-size: 11px;
        color: var(--muted-foreground, #a1a1aa);
      }
      #agy-usage-limit-popover .agy-up-empty {
        padding: 8px 6px;
        color: var(--muted-foreground, #a1a1aa);
        text-align: center;
      }
      #agy-usage-limit-popover .agy-up-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-top: 6px;
        padding: 6px 4px 2px 4px;
        border-top: 1px solid var(--border, rgba(255, 255, 255, 0.08));
        font-size: 11px;
        color: var(--muted-foreground, #a1a1aa);
      }
      `);
    }

    if (isFeatureEnabled('contextUsageIndicator')) {
      cssParts.push(`
      /* Hide redundant Usage section inside the Context Window popover */
      [data-testid="context-usage-panel"] + div.border-t {
        display: none !important;
      }

      @keyframes agy-compact-spin {
        0% { transform: rotate(0deg); }
        100% { transform: rotate(360deg); }
      }
      .agy-compact-spinner {
        animation: agy-compact-spin 0.75s linear infinite;
      }
      `);
    }

    if (isFeatureEnabled('sidebarNavCollapse') || isFeatureEnabled('headerSettings')) {
      cssParts.push(`
      /* Native-matched floating tooltip */
      #${TOOLTIP_ELEMENT_ID} {
        position: fixed;
        z-index: 99999;
        pointer-events: none;
        opacity: 0;
        transform: translateY(-2px);
        transition: opacity 120ms ease, transform 120ms ease;
        background-color: var(--popover, #1e1e22);
        color: var(--popover-foreground, #f4f4f5);
        border: 1px solid var(--border, rgba(255, 255, 255, 0.12));
        border-radius: 6px;
        padding: 4px 8px;
        font-size: 12px;
        line-height: 16px;
        font-family: inherit;
        white-space: nowrap;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.28);
        display: flex;
        align-items: center;
        gap: 6px;
      }
      #${TOOLTIP_ELEMENT_ID}[data-visible="true"] {
        opacity: 1;
        transform: translateY(0);
      }
      #${TOOLTIP_ELEMENT_ID} .agy-tt-kbd {
        color: var(--muted-foreground, #a1a1aa);
        font-size: 11px;
      }
      `);
    }

    if (isFeatureEnabled('onyxSidebarPolish')) {
      cssParts.push(`
      /* 5. Native-flush Onyx sidebar unread & pending-approval indicators (preserves --row-bg hover fade) */
      .agy-sidebar-row[data-selected="false"]:has([data-testid="status-unread-dot"], [data-testid="attention-dot"]) .text-secondary-foreground {
        color: var(--foreground) !important;
      }
      .agy-sidebar-row[data-selected="false"]:has([data-testid="status-unread-dot"], [data-testid="attention-dot"]) .text-secondary-foreground > span.truncate {
        font-weight: 500;
      }
      [role="navigation"][aria-label="Sidebar"] [data-testid="status-unread-dot"] > div:first-child:not(:only-child) {
        opacity: 0.16 !important;
      }
      [role="navigation"][aria-label="Sidebar"] [data-testid="status-unread-dot"] > div:last-child {
        width: 6.5px !important;
        height: 6.5px !important;
        box-shadow: 0 0 6px color-mix(in srgb, var(--primary) 45%, transparent);
      }
      .agy-sidebar-row [data-testid="attention-dot"],
      .agy-sidebar-row [data-testid="attention-dot"] > span {
        background-color: var(--warning, #e8975f) !important;
      }
      .agy-sidebar-row span:has(> [data-testid="attention-dot"]) > span:first-child {
        color: var(--warning, #e8975f) !important;
      }
      .agy-sidebar-row span:has(> [data-testid="attention-dot"]) > span:first-child .opacity-70 {
        opacity: 0.95 !important;
      }
      `);
    }

    if (isFeatureEnabled('inlineCodePills')) {
      cssParts.push(`
      /* 6. Soft borderless inline code pills (scoped strictly outside <pre> and adaptive across dark/light themes) */
      .agy-sheet :is(.prose, [class*="markdown"], [data-testid*="message"]) code:not(pre code) {
        border: none !important;
        border-radius: 5px !important;
        padding: 1.5px 6px !important;
        background-color: color-mix(in srgb, currentColor 8.5%, transparent) !important;
        font-weight: 450 !important;
      }
      `);
    }

    if (cssParts.length === 0) {
      return;
    }

    const styleEl = doc.createElement('style');
    styleEl.id = STYLE_ELEMENT_ID;
    styleEl.textContent = cssParts.join('\n');
    doc.head.appendChild(styleEl);
  }

  /**
   * Wraps a Google Material Symbols SVG path (`viewBox="0 -960 960 960"`) in Antigravity's
   * exact `qVa` + `lt` `18x18` span hierarchy with `pointer-events-none`.
   */
  function wrapNativeMaterialIcon(pathData) {
    return `<span class="pointer-events-none relative flex items-center justify-center" style="width: 18px; height: 18px;"><span class="pointer-events-none absolute inset-0 flex items-center justify-center"><svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 -960 960 960" fill="currentColor" class="pointer-events-none outline-none"><path d="${pathData}"></path></svg></span></span>`;
  }

  /**
   * Returns the inner HTML for the unified hamburger toggle button using Antigravity's native
   * `MenuIcon` (`yya` from `pAa` in `f_000004`, `viewBox="0 -960 960 960"`, `18x18`, `fill="currentColor"`).
   */
  function getToggleIconSvg() {
    const menuIconPath = 'M140-254.62v-60H820v60H140ZM140-450v-60H820v60H140Zm0-195.38v-60H820v60H140Z';
    return wrapNativeMaterialIcon(menuIconPath);
  }

  /**
   * Returns the inner HTML for the top-header Settings button using Antigravity's native
   * `SettingsIcon` (`qza` from `pAa` in `f_000004`, `viewBox="0 -960 960 960"`, `18x18`, `fill="currentColor"`).
   */
  function getSettingsIconSvg() {
    const settingsIconPath =
      'M387.69-100L372.46-221.85q-16.08-5.38-32.96-15.08t-30.19-20.77L196.46-210L104.16-370l97.61-73.77q-1.38-8.92-1.96-17.92t-0.58-17.92q0-8.54 0.58-17.35t1.96-19.27L104.16-590l92.31-159.23l112.46,47.31q14.46-11.46 30.89-20.96t32.27-15.27L387.69-860H572.31l15.23,122.23q18,6.54 32.58,15.27t29.42,20.58l114-47.31L855.84-590l-99.15,74.92q2.15,9.69 2.35,18.12T759.23-480q0,8.15-0.38,16.58t-2.77,19.27L854.46-370L762.15-210L649.54-258.08q-14.85,11.85-30.31,20.96t-31.69,14.88L572.31-100H387.69ZM440-160h78.62L533-267.15q30.62-8 55.96-22.73t48.88-37.88L737.23-286l39.38-68l-86.77-65.38q5-15.54 6.81-30.46T698.46-480q0-15.62-1.81-30.15t-6.81-29.69L777.38-606L738-674L637.46-631.62q-20.08-21.46-48.12-37.92t-56.73-23.31L520-800H440.62L427.38-693.23q-30.62,7.23-56.54,22.15t-49.46,38.46L222-674l-39.38,68L269-541.62q-5,14.23-7,29.62t-2,32.38Q260-464 262-449t6.62,29.62l-86,65.38L222-286l99-42q22.77,23.38 48.69,38.31T427-266.77L440-160Zm40.46-200q49.92,0 84.96-35.04T600.46-480t-35.04-84.96T480.46-600q-50.54,0-85.27,35.04T360.46-480t34.73,84.96T480.46-360ZM480-480Z';
    return wrapNativeMaterialIcon(settingsIconPath);
  }

  /**
   * Fallback structural tagger for:
   * 1. The 35px top menu bar wrapper
   * 2. The bottom Settings footer wrapper and divider in the sidebar
   * 3. The 3-item sidebar navigation block
   */
  function tagStructuralTargets() {
    const doc = g.document;
    if (!doc) return;

    // 1. Tag the 35px wrapper around `[data-testid="title-menu-bar"]`
    const titleMenuBar = doc.querySelector('[data-testid="title-menu-bar"]');
    if (titleMenuBar && titleMenuBar.parentElement) {
      const topWrapper = titleMenuBar.parentElement;
      if (topWrapper.getAttribute(ATTR_TOPBAR_WRAPPER) !== 'true') {
        topWrapper.setAttribute(ATTR_TOPBAR_WRAPPER, 'true');
      }
    }

    // 2. Tag the bottom Settings footer container and its preceding divider in the sidebar
    const settingsBtn = doc.querySelector('[role="navigation"][aria-label="Sidebar"] [data-testid="settings-button"]');
    if (settingsBtn && settingsBtn.parentElement) {
      const footerContainer = settingsBtn.parentElement;
      if (footerContainer.getAttribute(ATTR_SETTINGS_FOOTER) !== 'true') {
        footerContainer.setAttribute(ATTR_SETTINGS_FOOTER, 'true');
      }
      const prevDivider = footerContainer.previousElementSibling;
      if (prevDivider && prevDivider.classList.contains('h-px') && prevDivider.getAttribute(ATTR_SETTINGS_FOOTER) !== 'true') {
        prevDivider.setAttribute(ATTR_SETTINGS_FOOTER, 'true');
      }
    }

    // 3. Tag the sidebar navigation block
    const byTestId = doc.querySelector('[data-testid="sidebar-navigation-items"]');
    if (byTestId) {
      const wrapper = byTestId.parentElement;
      const targetEl = wrapper && wrapper.classList.contains('px-2') ? wrapper : byTestId;
      if (targetEl.getAttribute(ATTR_NAV_BLOCK) !== 'true') {
        targetEl.setAttribute(ATTR_NAV_BLOCK, 'true');
      }
      return;
    }

    const sidebar = doc.querySelector('[role="navigation"][aria-label="Sidebar"]');
    if (!sidebar) return;
    const newConvBtn = sidebar.querySelector('[data-testid="new-conversation-button"]');
    const autoBtn = sidebar.querySelector('[data-testid="automations-button"]');
    if (newConvBtn && autoBtn) {
      let curr = newConvBtn.parentElement;
      while (curr && curr.parentElement && curr.parentElement !== sidebar) {
        curr = curr.parentElement;
      }
      if (curr && curr !== sidebar && curr.getAttribute(ATTR_NAV_BLOCK) !== 'true') {
        curr.setAttribute(ATTR_NAV_BLOCK, 'true');
      }
    }
  }

  /**
   * Shows the native-matched tooltip anchored below the hovered header button.
   */
  function showTooltip(buttonEl, kind) {
    const doc = g.document;
    if (!doc || !doc.body || !buttonEl || !buttonEl.isConnected) return;

    let tooltip = doc.getElementById(TOOLTIP_ELEMENT_ID);
    if (!tooltip) {
      tooltip = doc.createElement('div');
      tooltip.id = TOOLTIP_ELEMENT_ID;
      tooltip.setAttribute('role', 'tooltip');
      doc.body.appendChild(tooltip);
    }

    if (kind === 'settings') {
      tooltip.innerHTML = `<span>Settings</span><span class="agy-tt-kbd">Ctrl+,</span>`;
    } else {
      const label = isCollapsed ? 'Show Menus' : 'Hide Menus';
      tooltip.innerHTML = `<span>${label}</span><span class="agy-tt-kbd">Ctrl+Alt+${SHORTCUT_KEY.toUpperCase()}</span>`;
    }

    const rect = buttonEl.getBoundingClientRect();
    if (rect.width <= 0 && rect.height <= 0) return;
    const tipWidth = tooltip.offsetWidth || 120;
    const topPx = Math.round(rect.bottom + 6);
    const maxLeft = Math.max(8, Math.round((g.innerWidth || 1280) - tipWidth - 8));
    const leftPx = Math.max(8, Math.min(maxLeft, Math.round(rect.left + rect.width / 2 - tipWidth / 2)));
    tooltip.style.top = `${topPx}px`;
    tooltip.style.left = `${leftPx}px`;
    tooltip.setAttribute('data-visible', 'true');
  }

  /**
   * Hides the floating tooltip immediately.
   */
  function hideTooltip() {
    if (tooltipTimer) {
      clearTimeout(tooltipTimer);
      tooltipTimer = null;
    }
    const tooltip = g.document?.getElementById(TOOLTIP_ELEMENT_ID);
    if (tooltip) {
      tooltip.setAttribute('data-visible', 'false');
    }
  }

  /**
   * Updates the visual icon and ARIA attributes on all mounted header buttons.
   * Skips DOM writes when the state attribute already matches, preventing any
   * `MutationObserver` feedback loop that could cancel a mouse click.
   */
  function updateHeaderButtonsUI() {
    const doc = g.document;
    if (!doc) return;

    // 1. Update unified hamburger menu toggle button(s)
    const toggleButtons = doc.querySelectorAll(`button[data-testid="${TOGGLE_TEST_ID}"]`);
    const collapsedStr = String(isCollapsed);
    const label = isCollapsed
      ? 'Show Top Bar and Sidebar Menu'
      : 'Hide Top Bar and Sidebar Menu';

    for (const btn of toggleButtons) {
      if (btn.getAttribute('data-nav-collapsed') === collapsedStr && btn.childElementCount > 0) {
        continue;
      }
      btn.setAttribute('aria-label', label);
      btn.setAttribute('aria-expanded', String(!isCollapsed));
      btn.setAttribute('data-nav-collapsed', collapsedStr);
      if (btn.childElementCount === 0) {
        btn.innerHTML = getToggleIconSvg();
      }
    }

    // 2. Ensure top-header Settings button(s) have their icon and ARIA label
    const settingsButtons = doc.querySelectorAll(`button[data-testid="${HEADER_SETTINGS_TEST_ID}"]`);
    for (const btn of settingsButtons) {
      if (btn.childElementCount > 0) {
        continue;
      }
      btn.setAttribute('aria-label', 'Settings');
      btn.innerHTML = getSettingsIconSvg();
    }
  }

  /**
   * Applies the unified collapsed state to `document.documentElement`, updates button state,
   * and optionally persists the change to storage.
   */
  function applyCollapsedState(collapsed, shouldPersist = true) {
    isCollapsed = Boolean(collapsed);
    const rootEl = g.document?.documentElement;
    if (rootEl) {
      rootEl.setAttribute(ATTR_COLLAPSED, String(isCollapsed));
    }
    updateHeaderButtonsUI();
    hideTooltip();
    if (shouldPersist) {
      persistState(isCollapsed);
    }
  }

  /**
   * Toggles both the 35px top menu bar and the 3-item sidebar navigation section together.
   */
  function toggleSidebarNav(event) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    hasUserToggled = true;
    applyCollapsedState(!isCollapsed, true);
  }

  /**
   * Opens Antigravity's Settings view by delegating to the native `[data-testid="settings-button"]`
   * (with a synthetic `Ctrl+,` fallback if the sidebar button is not currently in the DOM).
   */
  function openSettingsFromHeader(event) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    hideTooltip();
    const doc = g.document;
    if (!doc) return;

    const nativeSettingsBtn = doc.querySelector('[data-testid="settings-button"]');
    if (nativeSettingsBtn && typeof nativeSettingsBtn.click === 'function') {
      nativeSettingsBtn.click();
      return;
    }

    // Fallback: dispatch the native `Ctrl+,` settings.open shortcut
    const evt = new g.KeyboardEvent('keydown', {
      key: ',',
      code: 'Comma',
      ctrlKey: true,
      bubbles: true,
      cancelable: true
    });
    doc.dispatchEvent(evt);
  }

  /**
   * Creates a `<button>` styled identically to Antigravity's `YT` (`HeaderButtonIcon`)
   * component used for `[data-testid="sidebar-search-button"]` and `[data-testid="sidebar-toggle"]`.
   */
  function createHeaderIconButton(referenceButton, testId, onClickHandler, tooltipKind) {
    const doc = g.document;
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.setAttribute('data-testid', testId);

    const defaultClasses = [
      'agy-button',
      'agy-button-icon-lg',
      'inline-flex',
      'items-center',
      'font-medium',
      'transition-colors',
      'select-none',
      'outline-none',
      'cursor-pointer',
      'justify-center',
      'disabled:opacity-50',
      'h-7',
      'w-7',
      'shrink-0',
      'flex',
      'rounded-lg',
      'group',
      'bg-transparent',
      'text-secondary-foreground',
      'hover:text-foreground',
      'hover:bg-secondary',
      'focus-visible:text-foreground',
      'focus-visible:bg-secondary'
    ].join(' ');

    btn.className = referenceButton && referenceButton.className ? referenceButton.className : defaultClasses;
    btn.style.webkitAppRegion = 'no-drag';

    btn.addEventListener('click', onClickHandler);
    btn.addEventListener('mouseenter', () => {
      if (tooltipTimer) clearTimeout(tooltipTimer);
      tooltipTimer = setTimeout(() => showTooltip(btn, tooltipKind), 260);
    });
    btn.addEventListener('mouseleave', hideTooltip);
    btn.addEventListener('blur', hideTooltip);

    return btn;
  }

  /**
   * Mounts both `[data-testid="sidebar-nav-collapse-toggle"]` (hamburger menu) and
   * `[data-testid="header-settings-button"]` (Settings gear icon) inside the top-left
   * header button container (`div.flex.items-center.gap-1`).
   */
  function ensureButtonsInContainer(container, referenceButton) {
    let toggleBtn = container.querySelector(`button[data-testid="${TOGGLE_TEST_ID}"]`);
    if (!toggleBtn) {
      toggleBtn = createHeaderIconButton(referenceButton, TOGGLE_TEST_ID, toggleSidebarNav, 'toggle');
      container.appendChild(toggleBtn);
    }

    let settingsBtn = container.querySelector(`button[data-testid="${HEADER_SETTINGS_TEST_ID}"]`);
    if (!settingsBtn) {
      settingsBtn = createHeaderIconButton(referenceButton, HEADER_SETTINGS_TEST_ID, openSettingsFromHeader, 'settings');
      container.appendChild(settingsBtn);
    }

    // Keep the pair at the far right of the button cluster in deterministic order:
    // [Search] -> [Hamburger Menu (toggle)] -> [Settings (gear)]
    if (toggleBtn.nextElementSibling !== settingsBtn || container.lastElementChild !== settingsBtn) {
      container.appendChild(toggleBtn);
      container.appendChild(settingsBtn);
    }
  }

  /**
   * Opens the Antigravity Changelog page (`https://antigravity.google/docs/changelog`)
   * in the system browser using Antigravity's native `shell:open-external` IPC channel,
   * and closes the open `Antigravity` title-menu-bar dropdown.
   */
  function openChangelogFromMenu(event) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    if (ipcRenderer) {
      try {
        void ipcRenderer.invoke('shell:open-external', CHANGELOG_URL).catch(() => undefined);
      } catch {}
    } else if (typeof g.open === 'function') {
      try {
        g.open(CHANGELOG_URL, '_blank', 'noopener,noreferrer');
      } catch {}
    }

    // Close React's `Z4` dropdown menu, which listens for `Escape` on `document`.
    const doc = g.document;
    if (doc) {
      doc.dispatchEvent(
        new g.KeyboardEvent('keydown', {
          key: 'Escape',
          code: 'Escape',
          bubbles: true,
          cancelable: true
        })
      );
    }
  }

  /**
   * Injects a flush `Changelog` menu option directly below `Version X.Y.Z` inside the
   * `Antigravity` dropdown, and enhances the `View` dropdown with a flush `Reload` (`Ctrl+R`)
   * item plus shortcut labels (`Ctrl++`, `Ctrl+-`, `Ctrl+0`) on `Zoom In`, `Zoom Out`, and `Reset Zoom`.
   */
  function injectChangelogMenuItem() {
    const doc = g.document;
    if (!doc) return;

    const menuBar = doc.querySelector('[data-testid="title-menu-bar"]');
    if (!menuBar) return;

    const options = menuBar.querySelectorAll('button[data-testid="title-menu-bar-option"]');
    for (const optBtn of options) {
      const text = optBtn.textContent ? optBtn.textContent.trim() : '';

      // 1. Antigravity menu -> inject Changelog below Version X.Y.Z
      if (isFeatureEnabled('changelogMenuItem') && text.startsWith('Version ')) {
        const versionRow = optBtn.parentElement;
        const dropdownMenu = versionRow ? versionRow.parentElement : null;
        if (versionRow && dropdownMenu && !dropdownMenu.querySelector(`button[${ATTR_CHANGELOG_OPTION}="true"]`)) {
          const siblingInteractiveBtn = Array.from(
            dropdownMenu.querySelectorAll('button[data-testid="title-menu-bar-option"]')
          ).find((b) => b !== optBtn && !b.className.includes('pointer-events-none'));

          const optionClasses = siblingInteractiveBtn
            ? siblingInteractiveBtn.className
            : 'w-full px-3 py-1.5 text-left text-sm transition-colors flex justify-between items-center duration-100 select-none outline-none cursor-default hover:bg-secondary';

          const rowDiv = doc.createElement('div');
          const changelogBtn = doc.createElement('button');
          changelogBtn.type = 'button';
          changelogBtn.setAttribute('data-testid', 'title-menu-bar-option');
          changelogBtn.setAttribute(ATTR_CHANGELOG_OPTION, 'true');
          changelogBtn.className = optionClasses;
          changelogBtn.innerHTML = '<span>Changelog</span>';
          changelogBtn.addEventListener('click', openChangelogFromMenu);

          rowDiv.appendChild(changelogBtn);
          versionRow.after(rowDiv);
        }
      }

      // 2. View menu -> add Reload (Ctrl+R) and shortcut hints (Ctrl++, Ctrl+-, Ctrl+0)
      if (isFeatureEnabled('viewMenuEnhancements') && text === 'Zoom In') {
        const zoomInRow = optBtn.parentElement;
        const viewDropdown = zoomInRow ? zoomInRow.parentElement : null;
        if (zoomInRow && viewDropdown && !viewDropdown.getAttribute('data-agy-view-enhanced')) {
          viewDropdown.setAttribute('data-agy-view-enhanced', 'true');

          const viewBtns = viewDropdown.querySelectorAll('button[data-testid="title-menu-bar-option"]');
          for (const vBtn of viewBtns) {
            const vLabel = vBtn.textContent ? vBtn.textContent.trim() : '';
            const shortcutMap = {
              'Zoom In': 'Ctrl++',
              'Zoom Out': 'Ctrl+-',
              'Reset Zoom': 'Ctrl+0'
            };
            if (shortcutMap[vLabel] && !vBtn.querySelector('.agy-menu-kbd')) {
              const kbdSpan = doc.createElement('span');
              kbdSpan.className = 'agy-menu-kbd ml-4 text-xs text-muted-foreground font-sans';
              kbdSpan.textContent = shortcutMap[vLabel];
              vBtn.appendChild(kbdSpan);
            }
          }

          const reloadRow = doc.createElement('div');
          const reloadBtn = doc.createElement('button');
          reloadBtn.type = 'button';
          reloadBtn.setAttribute('data-testid', 'title-menu-bar-option');
          reloadBtn.setAttribute('data-agy-reload-option', 'true');
          reloadBtn.className = optBtn.className;
          reloadBtn.innerHTML =
            '<span>Reload</span><span class="agy-menu-kbd ml-4 text-xs text-muted-foreground font-sans">Ctrl+R</span>';
          reloadBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            triggerReloadWindow(false);
          });
          reloadRow.appendChild(reloadBtn);
          viewDropdown.insertBefore(reloadRow, zoomInRow);
        }
      }
    }
  }

  /**
   * Mounts the unified hamburger toggle button and the Settings gear button right next to
   * `[data-testid="sidebar-search-button"]`.
   */
  function mountHeaderButtons() {
    const doc = g.document;
    if (!doc || !doc.body) return;

    ensureStylesInjected();
    ensureMainWorldBridgeInjected();

    if (isFeatureEnabled('sidebarNavCollapse') || isFeatureEnabled('headerSettings')) {
      tagStructuralTargets();
    }
    if (isFeatureEnabled('changelogMenuItem') || isFeatureEnabled('viewMenuEnhancements')) {
      injectChangelogMenuItem();
    }

    if (!isFeatureEnabled('sidebarNavCollapse') && !isFeatureEnabled('headerSettings')) {
      return;
    }

    // Remove any legacy button if present.
    for (const legacyBtn of doc.querySelectorAll(`button[data-testid="${LEGACY_TOPBAR_TEST_ID}"]`)) {
      legacyBtn.remove();
    }

    if (doc.documentElement.getAttribute(ATTR_COLLAPSED) !== String(isCollapsed)) {
      doc.documentElement.setAttribute(ATTR_COLLAPSED, String(isCollapsed));
    }

    const searchButtons = doc.querySelectorAll('button[data-testid="sidebar-search-button"]');
    if (searchButtons.length > 0) {
      const validContainers = new Set();
      for (const searchBtn of searchButtons) {
        const container = searchBtn.parentElement;
        if (!container) continue;
        validContainers.add(container);
        ensureButtonsInContainer(container, searchBtn);
      }
      for (const testId of [TOGGLE_TEST_ID, HEADER_SETTINGS_TEST_ID]) {
        for (const btn of doc.querySelectorAll(`button[data-testid="${testId}"]`)) {
          if (!btn.parentElement || !validContainers.has(btn.parentElement)) {
            btn.remove();
          }
        }
      }
      updateHeaderButtonsUI();
      return;
    }

    const sidebarToggleBtn = doc.querySelector('button[data-testid="sidebar-toggle"]');
    if (sidebarToggleBtn && sidebarToggleBtn.parentElement) {
      ensureButtonsInContainer(sidebarToggleBtn.parentElement, sidebarToggleBtn);
      updateHeaderButtonsUI();
    }
  }

  /**
   * Adjusts or resets the window zoom level by `delta` (`+0.5`, `-0.5`, or `null` for reset to `0`),
   * applying the change both via `webFrame.setZoomLevel` (so `BaseWindow` + `WebContentsView` `hubWcv`
   * updates immediately) and via Antigravity's main-process `window:zoom-*` / `storage:update-items`
   * IPC channels so the zoom level persists across restarts.
   */
  function applyZoomChange(delta) {
    let nextLevel = 0;
    if (delta === null) {
      nextLevel = 0;
    } else if (webFrame && typeof webFrame.getZoomLevel === 'function') {
      try {
        nextLevel = Math.max(-5, Math.min(5, Math.round((webFrame.getZoomLevel() + delta) * 100) / 100));
      } catch {
        nextLevel = delta;
      }
    }

    if (webFrame && typeof webFrame.setZoomLevel === 'function') {
      try {
        webFrame.setZoomLevel(nextLevel);
      } catch {}
    }

    if (ipcRenderer) {
      try {
        void ipcRenderer.invoke('storage:update-items', { zoomLevel: String(nextLevel) }).catch(() => undefined);
      } catch {}
    }
  }

  function triggerZoomIn() {
    applyZoomChange(0.5);
  }

  function triggerZoomOut() {
    applyZoomChange(-0.5);
  }

  function triggerResetZoom() {
    applyZoomChange(null);
  }

  /**
   * Reloads the Antigravity window (`Ctrl+R`, `Ctrl+Shift+R`, `F5`, or `View -> Reload`).
   */
  function triggerReloadWindow(ignoreCache) {
    if (ipcRenderer) {
      try {
        void ipcRenderer
          .invoke('agy-sidebar-toggle:reload-window', { ignoreCache: Boolean(ignoreCache) })
          .catch(() => {
            try {
              g.location.reload();
            } catch {}
          });
        return;
      } catch {}
    }
    try {
      g.location.reload();
    } catch {}
  }

  /**
   * Registers:
   * 1. `Ctrl+Alt+M` (`Cmd+Option+M` on macOS) to toggle both the top menu bar and the 3-item sidebar menu.
   * 2. `Ctrl++` / `Ctrl+=` / `Ctrl+NumpadAdd` to Zoom In (`+0.5`).
   * 3. `Ctrl+-` / `Ctrl+_` / `Ctrl+NumpadSubtract` to Zoom Out (`-0.5`).
   * 4. `Ctrl+0` / `Ctrl+Numpad0` to Reset Zoom (`0`).
   * 5. `Ctrl+R` / `Ctrl+Shift+R` / `F5` to Reload the window.
   * 6. Capture-phase click listeners for `View -> Zoom In`, `View -> Zoom Out`, and `View -> Reset Zoom`.
   */
  function registerKeyboardShortcut() {
    g.addEventListener(
      'keydown',
      (e) => {
        const activeEl = g.document && g.document.activeElement;
        const inXterm = Boolean(
          activeEl &&
            typeof activeEl.closest === 'function' &&
            activeEl.closest('.xterm, .xterm-helper-textarea')
        );

        if (isFeatureEnabled('zoomAndReloadShortcuts') && e.key === 'F5' && !e.ctrlKey && !e.metaKey && !e.altKey) {
          if (!inXterm || e.shiftKey) {
            e.preventDefault();
            e.stopPropagation();
            triggerReloadWindow(e.shiftKey);
            return;
          }
          return;
        }

        const isCmdOrCtrl = e.ctrlKey || e.metaKey;
        if (!isCmdOrCtrl) return;

        // Ctrl+Alt+M: toggle top bar and sidebar navigation items
        if (
          isFeatureEnabled('sidebarNavCollapse') &&
          e.altKey &&
          !e.shiftKey &&
          e.key &&
          e.key.toLowerCase() === SHORTCUT_KEY
        ) {
          e.preventDefault();
          e.stopPropagation();
          toggleSidebarNav();
          return;
        }

        if (e.altKey || !isFeatureEnabled('zoomAndReloadShortcuts')) return;

        // Ctrl+R / Ctrl+Shift+R: reload window (unless typing inside an active xterm terminal)
        if (e.key && e.key.toLowerCase() === 'r') {
          if (!inXterm || e.shiftKey) {
            e.preventDefault();
            e.stopPropagation();
            triggerReloadWindow(e.shiftKey);
            return;
          }
        }

        // Ctrl++ / Ctrl+= / Ctrl+NumpadAdd: Zoom In
        if (
          e.key === '+' ||
          e.key === '=' ||
          e.code === 'Equal' ||
          e.code === 'NumpadAdd'
        ) {
          e.preventDefault();
          e.stopPropagation();
          triggerZoomIn();
          return;
        }

        // Ctrl+- / Ctrl+_ / Ctrl+NumpadSubtract: Zoom Out
        if (
          e.key === '-' ||
          e.key === '_' ||
          e.code === 'Minus' ||
          e.code === 'NumpadSubtract'
        ) {
          e.preventDefault();
          e.stopPropagation();
          triggerZoomOut();
          return;
        }

        // Ctrl+0 / Ctrl+Numpad0: Reset Zoom
        if (!e.shiftKey && (e.key === '0' || e.code === 'Digit0' || e.code === 'Numpad0')) {
          e.preventDefault();
          e.stopPropagation();
          triggerResetZoom();
        }
      },
      true
    );

    if (isFeatureEnabled('zoomAndReloadShortcuts')) {
      g.addEventListener(
        'click',
        (e) => {
          const target = e.target && typeof e.target.closest === 'function'
            ? e.target.closest('button[data-testid="title-menu-bar-option"]')
            : null;
          if (!target || !target.textContent) return;
          const txt = target.textContent.trim();
          if (txt.startsWith('Reset Zoom')) {
            e.preventDefault();
            e.stopPropagation();
            triggerResetZoom();
          } else if (txt.startsWith('Zoom In')) {
            e.preventDefault();
            e.stopPropagation();
            triggerZoomIn();
          } else if (txt.startsWith('Zoom Out')) {
            e.preventDefault();
            e.stopPropagation();
            triggerZoomOut();
          }
        },
        true
      );
    }
  }

  /**
   * Sets up the DOM observer and initial state synchronization.
   */
  function initSidebarToggleMod() {
    if (g.document?.documentElement && typeof g.document.documentElement.setAttribute === 'function') {
      if (isFeatureEnabled('sidebarNavCollapse')) {
        g.document.documentElement.setAttribute(ATTR_COLLAPSED, String(isCollapsed));
      } else {
        g.document.documentElement.removeAttribute(ATTR_COLLAPSED);
      }
    }

    try {
      const ls = g.localStorage || (g.window && g.window.localStorage);
      if (ls) {
        const storageKey = 'jetski.developer.customFlagOverrides';
        const migrationKey = 'agy.contextIndicatorDisabled.v1';
        const minimalCleanupKey = 'agy.minimalFlagsCleaned.v2';
        const CURATED_MOD_FLAGS = [
          ['enable-developer-mode', true],
          ['enable-context-usage-indicator', false],
          ['enable-compact-slash-command', true],
          ['enable-resource-manager', true],
          ['enable-conversation-navigator', true],
          ['enable-conversation-navigator-chapter-titles', true],
          ['enable-input-autocomplete', true],
          ['markdown-table-v2', true],
          ['enable-aux-pane-redesign', true],
          ['enable-jetbox-terminal-v2', true],
          ['enable-bottom-terminal-panel', true],
          ['enable-conversation-forking', true],
          ['enable-fork-at-historical-step', true],
          ['enable-fork-in-new-worktree', true],
          ['enable-side-question-rework', true]
        ];
        ls.removeItem('agy.contextWindowLimit.v1');
        ls.removeItem('agy.contextWindowLimitByConvo.v1');

        let diskItems = null;
        if (ipcRenderer && typeof ipcRenderer.sendSync === 'function') {
          try {
            const synced = ipcRenderer.sendSync('storage:get-items-sync');
            if (synced && typeof synced === 'object') {
              diskItems = synced;
            }
          } catch {}
        }

        const raw = ls.getItem(storageKey) || (diskItems && diskItems[storageKey]) || '';
        let current = {};
        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              current = parsed;
            }
          } catch {}
        }

        let changed = false;
        const diskUpdates = {};
        let hasDiskUpdates = false;

        if (isFeatureEnabled('voiceLiveButton')) {
          if (current['enable-voice-remote'] !== false) {
            current['enable-voice-remote'] = false;
            changed = true;
          }
          if (current['enable-voice-remote-control'] !== false) {
            current['enable-voice-remote-control'] = false;
            changed = true;
          }
        }

        if (isFeatureEnabled('curatedFeatureFlags')) {
          const alreadyMigrated =
            (diskItems && diskItems[migrationKey] === 'true') ||
            ls.getItem(migrationKey) === 'true';
          if (alreadyMigrated) {
            ls.setItem(migrationKey, 'true');
          } else {
            ls.setItem(migrationKey, 'true');
            if (current['enable-context-usage-indicator'] !== false) {
              current['enable-context-usage-indicator'] = false;
              changed = true;
            }
          }
          for (const [k, v] of CURATED_MOD_FLAGS) {
            if (typeof current[k] !== 'boolean') {
              current[k] = v;
              changed = true;
            }
          }
          if (!diskItems || diskItems[migrationKey] !== 'true') {
            diskUpdates[migrationKey] = 'true';
            diskUpdates.contextUsageIndicatorEnabled = 'false';
            hasDiskUpdates = true;
          }
        } else {
          // Minimal mode: strip previously injected curated flags once so Antigravity uses its native defaults.
          const alreadyCleaned =
            (diskItems && diskItems[minimalCleanupKey] === 'true') ||
            ls.getItem(minimalCleanupKey) === 'true';
          if (!alreadyCleaned) {
            ls.setItem(minimalCleanupKey, 'true');
            for (const [k] of CURATED_MOD_FLAGS) {
              if (k in current) {
                delete current[k];
                changed = true;
              }
            }
            if (!isFeatureEnabled('voiceLiveButton')) {
              if ('enable-voice-remote' in current) {
                delete current['enable-voice-remote'];
                changed = true;
              }
              if ('enable-voice-remote-control' in current) {
                delete current['enable-voice-remote-control'];
                changed = true;
              }
            }
            if (!diskItems || diskItems[minimalCleanupKey] !== 'true') {
              diskUpdates[minimalCleanupKey] = 'true';
              hasDiskUpdates = true;
            }
          }
        }

        const serializedFlags = JSON.stringify(current);
        if (changed) {
          ls.setItem(storageKey, serializedFlags);
          try {
            const targetEvtHost =
              (g.window && typeof g.window.dispatchEvent === 'function' && g.window) ||
              (typeof g.dispatchEvent === 'function' && g);
            if (targetEvtHost && typeof g.Event === 'function') {
              targetEvtHost.dispatchEvent(new g.Event('agy-flag-overrides-write'));
            }
          } catch {}
        }
        if (ipcRenderer && typeof ipcRenderer.invoke === 'function') {
          if (changed) {
            diskUpdates[storageKey] = serializedFlags;
            diskUpdates['jetski.developer.customFlagOverrides.migrated'] = 'true';
            hasDiskUpdates = true;
          }
          if (!diskItems || 'agy.contextWindowLimit.v1' in diskItems) {
            diskUpdates['agy.contextWindowLimit.v1'] = null;
            hasDiskUpdates = true;
          }
          if (!diskItems || 'agy.contextWindowLimitByConvo.v1' in diskItems) {
            diskUpdates['agy.contextWindowLimitByConvo.v1'] = null;
            hasDiskUpdates = true;
          }
          if (hasDiskUpdates) {
            void Promise.resolve(ipcRenderer.invoke('storage:update-items', diskUpdates)).catch(() => undefined);
          }
        }
      }
    } catch {}

    if (isFeatureEnabled('viewInFileExplorer')) {
      registerOpenFolderBridgeListener();
    }
    if (isFeatureEnabled('sidebarNavCollapse') || isFeatureEnabled('zoomAndReloadShortcuts')) {
      registerKeyboardShortcut();
    }
    if (isFeatureEnabled('sidebarNavCollapse')) {
      syncWithMainProcessStorage();
    }

    let rafPending = false;
    const scheduleMount = () => {
      if (rafPending) return;
      rafPending = true;
      g.requestAnimationFrame(() => {
        rafPending = false;
        mountHeaderButtons();
      });
    };

    const startObserving = () => {
      ensureStylesInjected();
      mountHeaderButtons();

      const targetRoot = g.document.getElementById('root') || g.document.body || g.document.documentElement;
      if (!targetRoot) return;

      const observer = new g.MutationObserver(scheduleMount);
      observer.observe(targetRoot, {
        childList: true,
        subtree: true
      });
    };

    if (g.document.readyState === 'loading') {
      g.document.addEventListener('DOMContentLoaded', startObserving, { once: true });
    } else {
      startObserving();
    }
  }

  try {
    initSidebarToggleMod();
  } catch (err) {
    console.error('[agy-sidebar-toggle] Preload initialization error:', err);
  }
})();
