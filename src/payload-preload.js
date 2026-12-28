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
 *    instant middle-click / `Alt+Click` force-refresh with a ring spin indicator, plus an adjacent
 *    `Active Threads` indicator (`[data-testid="header-active-threads-pill"]`) showing live running
 *    and needs-input conversation count with a clickable thread switcher popover (and an optional,
 *    independently revertible `Recent & Unread` section + `Alt+Q` jump under `recentThreadsInPopover`),
 *    and a conditional `Mic Live` guard pill (`[data-testid="header-mic-live-pill"]`) visible only
 *    while Voice Mode is active with 1-click mute/stop and `Alt+M`.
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
    activeThreadsIndicator: true,
    micLiveGuard: true,
    recentThreadsInPopover: true,
    accurateThreadModelSync: true,
    voiceLiveButton: true,
    changelogMenuItem: true,
    swapSearchAndNewConversation: false,
    sidebarRowNewConversation: false,
    headerNewConversation: true,
    logoMenuNewConversation: false,
    sidebarNavCollapse: true,
    logoMenuDirectNav: true,
    sidebarToggleInLogoMenu: false,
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
    sidebarInboxMode: false,
    imageGenDelight: true,
    enhancedFileViewer: true,
    dictationRework: true,
    browserChromeCookieImport: true,
    moveConversationToProject: true,
    removeInsetShellBorder: true,
    onyxSidebarPolish: true,
    inlineCodePills: true,
    runningEmptyIcon: true,
    dayOneUpdaterCohort: true,
    automationsLayoutFix: false,
    exactScheduleRunNow: true,
    performanceMode: false
  };
  const FEATURES = Object.assign(
    {},
    DEFAULT_FEATURES,
    runtimeCfg.features && typeof runtimeCfg.features === 'object' ? runtimeCfg.features : {}
  );
  const isFeatureEnabled = (name) => Boolean(FEATURES[name]);
  const hasSidebarRowNewConvo = () =>
    isFeatureEnabled('sidebarRowNewConversation') || isFeatureEnabled('swapSearchAndNewConversation');
  const hasHeaderNewConvo = () =>
    isFeatureEnabled('headerNewConversation') || hasSidebarRowNewConvo();

  const STORAGE_KEY = runtimeCfg.storageKey || 'agy.sidebarNavCollapsed.v1';
  const SHORTCUT_KEY = String(runtimeCfg.shortcutKey || 'm').toLowerCase();
  const CHANGELOG_URL = runtimeCfg.changelogUrl || 'https://antigravity.google/docs/changelog';
  const DEFAULT_COLLAPSED = typeof runtimeCfg.collapsedByDefault === 'boolean' ? runtimeCfg.collapsedByDefault : true;

  const NATIVE_STORAGE_KEY = 'sidebarNavCollapsed';
  const ATTR_COLLAPSED = 'data-agy-nav-collapsed';
  // Tagged on `<html>` when Antigravity's `windows-titlebar-redesign` (`app-logo-menu-trigger`)
  // is active so legacy 30px/35px top-bar hiding and manual 138px right-padding overrides stay out of the way.
  const ATTR_LOGO_MENU = 'data-agy-logo-menu';
  const ATTR_NAV_BLOCK = 'data-agy-sidebar-nav-block';
  const ATTR_TOPBAR_WRAPPER = 'data-agy-topbar-wrapper';
  const ATTR_SETTINGS_FOOTER = 'data-agy-settings-footer';
  const ATTR_CHANGELOG_OPTION = 'data-agy-changelog-option';
  const ATTR_NEW_CONVO_OPTION = 'data-agy-new-convo-option';
  const ATTR_SEARCH_OPTION = 'data-agy-search-option';
  const ATTR_AUTOMATIONS_OPTION = 'data-agy-automations-option';
  const ATTR_PLUGINS_OPTION = 'data-agy-plugins-option';
  const ATTR_PLUGIN_NAV_OPTION = 'data-agy-plugin-nav-option';
  const ATTR_SIDEBAR_TOGGLE_OPTION = 'data-agy-sidebar-toggle-option';

  const TOGGLE_TEST_ID = 'sidebar-nav-collapse-toggle';
  const HEADER_NEW_CONVO_TEST_ID = 'header-new-conversation-button';
  const SIDEBAR_ROW_NEW_CONVO_TEST_ID = 'sidebar-row-new-conversation-button';
  const HEADER_SETTINGS_TEST_ID = 'header-settings-button';
  const LOGO_MENU_NEW_CONVO_TEST_ID = 'app-logo-menu-new-conversation';
  const LOGO_MENU_SEARCH_TEST_ID = 'app-logo-menu-search';
  const LOGO_MENU_AUTOMATIONS_TEST_ID = 'app-logo-menu-automations';
  const LOGO_MENU_PLUGINS_TEST_ID = 'app-logo-menu-plugins';
  const LOGO_MENU_SIDEBAR_TOGGLE_TEST_ID = 'app-logo-menu-toggle-sidebar-nav';
  const LEGACY_TOPBAR_TEST_ID = 'title-menubar-collapse-toggle';
  const EXACT_RUN_NOW_DETAIL_TEST_ID = 'agy-sidecar-detail-run-now';
  const EXACT_RUN_NOW_ROW_TEST_ID = 'agy-automation-run-now';
  const EXACT_RUN_NOW_MENU_TEST_ID = 'agy-sidecar-action-run-now';
  const CHECK_EXACT_SCHEDULE_CHANNEL = 'agy-sidebar-toggle:check-exact-schedule-sidecar';
  const RUN_EXACT_SCHEDULE_NOW_CHANNEL = 'agy-sidebar-toggle:run-exact-schedule-now';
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
    const ACTIVE_THREADS_PILL_TEST_ID = 'header-active-threads-pill';
    const ACTIVE_THREADS_POPOVER_ID = 'agy-active-threads-popover';
    const MIC_LIVE_PILL_TEST_ID = 'header-mic-live-pill';
    const MIC_LIVE_POPOVER_ID = 'agy-mic-live-popover';
    const VOICE_SWITCH_BTN_TEST_ID = 'agy-voice-switch-here-button';
    const VOICE_DOCK_SWITCH_TEST_ID = 'agy-voice-dock-switch-here';
    const ACTUAL_MODEL_BADGE_TEST_ID = 'agy-actual-model-badge';
    const HIDDEN_SEND_ATTR = 'data-agy-hidden-for-voice-switch';
    const FOLDER_OPEN_ICON_PATH =
      'M170-180q-29.15,0-49.58-20.42T100-250V-707.69q0-29.15 21.58-50.73T172.31-780H391.92l80,80H787.69q26.85,0 46.31,17.35T856.54-640H447.38l-80-80H172.31q-5.39,0-8.85,3.46T160-707.69v455.38q0,4.23 2.12,6.92t5.58,4.62L261-552.31H927.31L830.46-229.69q-6.85,22.54-25.65,36.11T763.08-180H170Zm60.54-60H770.77l75.46-252.31H306L230.54-240Zm0,0L306-492.31L230.54-240ZM160-640v-67.69q0-5.39 0-8.85t0-3.46v80Z';
    const GITHUB_ICON_PATH =
      'M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z';

    const threadBrainFolderCache = new Map();
    const observedThreadModelByConvo = new Map();
    const lastSyncedModelTurnByConvo = new Map();

    let cachedReduxStore = null;
    let cachedServices = null;
    let cachedSettingsProvider = null;
    let cachedTrajectoriesContext = null;
    let cachedAgentService = null;
    let cachedOptimisticTrajectory = null;
    let cachedFeatureManager = null;
    let cachedFeatureProviderFiber = null;
    let cachedRouter = null;
    const patchedFeatureManagers = new WeakSet();
    const bumpedFeatureProviderFibers = new WeakSet();
    let reduxStoreSubscribed = false;
    let pendingReduxSyncScheduled = false;
    let subscribedLocationsProvider = null;
    let pendingLocationsSyncScheduled = false;
    let isSyncingConversationOrder = false;
    let lastProcessedSummariesRef = null;
    const activeConversationIds = new Set();
    let lastClickedKebabCascadeId = null;
    let quotaGroupsCache = null;
    let quotaFetchInFlight = null;
    let quotaFetchInFlightIsForced = false;
    let quotaFetchSeq = 0;
    let quotaAppliedSeq = 0;
    let lastQuotaFetchTs = 0;
    let lastEmptyQuotaFetchTs = 0;
    let lastExpiredQuotaRefreshTs = 0;
    let lastHoverRefreshTs = 0;
    let lastUsageUiSyncTs = 0;
    let lastObservedModelTriggerText = '';
    let popoverPinnedOpen = false;
    let popoverHoverTimer = null;
    let popoverRefreshStatusTimer = null;
    let activeThreadsPopoverPinnedOpen = false;
    let activeThreadsPopoverHoverTimer = null;
    let lastActiveThreadsSignature = '';
    let lastActiveThreadsPopoverSignature = '';
    let micLivePopoverPinnedOpen = false;
    let micLivePopoverHoverTimer = null;
    let lastMicLiveSignature = '';
    let lastVisitedCascadeId = null;
    let previousCascadeId = null;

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
      // Track the outermost (root) `Md.Provider` services object instead of mutating
      // `cachedServices` at each nested provider. Antigravity 2.43.1 mounts a scoped
      // `Md.Provider` inside remote conversation panes, so mutating mid-walk bounced
      // `cachedServices` and cleared `quotaGroupsCache` on every render.
      let outermostServices = null;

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
          if (candidateServices) {
            outermostServices = candidateServices;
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
          // Capture TanStack Router instance so the Active Threads popover can navigate natively
          // to `/c/$cascadeId` even when the left sidebar is collapsed or scrolled.
          const candidateRouter =
            props.value &&
            typeof props.value === 'object' &&
            typeof props.value.navigate === 'function' &&
            typeof props.value.buildLocation === 'function' &&
            props.value.history
              ? props.value
              : props.router &&
                  typeof props.router === 'object' &&
                  typeof props.router.navigate === 'function' &&
                  typeof props.router.buildLocation === 'function' &&
                  props.router.history
                ? props.router
                : null;
          if (candidateRouter && candidateRouter !== cachedRouter) {
            cachedRouter = candidateRouter;
          }
          if (!modelContext && props.value && typeof props.value === 'object' && ('selectedModel' in props.value || 'modelOptions' in props.value)) {
            modelContext = props.value;
          }
          if (!menuContext && props.value && typeof props.value === 'object' && typeof props.value.setIsOpen === 'function') {
            menuContext = props.value;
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
            props.value &&
            typeof props.value === 'object' &&
            typeof props.value.appendOptimisticUserMessage === 'function'
          ) {
            cachedOptimisticTrajectory = props.value;
          }
          if (
            props.value &&
            typeof props.value === 'object' &&
            typeof props.value.sendUserCascadeMessage === 'function'
          ) {
            ensureAgentServiceCompactWrapped(props.value);
          }
          inspectFeatureProviderFiber(fiber);
          if (
            hasFeature('contextUsageIndicator') &&
            props.value &&
            typeof props.value === 'object' &&
            typeof props.value.getAppVariant === 'function' &&
            'contextUsageIndicator' in props.value &&
            !props.value.contextUsageIndicator
          ) {
            const storageSvc = cachedServices && cachedServices.core && cachedServices.core.storageService;
            const storedVal =
              storageSvc && typeof storageSvc.get === 'function'
                ? storageSvc.get('contextUsageIndicatorEnabled')
                : undefined;
            if (storedVal !== 'false' && storedVal !== false) {
              props.value.contextUsageIndicator = { enabled: true };
            }
          }
        }
        fiber = fiber.return;
      }

      if (outermostServices && outermostServices !== cachedServices) {
        const prevCcs = cachedServices && cachedServices.core && cachedServices.core.cloudCodeService;
        const nextCcs = outermostServices.core && outermostServices.core.cloudCodeService;
        if (prevCcs && nextCcs && prevCcs !== nextCcs) {
          quotaGroupsCache = null;
        }
        cachedServices = outermostServices;
      }

      try {
        const storageSvc = cachedServices && cachedServices.core && cachedServices.core.storageService;
        if (
          storageSvc &&
          window.localStorage &&
          window.localStorage.getItem('agy.contextIndicatorEnabled.pendingMainSync.v1') === 'true'
        ) {
          window.localStorage.removeItem('agy.contextIndicatorEnabled.pendingMainSync.v1');
          if (typeof storageSvc.store === 'function') {
            storageSvc.store('contextUsageIndicatorEnabled', 'true');
            const rawFlags = window.localStorage.getItem('jetski.developer.customFlagOverrides');
            if (rawFlags) {
              storageSvc.store('jetski.developer.customFlagOverrides', rawFlags);
            }
          }
        }
        if (
          storageSvc &&
          window.localStorage &&
          window.localStorage.getItem('agy.sidebarInboxMode.pendingMainSync.v1') === 'true'
        ) {
          window.localStorage.removeItem('agy.sidebarInboxMode.pendingMainSync.v1');
          if (typeof storageSvc.store === 'function') {
            const curInboxVal =
              typeof storageSvc.get === 'function' ? storageSvc.get('sidebar_inbox_mode') : undefined;
            if (curInboxVal !== 'false' && curInboxVal !== false) {
              storageSvc.store('sidebar_inbox_mode', 'true');
            }
          }
        }
      } catch {}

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
      const needsTraj = hasFeature('contextUsageIndicator') || hasFeature('accurateThreadModelSync');
      if (
        cachedReduxStore &&
        cachedServices &&
        cachedSettingsProvider &&
        (!needsTraj || cachedTrajectoriesContext) &&
        (!hasFeature('activeThreadsIndicator') || cachedRouter)
      ) {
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
          if (
            cachedReduxStore &&
            cachedServices &&
            cachedSettingsProvider &&
            (!needsTraj || cachedTrajectoriesContext) &&
            (!hasFeature('activeThreadsIndicator') || cachedRouter)
          ) {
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
            // Trigger menu injection promptly after pointerdown rather than waiting for the throttled observer.
            setTimeout(() => {
              try {
                injectOpenInExplorerMenuItem();
              } catch {}
            }, 30);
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
      const forced = Boolean(forceRefresh);
      const now = Date.now();
      if (!forced && quotaGroupsCache && now - lastQuotaFetchTs < 45000) {
        return Promise.resolve(quotaGroupsCache);
      }
      if (quotaFetchInFlight && (!forced || quotaFetchInFlightIsForced)) {
        return quotaFetchInFlight;
      }

      const ccs = cachedServices && cachedServices.core && cachedServices.core.cloudCodeService;
      if (!ccs || typeof ccs.retrieveUserQuotaSummary !== 'function') {
        return Promise.resolve(quotaGroupsCache || []);
      }

      const seq = ++quotaFetchSeq;
      lastQuotaFetchTs = now;
      quotaFetchInFlightIsForced = forced;
      // Antigravity 2.33.0+ through 2.42.0 always takes `forceRefresh` as argument 0, including
      // 2.42.0's 2-parameter `(forceRefresh, scope)` wrapper `rAa`. Passing `(undefined, forced)`
      // whenever `.length >= 2` would drop `forceRefresh` to `false` and pass `true` as `scope`.
      const invokeQuota = () => ccs.retrieveUserQuotaSummary(forced);
      const requestPromise = Promise.resolve()
        .then(invokeQuota)
        .then((res) => {
          const groups = (res && res.response && Array.isArray(res.response.groups) ? res.response.groups : []).filter(
            (gItem) => gItem && Array.isArray(gItem.buckets) && gItem.buckets.length > 0
          );
          if (seq >= quotaAppliedSeq) {
            quotaAppliedSeq = seq;
            if (groups.length > 0) {
              quotaGroupsCache = groups;
              lastQuotaFetchTs = Date.now();
              lastEmptyQuotaFetchTs = 0;
            } else {
              // Avoid caching a transient empty `[]` array over valid quota data (or locking out
              // retries while cold-booting). `lastEmptyQuotaFetchTs` throttles retries to 15s.
              lastEmptyQuotaFetchTs = Date.now();
            }
          }
          if (quotaFetchInFlight === requestPromise) {
            quotaFetchInFlight = null;
            quotaFetchInFlightIsForced = false;
          }
          updateUsageLimitPillUI();
          return quotaGroupsCache || groups;
        })
        .catch(() => {
          lastEmptyQuotaFetchTs = Date.now();
          if (quotaFetchInFlight === requestPromise) {
            quotaFetchInFlight = null;
            quotaFetchInFlightIsForced = false;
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
     * Checks whether a group/bucket/model name belongs to Gemini (including Carbon / Argon / Hydrogen /
     * Neon / Orchestrator codenames) vs Claude/other models.
     */
    function isGeminiText(str) {
      if (!str) return false;
      const s = String(str).toLowerCase();
      return (
        s.indexOf('gemini') !== -1 ||
        /\b(carbon|argon|hydrogen|neon|helium|lithium|orchestrator|m417|m418|m419|m427|m437|m438|m670)\b/.test(s)
      );
    }

    function detectGeminiSubTier(str) {
      if (!str) return null;
      const s = String(str).toLowerCase();
      if (/\b(carbon|m427|m437|m438|m670)\b/.test(s)) return 'carbon';
      if (/\b(hydrogen)\b/.test(s)) return 'hydrogen';
      if (/\b(neon)\b/.test(s)) return 'neon';
      if (/\b(helium)\b/.test(s)) return 'helium';
      if (/\b(lithium)\b/.test(s)) return 'lithium';
      if (/\b(argon|m417|m418|m419)\b/.test(s)) return 'argon';
      if (/\b(orchestrator)\b/.test(s)) return 'orchestrator';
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
                (bucketTier === 'pro' &&
                  (selectedGeminiTier === 'carbon' ||
                    selectedGeminiTier === 'argon' ||
                    selectedGeminiTier === 'hydrogen' ||
                    selectedGeminiTier === 'neon' ||
                    selectedGeminiTier === 'helium' ||
                    selectedGeminiTier === 'lithium' ||
                    selectedGeminiTier === 'orchestrator')) ||
                bucketTier === null);

            const isExactSubTierMatch = isExplicitGemini && bucketTier === selectedGeminiTier;

            const title = grp.displayName
              ? validBuckets.length > 1
                ? grp.displayName + ' (' + formatBucketWindow(b) + ')'
                : grp.displayName
              : b.displayName || formatBucketWindow(b);

            rows.push({
              title,
              groupIndex: i,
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
      // Gemini counts as exhausted when EITHER its 5h or weekly window reaches 0% at the same
      // two-decimal precision used by `formatQuotaPct` (`basisPoints <= 0`), so a remaining 0.40%
      // does not prematurely swap away from Gemini.
      const isEmpty = (f) => typeof f === 'number' && Math.round(Math.max(0, f) * 10000) <= 0;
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

      // Order Gemini groups before non-Gemini groups, preserve API group pairing when multiple
      // Gemini groups exist, and within each group order 5h limits before Weekly limits to match
      // the top-bar pill's left-to-right `5h | Weekly` layout.
      rows.sort((a, b) => {
        if (Boolean(a.isExplicitGemini) !== Boolean(b.isExplicitGemini)) {
          return a.isExplicitGemini ? -1 : 1;
        }
        const ga = typeof a.groupIndex === 'number' ? a.groupIndex : 0;
        const gb = typeof b.groupIndex === 'number' ? b.groupIndex : 0;
        if (ga !== gb) {
          return ga - gb;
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

    function hideUsageLimitPopover() {
      if (popoverHoverTimer) {
        clearTimeout(popoverHoverTimer);
        popoverHoverTimer = null;
      }
      popoverPinnedOpen = false;
      const popover = document.getElementById(USAGE_POPOVER_ID);
      if (popover) {
        popover.setAttribute('data-visible', 'false');
      }
    }

    function hideActiveThreadsPopover() {
      if (activeThreadsPopoverHoverTimer) {
        clearTimeout(activeThreadsPopoverHoverTimer);
        activeThreadsPopoverHoverTimer = null;
      }
      activeThreadsPopoverPinnedOpen = false;
      const popover = document.getElementById(ACTIVE_THREADS_POPOVER_ID);
      if (popover) {
        popover.setAttribute('data-visible', 'false');
      }
      const pills = document.querySelectorAll('button[data-testid="' + ACTIVE_THREADS_PILL_TEST_ID + '"]');
      for (let i = 0; i < pills.length; i++) {
        pills[i].setAttribute('aria-expanded', 'false');
      }
    }

    function hideMicLivePopover() {
      if (micLivePopoverHoverTimer) {
        clearTimeout(micLivePopoverHoverTimer);
        micLivePopoverHoverTimer = null;
      }
      micLivePopoverPinnedOpen = false;
      const popover = document.getElementById(MIC_LIVE_POPOVER_ID);
      if (popover) {
        popover.setAttribute('data-visible', 'false');
      }
      const pills = document.querySelectorAll('button[data-testid="' + MIC_LIVE_PILL_TEST_ID + '"]');
      for (let i = 0; i < pills.length; i++) {
        pills[i].setAttribute('aria-expanded', 'false');
      }
    }

    /**
     * Renders or updates the floating Usage Limit breakdown popover.
     * Keeps the header and `Refresh` button persistent across re-renders so background or
     * hover quota updates never tear out the button mid-click.
     */
    function renderUsagePopover(anchorBtn) {
      hideActiveThreadsPopover();
      hideMicLivePopover();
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
            quotaGroupsCache === null
              ? 'Loading usage limits...'
              : summary.selectedModelLabel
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

      lastUsageUiSyncTs = Date.now();
      const triggers = document.querySelectorAll('[data-testid="model-selector-trigger"]');
      const activeTrigger = triggers.length > 0 ? triggers[triggers.length - 1] : null;
      lastObservedModelTriggerText =
        activeTrigger && activeTrigger.textContent ? activeTrigger.textContent.trim() : '';

      const summary = collectUsageSummary();
      const hasPrimary = typeof summary.primaryFraction === 'number';
      const hasWeekly = typeof summary.weeklyFraction === 'number';
      const hasAnyQuota = hasPrimary || hasWeekly;

      // When both 5h and Weekly buckets exist, display `5h | Weekly` side-by-side.
      // When only a Weekly bucket exists, display it alone rather than duplicating it.
      // When neither bucket has loaded yet, render a neutral `Usage` state instead of
      // fabricating `100% left`.
      const leftFrac = hasPrimary ? summary.primaryFraction : hasWeekly ? summary.weeklyFraction : null;
      const leftResetDate = hasPrimary
        ? summary.primaryResetDate
        : hasWeekly
          ? summary.weeklyResetDate
          : null;
      const showWeeklySlot = hasPrimary && hasWeekly;

      const pct = hasAnyQuota ? formatQuotaPct(leftFrac) : '';
      const resetShort = hasAnyQuota ? formatResetCountdown(leftResetDate, false) : '';
      const primaryText = !hasAnyQuota
        ? 'Usage'
        : resetShort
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
          hasAnyQuota
            ? 'Usage limit: ' +
                primaryText +
                (weeklyText ? ' | Weekly: ' + weeklyText : '') +
                (summary.selectedModelLabel ? ' (' + summary.selectedModelLabel + ')' : '')
            : 'Usage limit: loading'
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
     * Avoids walking React fibers on every DOM mutation tick when the Usage Limit pill
     * is already mounted in place and neither its selected model nor the 15s freshness
     * window has changed.
     */
    function shouldRefreshUsagePillUI(pill, didMountOrMove) {
      if (didMountOrMove || !pill || pill.childElementCount === 0) return true;
      const now = Date.now();
      if (now - lastUsageUiSyncTs >= 15000) return true;
      const triggers = document.querySelectorAll('[data-testid="model-selector-trigger"]');
      const activeTrigger = triggers.length > 0 ? triggers[triggers.length - 1] : null;
      const triggerText = activeTrigger && activeTrigger.textContent ? activeTrigger.textContent.trim() : '';
      if (triggerText !== lastObservedModelTriggerText) return true;
      return false;
    }

    /**
     * Resolves the single active top-bar host container for custom header pills (`activeThreadsIndicator`
     * and `usageLimitPill`) so both pills share identical target selection and never fight over placement:
     * - `menubar`: legacy non-collapsed 35px `[data-testid="title-menu-bar"]`
     * - `toolbar`: top-rightmost `[data-testid="pane-titlebar-toolbar"] > div.flex.items-center`
     * - `cluster`: fallback `.agy-shell > div.flex-1 > div.absolute.right-0.z-50 > div`
     */
    function resolveTopBarPillHost() {
      const hasLogoMenu =
        document.documentElement.getAttribute('data-agy-logo-menu') === 'true' ||
        Boolean(document.querySelector('[data-testid="app-logo-menu-trigger"]'));
      const isTopBarCollapsed =
        hasFeature('sidebarNavCollapse') &&
        document.documentElement.getAttribute('data-agy-nav-collapsed') === 'true';

      const candidateMenuBar =
        !isTopBarCollapsed && !hasLogoMenu ? document.querySelector('[data-testid="title-menu-bar"]') : null;
      const menuBar =
        candidateMenuBar && getComputedStyle(candidateMenuBar).display !== 'none' ? candidateMenuBar : null;
      if (menuBar) {
        return { mode: 'menubar', container: menuBar };
      }

      const toolbars = document.querySelectorAll('[data-testid="pane-titlebar-toolbar"] > div.flex.items-center');
      if (toolbars.length > 0) {
        if (toolbars.length === 1) {
          return { mode: 'toolbar', container: toolbars[0] };
        }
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
        return { mode: 'toolbar', container: targetContainer };
      }

      const rightCluster = document.querySelector('.agy-shell > div.flex-1 > div.absolute.right-0.z-50 > div');
      if (rightCluster) {
        return { mode: 'cluster', container: rightCluster };
      }
      return null;
    }

    /**
     * Keeps left-to-right margin alignment deterministic for any subset of
     * `[micLivePill, activeThreadsPill, usageLimitPill]` mounted in the legacy 35px
     * `[data-testid="title-menu-bar"]`.
     */
    function syncMenuBarPillMargins(menuBar) {
      if (!menuBar) return;
      const hasLegacyReserve = Boolean(document.querySelector('[data-testid="legacy-window-controls-reserve"]'));
      const targetMarginRight = hasLegacyReserve
        ? '6px'
        : 'max(138px, calc(100vw - env(titlebar-area-width, 100vw)))';
      const ordered = [
        menuBar.querySelector('button[data-testid="' + MIC_LIVE_PILL_TEST_ID + '"]'),
        menuBar.querySelector('button[data-testid="' + ACTIVE_THREADS_PILL_TEST_ID + '"]'),
        menuBar.querySelector('button[data-testid="' + USAGE_PILL_TEST_ID + '"]')
      ].filter(Boolean);
      for (let i = 0; i < ordered.length; i++) {
        const el = ordered[i];
        const wantLeft = i === 0 ? 'auto' : '0px';
        const wantRight = i === ordered.length - 1 ? targetMarginRight : '6px';
        if (el.style.marginLeft !== wantLeft) el.style.marginLeft = wantLeft;
        if (el.style.marginRight !== wantRight) el.style.marginRight = wantRight;
      }
    }

    /**
     * Mounts a single always-on Usage Limit pill:
     * - When the 35px top menu bar (`[data-testid="title-menu-bar"]`) is visible
     *   (`data-agy-nav-collapsed !== "true"`), mounts the pill at the right end of
     *   `[data-testid="title-menu-bar"]` immediately to the left of Windows' `- [] X` caption controls.
     * - Otherwise mounts the single pill inside the top-rightmost
     *   `[data-testid="pane-titlebar-toolbar"] > div.flex.items-center` right after the Active Threads
     *   pill (when enabled), or falls back to the top-right floating cluster.
     */
    function mountUsageLimitPill() {
      const host = resolveTopBarPillHost();
      if (!host || !host.container) return;

      const { mode, container } = host;
      let didMountOrMove = false;
      let pill =
        container.querySelector('button[data-testid="' + USAGE_PILL_TEST_ID + '"]') ||
        document.querySelector('button[data-testid="' + USAGE_PILL_TEST_ID + '"]');
      if (!pill) {
        pill = createUsageLimitPill();
        didMountOrMove = true;
      }

      if (mode === 'menubar') {
        if (pill.parentElement !== container || container.lastElementChild !== pill) {
          container.appendChild(pill);
          didMountOrMove = true;
        }
        syncMenuBarPillMargins(container);
      } else {
        if (pill.style.marginLeft) {
          pill.style.marginLeft = '';
        }
        if (pill.style.marginRight) {
          pill.style.marginRight = '';
        }
        // Keep deterministic order: `[micLivePill] -> [activeThreadsPill] -> [usageLimitPill] -> [native controls]`.
        const activeSibling = hasFeature('activeThreadsIndicator')
          ? container.querySelector('button[data-testid="' + ACTIVE_THREADS_PILL_TEST_ID + '"]')
          : null;
        const micSibling = hasFeature('micLiveGuard')
          ? container.querySelector('button[data-testid="' + MIC_LIVE_PILL_TEST_ID + '"]')
          : null;
        const prevSibling =
          activeSibling && activeSibling.parentElement === container
            ? activeSibling
            : micSibling && micSibling.parentElement === container
              ? micSibling
              : null;
        if (prevSibling) {
          if (pill.parentElement !== container || prevSibling.nextElementSibling !== pill) {
            container.insertBefore(pill, prevSibling.nextSibling);
            didMountOrMove = true;
          }
        } else if (pill.parentElement !== container || container.firstElementChild !== pill) {
          container.insertBefore(pill, container.firstChild);
          didMountOrMove = true;
        }
      }

      const allPills = document.querySelectorAll('button[data-testid="' + USAGE_PILL_TEST_ID + '"]');
      for (let i = 0; i < allPills.length; i++) {
        if (allPills[i] !== pill) {
          allPills[i].remove();
        }
      }
      if (!quotaGroupsCache && !quotaFetchInFlight && Date.now() - lastEmptyQuotaFetchTs >= 15000) {
        fetchQuotaGroups(false);
      }
      if (shouldRefreshUsagePillUI(pill, didMountOrMove)) {
        updateUsageLimitPillUI();
      }
    }

    // Internal proactive tags mirroring Antigravity's `Koa` set so background housekeeping jobs
    // never inflate the user's top-bar active-thread count.
    const INTERNAL_PROACTIVE_TAGS = new Set([
      'proactive_swarm_coordinator',
      'proactive_internal_scan',
      'proactive_work_ahead',
      'proactive_briefing_gen',
      'proactive_html_refresh',
      'proactive_outcome_grader'
    ]);

    function isTopLevelUserConversation(summary) {
      if (!summary || typeof summary !== 'object') return false;
      if (summary.killed || summary.offlineRemoteControlCache) return false;
      const annotations = summary.annotations;
      if (annotations && annotations.archived) return false;

      const meta = summary.trajectoryMetadata;
      if (meta) {
        if (meta.parentConversationId || meta.subagentSpec || meta.isBattleModeFork) return false;
        if (meta.sourceMetadata && meta.sourceMetadata.hideFromConversationList) return false;
        const cliMode = meta.sourceMetadata ? meta.sourceMetadata.cliInvocationMode : undefined;
        // Mirror Antigravity 2.43.1 `Xoa`: hide headless PRINT / STREAM_JSON CLI invocations
        // unless the user resumed them interactively.
        if (
          (cliMode === 1 ||
            cliMode === 2 ||
            cliMode === 'PRINT' ||
            cliMode === 'STREAM_JSON' ||
            cliMode === 'CLI_INVOCATION_MODE_PRINT' ||
            cliMode === 'CLI_INVOCATION_MODE_STREAM_JSON') &&
          !(annotations && annotations.interactivelyResumed)
        ) {
          return false;
        }
      }

      const tType = summary.trajectoryType;
      if (
        tType === 22 ||
        tType === 23 ||
        tType === 'CORTEX_TRAJECTORY_TYPE_SIDE_QUESTION' ||
        tType === 'CORTEX_TRAJECTORY_TYPE_COMMIT_MESSAGE_GENERATION'
      ) {
        return false;
      }

      const tags = [];
      if (annotations && Array.isArray(annotations.tags)) {
        for (let i = 0; i < annotations.tags.length; i++) tags.push(annotations.tags[i]);
      }
      if (meta && Array.isArray(meta.tags)) {
        for (let i = 0; i < meta.tags.length; i++) tags.push(meta.tags[i]);
      }
      if (tags.length > 0) {
        const hasProactiveActed = tags.indexOf('proactive_acted') !== -1;
        if (!hasProactiveActed) {
          for (let i = 0; i < tags.length; i++) {
            const tag = tags[i];
            if (INTERNAL_PROACTIVE_TAGS.has(tag) || tag === 'proactive_chat') {
              return false;
            }
          }
          // Mirror Antigravity 2.43.1 `jo`: hide `proactive`-tagged threads without `proactive_acted`.
          if (tags.indexOf('proactive') !== -1) {
            return false;
          }
        }
      }
      return true;
    }

    function classifyThreadActivity(summary, hasWaitingSubagent, hasRunningSubagent) {
      if (!summary || typeof summary !== 'object' || summary.killed) return null;
      const status = summary.status;
      const hasWaiting =
        (Array.isArray(summary.waitingSteps) && summary.waitingSteps.length > 0) ||
        Boolean(hasWaitingSubagent);
      const isCanceling = status === 3 || status === 'CASCADE_RUN_STATUS_CANCELING';
      const isRunningStatus =
        status === 2 ||
        status === 'CASCADE_RUN_STATUS_RUNNING' ||
        status === 4 ||
        status === 'CASCADE_RUN_STATUS_BUSY';
      const isWorking = Boolean(
        isRunningStatus || summary.notFullyIdle || summary.hasRunningSubagents || hasRunningSubagent
      );
      if (hasWaiting) return 'waiting';
      if (isCanceling) return 'canceling';
      if (isWorking) return 'running';
      return null;
    }

    /**
     * Subscribes once to `conversationLocations.locationsProvider.onDidChange` so peer computer
     * display names update immediately in the Active Threads pill and popover instead of waiting
     * for the next Redux update or 15s fallback poll.
     */
    function ensureLocationsProviderSubscribed(locProvider) {
      if (!hasFeature('activeThreadsIndicator') && !hasFeature('recentThreadsInPopover')) return;
      if (!locProvider || typeof locProvider.onDidChange !== 'function' || locProvider === subscribedLocationsProvider) {
        return;
      }
      subscribedLocationsProvider = locProvider;
      try {
        locProvider.onDidChange(() => {
          if (pendingLocationsSyncScheduled) return;
          pendingLocationsSyncScheduled = true;
          queueMicrotask(() => {
            pendingLocationsSyncScheduled = false;
            if (hasFeature('activeThreadsIndicator')) {
              try { updateActiveThreadsPillUI(); } catch {}
            }
          });
        });
      } catch {
        subscribedLocationsProvider = null;
      }
    }

    /**
     * Reads Antigravity's live `conversationLocations` feature object (exposing
     * `locationsProvider`, `locationIdForConversation`, and `locationIdForProject`)
     * from `FeatureManager` so every thread row can identify whether it runs on
     * `This computer`, a remote peer computer, or `Cloud`.
     */
    function getConversationLocationsContext() {
      if (!cachedFeatureManager && typeof captureFeatureManagerFromDom === 'function') {
        try { captureFeatureManagerFromDom(); } catch {}
      }
      let convLoc = null;
      if (cachedFeatureManager && typeof cachedFeatureManager.get === 'function') {
        try { convLoc = cachedFeatureManager.get('conversationLocations') || null; } catch {}
      }
      if (convLoc && convLoc.locationsProvider) {
        ensureLocationsProviderSubscribed(convLoc.locationsProvider);
      }
      const locById = new Map();
      const rawList =
        convLoc && convLoc.locationsProvider && typeof convLoc.locationsProvider.getState === 'function'
          ? convLoc.locationsProvider.getState()
          : null;
      if (Array.isArray(rawList)) {
        for (let i = 0; i < rawList.length; i++) {
          const loc = rawList[i];
          if (loc && loc.id) {
            locById.set(loc.id, loc);
          }
        }
      }
      return { convLoc, locById };
    }

    /**
     * Extracts the `rc~<instanceId>` prefix from a federated Remote Control conversation
     * or project ID (`rc~<instanceId>~<nativeId>`).
     */
    function extractRcLocationId(idStr) {
      if (typeof idStr !== 'string' || idStr.indexOf('rc~') !== 0) return null;
      const parts = idStr.split('~');
      return parts.length >= 3 && parts[1] ? 'rc~' + parts[1] : null;
    }

    /**
     * Resolves a thread's owning execution device into `{ deviceKind, deviceLabel, locationId }`:
     * - `local`: `'This computer'` (or native localized label)
     * - `remote`: peer computer display name from `locationsProvider`, or short `Remote <id>` fallback
     * - `cloud`: `'Cloud'` (or native cloud location label)
     */
    function resolveThreadDevice(cascadeId, summary, projectId, locCtx) {
      const convLoc = locCtx && locCtx.convLoc;
      const locById = locCtx && locCtx.locById;
      let locationId = null;

      if (convLoc && typeof convLoc.locationIdForConversation === 'function' && cascadeId) {
        try { locationId = convLoc.locationIdForConversation(cascadeId) || null; } catch {}
      }
      if (!locationId) {
        locationId = extractRcLocationId(cascadeId) || extractRcLocationId(projectId) || null;
      }
      if (!locationId && convLoc && projectId && typeof convLoc.locationIdForProject === 'function') {
        try { locationId = convLoc.locationIdForProject(projectId) || null; } catch {}
      }
      if (
        !locationId &&
        summary &&
        (summary.cloud || (summary.trajectoryMetadata && summary.trajectoryMetadata.cloud))
      ) {
        locationId = 'cloud';
      }
      if (!locationId) {
        locationId = 'local';
      }

      const loc = locById ? locById.get(locationId) : null;
      if (locationId === 'cloud' || (loc && loc.kind === 'cloud')) {
        return {
          deviceKind: 'cloud',
          deviceLabel: (loc && typeof loc.label === 'string' && loc.label.trim()) || 'Cloud',
          locationId: locationId || 'cloud'
        };
      }
      if (
        (locationId && locationId.indexOf('rc~') === 0) ||
        (loc && loc.id && loc.id !== 'local' && loc.kind === 'machine')
      ) {
        const shortId = String(locationId || (loc && loc.id) || '')
          .replace(/^rc~/, '')
          .slice(0, 8);
        return {
          deviceKind: 'remote',
          deviceLabel: (loc && typeof loc.label === 'string' && loc.label.trim()) || ('Remote ' + shortId),
          locationId: locationId || (loc && loc.id) || 'remote'
        };
      }
      return {
        deviceKind: 'local',
        deviceLabel: (loc && typeof loc.label === 'string' && loc.label.trim()) || 'This computer',
        locationId: 'local'
      };
    }

    function buildDeviceIconSvg(deviceKind) {
      if (deviceKind === 'cloud') {
        return (
          '<svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="shrink-0">' +
          '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"></path>' +
          '</svg>'
        );
      }
      if (deviceKind === 'remote') {
        return (
          '<svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="shrink-0">' +
          '<path d="M20 16V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9m16 0H4m16 0 1.28 2.55a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45L4 16"></path>' +
          '</svg>'
        );
      }
      return (
        '<svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="shrink-0">' +
        '<rect width="20" height="14" x="2" y="3" rx="2"></rect>' +
        '<line x1="8" x2="16" y1="21" y2="21"></line>' +
        '<line x1="12" x2="12" y1="17" y2="21"></line>' +
        '</svg>'
      );
    }

    function renderDeviceChipHtml(deviceKind, deviceLabel) {
      const kind = deviceKind === 'remote' || deviceKind === 'cloud' ? deviceKind : 'local';
      const label = deviceLabel || (kind === 'cloud' ? 'Cloud' : kind === 'remote' ? 'Remote' : 'This computer');
      return (
        '<span class="agy-at-device-chip" data-device="' +
        escapeHtml(kind) +
        '" title="' +
        escapeHtml(label) +
        '">' +
        buildDeviceIconSvg(kind) +
        '<span class="truncate">' +
        escapeHtml(label) +
        '</span>' +
        '</span>'
      );
    }

    /**
     * Collects live active top-level conversations directly from Antigravity's Redux store
     * (`trajectorySummaries.summaries`, `trajectorySummaries.indexes`, `sidebarProjects.projects`,
     * and `conversation.startingConversations`), excluding child subagents from the headline count
     * while surfacing running subagent counts and owning device labels as per-row metadata.
     */
    function collectActiveThreads() {
      ensureCoreContexts();
      const locCtx = getConversationLocationsContext();
      const state = cachedReduxStore && typeof cachedReduxStore.getState === 'function'
        ? cachedReduxStore.getState()
        : null;
      const ts = state && state.trajectorySummaries ? state.trajectorySummaries : null;
      const summaries = ts && ts.summaries && typeof ts.summaries === 'object' ? ts.summaries : {};
      const pendingWorking =
        ts && ts.pendingWorking && typeof ts.pendingWorking === 'object' ? ts.pendingWorking : null;
      const indexes = ts && ts.indexes && typeof ts.indexes === 'object' ? ts.indexes : null;
      const activeSubagentsByParent =
        indexes && indexes.activeSubagentsByParent && typeof indexes.activeSubagentsByParent === 'object'
          ? indexes.activeSubagentsByParent
          : null;

      const projectNames = new Map();
      const sidebarProjects =
        state && state.sidebarProjects && Array.isArray(state.sidebarProjects.projects)
          ? state.sidebarProjects.projects
          : [];
      for (let i = 0; i < sidebarProjects.length; i++) {
        const proj = sidebarProjects[i];
        if (proj && proj.id && proj.name && !projectNames.has(proj.id)) {
          projectNames.set(proj.id, proj.name);
        }
      }

      const convoState = state && state.conversation ? state.conversation.convoState : null;
      const currentCascadeId = convoState && convoState.type === 'active' ? convoState.cascadeId : null;

      // Fallback subagent count map built from `summaries` when `indexes.activeSubagentsByParent`
      // is absent or has not populated a parent bucket yet, plus waiting subagent rollup mirroring
      // Antigravity 2.43.1 `PIa`.
      const scannedSubagentCounts = new Map();
      const waitingSubagentParents = new Set();
      const summaryIds = Object.keys(summaries);
      for (let i = 0; i < summaryIds.length; i++) {
        const id = summaryIds[i];
        const s = summaries[id];
        if (!s || typeof s !== 'object' || s.killed) continue;
        const parentId = s.trajectoryMetadata && s.trajectoryMetadata.parentConversationId;
        if (!parentId) continue;
        const st = s.status;
        const childWaiting = Array.isArray(s.waitingSteps) && s.waitingSteps.length > 0;
        const childActive = Boolean(
          s.notFullyIdle ||
            st === 2 ||
            st === 'CASCADE_RUN_STATUS_RUNNING' ||
            st === 4 ||
            st === 'CASCADE_RUN_STATUS_BUSY' ||
            childWaiting
        );
        if (childActive || childWaiting) {
          let anc = parentId;
          const visited = new Set();
          let hops = 0;
          while (anc && !visited.has(anc) && hops < 6) {
            visited.add(anc);
            if (childActive) {
              scannedSubagentCounts.set(anc, (scannedSubagentCounts.get(anc) || 0) + 1);
            }
            if (childWaiting) {
              waitingSubagentParents.add(anc);
            }
            const ancSummary = summaries[anc];
            anc =
              ancSummary && ancSummary.trajectoryMetadata && ancSummary.trajectoryMetadata.parentConversationId
                ? ancSummary.trajectoryMetadata.parentConversationId
                : null;
            hops++;
          }
        }
      }

      const getRunningSubagentCount = (cascadeId) => {
        let indexedCount = 0;
        if (activeSubagentsByParent && activeSubagentsByParent[cascadeId]) {
          const entry = activeSubagentsByParent[cascadeId];
          if (Array.isArray(entry)) {
            indexedCount = entry.length;
          } else if (typeof entry === 'object') {
            indexedCount = Object.keys(entry).length;
          }
        }
        return Math.max(indexedCount, scannedSubagentCounts.get(cascadeId) || 0);
      };

      const items = [];
      const seenIds = new Set();
      let runningCount = 0;
      let waitingCount = 0;
      let cancelingCount = 0;

      for (let i = 0; i < summaryIds.length; i++) {
        const cascadeId = summaryIds[i];
        const summary = summaries[cascadeId];
        if (!isTopLevelUserConversation(summary)) continue;
        const subagentCount = getRunningSubagentCount(cascadeId);
        const hasWaitingSub = waitingSubagentParents.has(cascadeId);
        let activity = classifyThreadActivity(summary, hasWaitingSub, subagentCount > 0);
        if (!activity && pendingWorking && Object.prototype.hasOwnProperty.call(pendingWorking, cascadeId)) {
          activity = 'running';
        }
        if (!activity) continue;

        seenIds.add(cascadeId);
        if (activity === 'waiting') waitingCount++;
        else if (activity === 'canceling') cancelingCount++;
        else runningCount++;

        const meta = summary.trajectoryMetadata || {};
        const annotations = summary.annotations || {};
        const rawTitle =
          (typeof annotations.title === 'string' && annotations.title.trim()) ||
          (annotations.coordinator ? 'Coordinator' : '') ||
          (typeof summary.summary === 'string' && summary.summary.trim()) ||
          '';
        const title = rawTitle || 'Conversation ' + cascadeId.slice(0, 8);
        const projectId = meta.projectId;
        const projectName =
          projectId && projectId !== 'outside-of-project' && projectNames.has(projectId)
            ? projectNames.get(projectId)
            : 'Standalone';
        const modDate = parseResetDate(summary.lastModifiedTime) || parseResetDate(summary.lastUserInputTime);
        const device = resolveThreadDevice(cascadeId, summary, projectId, locCtx);
        const obsModel = hasFeature('accurateThreadModelSync')
          ? extractObservedModelForConvo(cascadeId) || observedThreadModelByConvo.get(cascadeId) || null
          : null;

        items.push({
          cascadeId,
          state: activity,
          title,
          projectName,
          isCloud: device.deviceKind === 'cloud',
          deviceKind: device.deviceKind,
          deviceLabel: device.deviceLabel,
          observedModelLabel: obsModel ? obsModel.shortLabel : '',
          activeSubagents: subagentCount,
          isCurrent: cascadeId === currentCascadeId,
          sortTs: modDate ? modDate.getTime() : 0
        });
      }

      if (pendingWorking) {
        const pendingIds = Object.keys(pendingWorking);
        for (let i = 0; i < pendingIds.length; i++) {
          const cascadeId = pendingIds[i];
          if (!cascadeId || seenIds.has(cascadeId)) continue;
          // If the summary exists it was already filtered out by `isTopLevelUserConversation`.
          if (Object.prototype.hasOwnProperty.call(summaries, cascadeId)) continue;
          seenIds.add(cascadeId);
          runningCount++;
          const device = resolveThreadDevice(cascadeId, null, null, locCtx);
          items.push({
            cascadeId,
            state: 'running',
            title: 'Conversation ' + cascadeId.slice(0, 8),
            projectName: 'Standalone',
            isCloud: device.deviceKind === 'cloud',
            deviceKind: device.deviceKind,
            deviceLabel: device.deviceLabel,
            activeSubagents: 0,
            isCurrent: cascadeId === currentCascadeId,
            sortTs: Date.now()
          });
        }
      }

      const starting =
        state && state.conversation && Array.isArray(state.conversation.startingConversations)
          ? state.conversation.startingConversations
          : [];
      for (let i = 0; i < starting.length; i++) {
        const s = starting[i];
        if (!s || !s.conversationId || seenIds.has(s.conversationId)) continue;
        if (s.status && s.status !== 'creating' && s.status !== 'sendingInitial') continue;
        seenIds.add(s.conversationId);
        runningCount++;
        const rawTitle =
          (typeof s.title === 'string' && s.title.trim()) ||
          (typeof s.prompt === 'string' && s.prompt.trim()) ||
          'Starting conversation...';
        const projectName =
          s.projectId && s.projectId !== 'outside-of-project' && projectNames.has(s.projectId)
            ? projectNames.get(s.projectId)
            : 'Standalone';
        const device = resolveThreadDevice(s.conversationId, s, s.projectId, locCtx);
        items.push({
          cascadeId: s.conversationId,
          state: 'running',
          title: rawTitle,
          projectName,
          isCloud: device.deviceKind === 'cloud',
          deviceKind: device.deviceKind,
          deviceLabel: device.deviceLabel,
          activeSubagents: 0,
          isCurrent: s.conversationId === currentCascadeId,
          sortTs: Date.now()
        });
      }

      let localCount = 0;
      let remoteCount = 0;
      for (let i = 0; i < items.length; i++) {
        if (items[i].deviceKind === 'local') localCount++;
        else remoteCount++;
      }

      const priority = { waiting: 0, running: 1, canceling: 2 };
      items.sort((a, b) => {
        const pa = priority[a.state] !== undefined ? priority[a.state] : 3;
        const pb = priority[b.state] !== undefined ? priority[b.state] : 3;
        if (pa !== pb) return pa - pb;
        if (a.sortTs !== b.sortTs) return b.sortTs - a.sortTs;
        return a.cascadeId.localeCompare(b.cascadeId);
      });

      const total = items.length;
      const pillState = total === 0 ? 'idle' : waitingCount === total ? 'waiting' : 'running';

      return {
        items,
        total,
        runningCount,
        waitingCount,
        cancelingCount,
        localCount,
        remoteCount,
        pillState
      };
    }

    /**
     * Recursively finds a split-layout leaf pane matching `cascadeId` and counts total leaf panes.
     */
    function inspectLayoutNodeForCascade(node, cascadeId) {
      if (!node || typeof node !== 'object') {
        return { matchedPane: null, paneCount: 0 };
      }
      if (node.type === 'pane') {
        return {
          matchedPane: node.cascadeId === cascadeId ? node : null,
          paneCount: 1
        };
      }
      const children = Array.isArray(node.children) ? node.children : [];
      let matchedPane = null;
      let paneCount = 0;
      for (let i = 0; i < children.length; i++) {
        const sub = inspectLayoutNodeForCascade(children[i], cascadeId);
        paneCount += sub.paneCount;
        if (!matchedPane && sub.matchedPane) {
          matchedPane = sub.matchedPane;
        }
      }
      return { matchedPane, paneCount };
    }

    /**
     * Navigates directly to a conversation thread:
     * - If the thread is already open inside a split pane, focuses that pane without collapsing split view.
     * - Otherwise routes natively via TanStack Router (`/c/$cascadeId`).
     * - Falls back to clicking a matching sidebar link or dispatching `conversation/setCascadeId`.
     */
    function navigateToConversation(cascadeId) {
      if (!cascadeId) return;
      ensureCoreContexts();

      const state =
        cachedReduxStore && typeof cachedReduxStore.getState === 'function'
          ? cachedReduxStore.getState()
          : null;
      const rootNode = state && state.multiConvoLayout ? state.multiConvoLayout.rootNode : null;
      if (rootNode) {
        const { matchedPane, paneCount } = inspectLayoutNodeForCascade(rootNode, cascadeId);
        if (matchedPane && matchedPane.id && typeof cachedReduxStore.dispatch === 'function') {
          try {
            cachedReduxStore.dispatch({
              type: 'multiConvoLayout/setFocusedPane',
              payload: matchedPane.id
            });
          } catch {}
          if (paneCount > 1 && cachedRouter && typeof cachedRouter.navigate === 'function') {
            try {
              cachedRouter.navigate({
                search: (prev) => Object.assign({}, prev || {}, { focused: cascadeId }),
                replace: true
              });
            } catch {}
          }
          return;
        }
      }

      if (cachedRouter && typeof cachedRouter.navigate === 'function') {
        try {
          cachedRouter.navigate({
            to: '/c/$cascadeId',
            params: { cascadeId },
            search: (prev) => {
              const next = Object.assign({}, prev || {});
              delete next.q;
              delete next.message;
              delete next.sideThread;
              delete next.panel;
              delete next.customizationsLocationId;
              delete next.focused;
              return next;
            }
          });
          return;
        } catch {}
      }

      // Fallback: click a mounted sidebar link if present.
      const links = document.querySelectorAll('a[href*="/c/"]');
      for (let i = 0; i < links.length; i++) {
        const href = links[i].getAttribute('href') || '';
        if (href.indexOf('/c/' + cascadeId) !== -1 || href.indexOf('/c/' + encodeURIComponent(cascadeId)) !== -1) {
          links[i].click();
          return;
        }
      }

      if (cachedReduxStore && typeof cachedReduxStore.dispatch === 'function') {
        try {
          cachedReduxStore.dispatch({
            type: 'conversation/setCascadeId',
            payload: { cascadeId }
          });
        } catch {}
      }
    }

    function scheduleHideActiveThreadsPopover() {
      if (activeThreadsPopoverHoverTimer) clearTimeout(activeThreadsPopoverHoverTimer);
      activeThreadsPopoverHoverTimer = setTimeout(() => {
        activeThreadsPopoverHoverTimer = null;
        hideActiveThreadsPopover();
      }, 220);
    }

    function formatActiveThreadsHeaderMeta(data) {
      if (!data || data.total === 0) return 'Idle';
      const parts = [];
      if (data.waitingCount > 0) parts.push(data.waitingCount + ' needs input');
      if (data.runningCount > 0) parts.push(data.runningCount + ' running');
      if (data.cancelingCount > 0) parts.push(data.cancelingCount + ' canceling');
      if (data.remoteCount > 0) {
        if (data.localCount > 0) {
          parts.push(data.localCount + ' local \u00b7 ' + data.remoteCount + ' remote');
        } else {
          parts.push(data.remoteCount + ' remote');
        }
      }
      return parts.join(' \u00b7 ') || data.total + ' active';
    }

    /**
     * Tracks the most recently visited and previous active conversation IDs so `Alt+Q`
     * (under `recentThreadsInPopover`) can bounce cleanly between threads.
     */
    function trackVisitedConversation() {
      if (!cachedReduxStore || typeof cachedReduxStore.getState !== 'function') return;
      const state = cachedReduxStore.getState();
      const convoState = state && state.conversation ? state.conversation.convoState : null;
      const activeId = convoState && convoState.type === 'active' ? convoState.cascadeId : null;
      if (activeId && activeId !== lastVisitedCascadeId) {
        if (lastVisitedCascadeId) {
          previousCascadeId = lastVisitedCascadeId;
        }
        lastVisitedCascadeId = activeId;
      }
    }

    function formatRelativeAge(tsMs) {
      if (!tsMs || tsMs <= 0) return '';
      const diffSec = Math.max(0, Math.floor((Date.now() - tsMs) / 1000));
      if (diffSec < 60) return 'now';
      const diffMin = Math.floor(diffSec / 60);
      if (diffMin < 60) return diffMin + 'm ago';
      const diffHr = Math.floor(diffMin / 60);
      if (diffHr < 24) return diffHr + 'h ago';
      const diffDay = Math.floor(diffHr / 24);
      return diffDay + 'd ago';
    }

    /**
     * Collects top non-active unread and recently updated conversations for the optional,
     * independently revertible `Recent & Unread` section in `#agy-active-threads-popover`.
     * Mirrors Antigravity's native unread predicate (`markedAsUnread` or `lastModifiedTime > lastViewTime`).
     */
    function collectRecentAndUnreadThreads(activeIdSet, limit) {
      const cap = typeof limit === 'number' && limit > 0 ? limit : 5;
      ensureCoreContexts();
      const locCtx = getConversationLocationsContext();
      const state =
        cachedReduxStore && typeof cachedReduxStore.getState === 'function'
          ? cachedReduxStore.getState()
          : null;
      const ts = state && state.trajectorySummaries ? state.trajectorySummaries : null;
      const summaries = ts && ts.summaries && typeof ts.summaries === 'object' ? ts.summaries : {};
      const localViewed =
        state && state.conversation && state.conversation.localLastViewedTimes
          ? state.conversation.localLastViewedTimes
          : {};
      const convoState = state && state.conversation ? state.conversation.convoState : null;
      const currentCascadeId = convoState && convoState.type === 'active' ? convoState.cascadeId : null;

      const projectNames = new Map();
      const sidebarProjects =
        state && state.sidebarProjects && Array.isArray(state.sidebarProjects.projects)
          ? state.sidebarProjects.projects
          : [];
      for (let i = 0; i < sidebarProjects.length; i++) {
        const proj = sidebarProjects[i];
        if (proj && proj.id && proj.name && !projectNames.has(proj.id)) {
          projectNames.set(proj.id, proj.name);
        }
      }

      const candidates = [];
      const ids = Object.keys(summaries);
      for (let i = 0; i < ids.length; i++) {
        const cascadeId = ids[i];
        if (activeIdSet && activeIdSet.has(cascadeId)) continue;
        const summary = summaries[cascadeId];
        if (!isTopLevelUserConversation(summary)) continue;

        const modDate = parseResetDate(summary.lastModifiedTime) || parseResetDate(summary.lastUserInputTime);
        const modMs = modDate ? modDate.getTime() : 0;
        const annotations = summary.annotations || {};
        const meta = summary.trajectoryMetadata || {};
        const isCurrent = cascadeId === currentCascadeId;

        const serverViewDate = parseResetDate(annotations.lastUserViewTime);
        const serverViewMs = serverViewDate ? serverViewDate.getTime() : 0;
        const localViewSec = typeof localViewed[cascadeId] === 'number' ? localViewed[cascadeId] : 0;
        const lastViewMs = Math.max(serverViewMs, localViewSec * 1000);
        const isUnread =
          !isCurrent && (Boolean(annotations.markedAsUnread) || (modMs > 0 && modMs > lastViewMs + 1000));

        const rawTitle =
          (typeof annotations.title === 'string' && annotations.title.trim()) ||
          (annotations.coordinator ? 'Coordinator' : '') ||
          (typeof summary.summary === 'string' && summary.summary.trim()) ||
          '';
        const title = rawTitle || 'Conversation ' + cascadeId.slice(0, 8);
        const projectId = meta.projectId;
        const projectName =
          projectId && projectId !== 'outside-of-project' && projectNames.has(projectId)
            ? projectNames.get(projectId)
            : 'Standalone';
        const device = resolveThreadDevice(cascadeId, summary, projectId, locCtx);

        candidates.push({
          cascadeId,
          title,
          projectName,
          isCloud: device.deviceKind === 'cloud',
          deviceKind: device.deviceKind,
          deviceLabel: device.deviceLabel,
          isCurrent,
          isUnread,
          modMs
        });
      }

      candidates.sort((a, b) => {
        if (a.isUnread !== b.isUnread) return a.isUnread ? -1 : 1;
        if (a.modMs !== b.modMs) return b.modMs - a.modMs;
        return a.cascadeId.localeCompare(b.cascadeId);
      });

      return candidates.slice(0, cap);
    }

    function renderActiveThreadsPopover(anchorBtn, precomputed) {
      hideUsageLimitPopover();
      hideMicLivePopover();
      let popover = document.getElementById(ACTIVE_THREADS_POPOVER_ID);
      if (!popover) {
        popover = document.createElement('div');
        popover.id = ACTIVE_THREADS_POPOVER_ID;
        popover.style.webkitAppRegion = 'no-drag';
        popover.innerHTML =
          '<div class="agy-at-header">' +
          '<span class="agy-at-title">Active Threads</span>' +
          '<span class="agy-at-meta" data-agy-at-meta="true"></span>' +
          '</div>' +
          '<div class="agy-at-body" data-agy-at-body="true"></div>';

        popover.addEventListener('mouseenter', () => {
          if (activeThreadsPopoverHoverTimer) {
            clearTimeout(activeThreadsPopoverHoverTimer);
            activeThreadsPopoverHoverTimer = null;
          }
        });
        popover.addEventListener('mouseleave', () => {
          if (!activeThreadsPopoverPinnedOpen) {
            scheduleHideActiveThreadsPopover();
          }
        });
        popover.addEventListener('click', (e) => {
          const rowBtn =
            e.target && typeof e.target.closest === 'function'
              ? e.target.closest('button.agy-at-row[data-cascade-id]')
              : null;
          if (!rowBtn) return;
          e.preventDefault();
          e.stopPropagation();
          const targetId = rowBtn.getAttribute('data-cascade-id');
          hideActiveThreadsPopover();
          if (targetId) {
            navigateToConversation(targetId);
          }
        });
        document.body.appendChild(popover);
      }

      const data = precomputed || collectActiveThreads();
      const showRecent = hasFeature('recentThreadsInPopover');
      const recentItems = showRecent
        ? collectRecentAndUnreadThreads(new Set(data.items.map((it) => it.cascadeId)), 5)
        : [];
      const metaEl = popover.querySelector('[data-agy-at-meta="true"]');
      const bodyEl = popover.querySelector('[data-agy-at-body="true"]');
      if (!bodyEl) return;

      const popSig =
        data.total +
        '|' +
        data.waitingCount +
        '|' +
        data.runningCount +
        '|' +
        (data.remoteCount || 0) +
        '|' +
        data.items
          .map((it) => it.cascadeId + ':' + it.state + ':' + it.title + ':' + it.projectName + ':' + it.deviceKind + ':' + it.deviceLabel + ':' + (it.observedModelLabel || '') + ':' + it.activeSubagents + ':' + (it.isCurrent ? '1' : '0'))
          .join(';') +
        '|R:' +
        (showRecent ? '1' : '0') +
        ':' +
        recentItems
          .map((it) => it.cascadeId + ':' + (it.isUnread ? 'U' : 'R') + ':' + it.title + ':' + it.deviceKind + ':' + it.deviceLabel + ':' + formatRelativeAge(it.modMs) + ':' + (it.isCurrent ? '1' : '0'))
          .join(';');

      if (popSig !== lastActiveThreadsPopoverSignature || bodyEl.childElementCount === 0) {
        lastActiveThreadsPopoverSignature = popSig;
        if (metaEl) {
          metaEl.textContent = formatActiveThreadsHeaderMeta(data);
        }

        let html = '';
        if (data.total === 0) {
          html += '<div class="agy-at-empty">No active threads running</div>';
        } else {
          html += '<div class="agy-at-list">';
          for (let i = 0; i < data.items.length; i++) {
            const it = data.items[i];
            const badgeText =
              it.state === 'waiting' ? 'Needs input' : it.state === 'canceling' ? 'Canceling' : 'Running';
            const metaBits = [it.projectName];
            if (it.activeSubagents > 0) {
              metaBits.push(it.activeSubagents + (it.activeSubagents === 1 ? ' subagent' : ' subagents'));
            }
            if (it.observedModelLabel) {
              metaBits.push(it.observedModelLabel);
            }
            if (it.isCurrent) metaBits.push('Viewing');

            html +=
              '<button type="button" class="agy-at-row" data-cascade-id="' +
              escapeHtml(it.cascadeId) +
              '" data-kind="' +
              escapeHtml(it.state) +
              '" data-current="' +
              (it.isCurrent ? 'true' : 'false') +
              '" data-device="' +
              escapeHtml(it.deviceKind || 'local') +
              '">' +
              '<div class="agy-at-row-top">' +
              '<span class="agy-at-row-left">' +
              '<span class="agy-at-row-dot" data-kind="' +
              escapeHtml(it.state) +
              '" aria-hidden="true"></span>' +
              '<span class="agy-at-row-name">' +
              escapeHtml(it.title) +
              '</span>' +
              '</span>' +
              '<span class="agy-at-badge" data-kind="' +
              escapeHtml(it.state) +
              '">' +
              escapeHtml(badgeText) +
              '</span>' +
              '</div>' +
              '<div class="agy-at-row-sub">' +
              '<span class="agy-at-row-sub-text">' +
              escapeHtml(metaBits.join(' \u00b7 ')) +
              '</span>' +
              renderDeviceChipHtml(it.deviceKind, it.deviceLabel) +
              '</div>' +
              '</button>';
          }
          html += '</div>';
        }

        if (showRecent && recentItems.length > 0) {
          html +=
            '<div class="agy-at-divider"></div>' +
            '<div class="agy-at-section-hdr">' +
            '<span>Recent &amp; Unread</span>' +
            '<span class="agy-at-section-hint">Alt+Q previous</span>' +
            '</div>' +
            '<div class="agy-at-list">';
          for (let i = 0; i < recentItems.length; i++) {
            const it = recentItems[i];
            const kind = it.isUnread ? 'unread' : 'recent';
            const ageText = formatRelativeAge(it.modMs);
            const metaBits = [it.projectName];
            if (it.isCurrent) metaBits.push('Viewing');
            const rightEl = it.isUnread
              ? '<span class="agy-at-badge" data-kind="unread">Unread</span>'
              : ageText
                ? '<span class="agy-at-age">' + escapeHtml(ageText) + '</span>'
                : '';

            html +=
              '<button type="button" class="agy-at-row" data-cascade-id="' +
              escapeHtml(it.cascadeId) +
              '" data-kind="' +
              kind +
              '" data-current="' +
              (it.isCurrent ? 'true' : 'false') +
              '" data-device="' +
              escapeHtml(it.deviceKind || 'local') +
              '">' +
              '<div class="agy-at-row-top">' +
              '<span class="agy-at-row-left">' +
              '<span class="agy-at-row-dot" data-kind="' +
              kind +
              '" aria-hidden="true"></span>' +
              '<span class="agy-at-row-name">' +
              escapeHtml(it.title) +
              '</span>' +
              '</span>' +
              rightEl +
              '</div>' +
              '<div class="agy-at-row-sub">' +
              '<span class="agy-at-row-sub-text">' +
              escapeHtml(metaBits.join(' \u00b7 ')) +
              '</span>' +
              renderDeviceChipHtml(it.deviceKind, it.deviceLabel) +
              '</div>' +
              '</button>';
          }
          html += '</div>';
        }

        bodyEl.innerHTML = html;
      }

      const resolvedAnchor =
        anchorBtn && anchorBtn.isConnected
          ? anchorBtn
          : document.querySelector('button[data-testid="' + ACTIVE_THREADS_PILL_TEST_ID + '"]');
      if (resolvedAnchor) {
        const rect = resolvedAnchor.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const topPx = Math.round(rect.bottom + 6);
          const popWidth = popover.offsetWidth || 340;
          const maxRight = Math.max(8, window.innerWidth - popWidth - 8);
          const rightPx = Math.max(8, Math.min(maxRight, Math.round(window.innerWidth - rect.right)));
          popover.style.top = topPx + 'px';
          popover.style.right = rightPx + 'px';
        }
        resolvedAnchor.setAttribute('aria-expanded', 'true');
      }
      popover.setAttribute('data-visible', 'true');
    }

    function updateActiveThreadsPillUI() {
      const pills = document.querySelectorAll('button[data-testid="' + ACTIVE_THREADS_PILL_TEST_ID + '"]');
      if (pills.length === 0) return;

      const data = collectActiveThreads();
      const sig =
        data.pillState +
        '|' +
        data.total +
        '|' +
        data.waitingCount +
        '|' +
        data.cancelingCount +
        '|' +
        (data.remoteCount || 0);
      const ariaLabel =
        data.total === 0
          ? '0 active threads'
          : data.total +
            (data.total === 1 ? ' active thread' : ' active threads') +
            (data.waitingCount > 0 ? ' (' + data.waitingCount + ' needs input)' : '') +
            (data.remoteCount > 0 ? ' (' + data.remoteCount + ' remote)' : '');
      const titleText =
        data.total === 0
          ? 'No active threads running'
          : formatActiveThreadsHeaderMeta(data) + ' - click to switch threads';

      for (let i = 0; i < pills.length; i++) {
        const pill = pills[i];
        if (pill.getAttribute('data-active-sig') === sig && pill.childElementCount > 0) {
          continue;
        }
        pill.setAttribute('data-active-sig', sig);
        pill.setAttribute('data-active-state', data.pillState);
        pill.setAttribute('data-active-count', String(data.total));
        pill.setAttribute('aria-label', ariaLabel);
        pill.title = titleText;
        pill.innerHTML =
          '<span class="agy-at-dot" aria-hidden="true"></span>' +
          '<span class="tabular-nums leading-none">' +
          data.total +
          ' active</span>';
      }
      lastActiveThreadsSignature = sig;

      const openPopover = document.getElementById(ACTIVE_THREADS_POPOVER_ID);
      if (openPopover && openPopover.getAttribute('data-visible') === 'true') {
        renderActiveThreadsPopover(pills[0], data);
      }
    }

    function createActiveThreadsPill() {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('data-testid', ACTIVE_THREADS_PILL_TEST_ID);
      btn.setAttribute('data-active-state', 'idle');
      btn.setAttribute('data-active-count', '0');
      btn.setAttribute('aria-expanded', 'false');
      btn.className =
        'inline-flex items-center gap-1.5 px-2 h-7 rounded-md transition-colors text-[12px] whitespace-nowrap cursor-pointer select-none outline-none shrink-0';
      btn.style.webkitAppRegion = 'no-drag';

      btn.addEventListener('mouseenter', () => {
        if (activeThreadsPopoverHoverTimer) {
          clearTimeout(activeThreadsPopoverHoverTimer);
          activeThreadsPopoverHoverTimer = null;
        }
        renderActiveThreadsPopover(btn);
      });
      btn.addEventListener('mouseleave', () => {
        if (!activeThreadsPopoverPinnedOpen) {
          scheduleHideActiveThreadsPopover();
        }
      });
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (activeThreadsPopoverPinnedOpen) {
          hideActiveThreadsPopover();
        } else {
          activeThreadsPopoverPinnedOpen = true;
          renderActiveThreadsPopover(btn);
        }
      });

      return btn;
    }

    /**
     * Mounts a single always-live Active Threads indicator pill immediately to the left of the
     * Usage Limit pill (or as the first custom control in the top-right toolbar when Usage Limit
     * is disabled), and subscribes to Redux store updates for zero-latency count transitions.
     */
    function mountActiveThreadsPill() {
      ensureCoreContexts();
      ensureReduxStoreSubscribed();

      const host = resolveTopBarPillHost();
      if (!host || !host.container) return;

      const { mode, container } = host;
      let pill =
        container.querySelector('button[data-testid="' + ACTIVE_THREADS_PILL_TEST_ID + '"]') ||
        document.querySelector('button[data-testid="' + ACTIVE_THREADS_PILL_TEST_ID + '"]');
      if (!pill) {
        pill = createActiveThreadsPill();
      }

      if (mode === 'menubar') {
        const usageSibling = container.querySelector('button[data-testid="' + USAGE_PILL_TEST_ID + '"]');
        if (usageSibling && usageSibling.parentElement === container) {
          if (pill.parentElement !== container || pill.nextElementSibling !== usageSibling) {
            container.insertBefore(pill, usageSibling);
          }
        } else if (pill.parentElement !== container || container.lastElementChild !== pill) {
          container.appendChild(pill);
        }
        syncMenuBarPillMargins(container);
      } else {
        if (pill.style.marginLeft) {
          pill.style.marginLeft = '';
        }
        if (pill.style.marginRight) {
          pill.style.marginRight = '';
        }
        // Keep deterministic order: `[micLivePill (when live)] -> [activeThreadsPill] -> [usageLimitPill]`.
        const micSibling = hasFeature('micLiveGuard')
          ? container.querySelector('button[data-testid="' + MIC_LIVE_PILL_TEST_ID + '"]')
          : null;
        if (micSibling && micSibling.parentElement === container) {
          if (pill.parentElement !== container || micSibling.nextElementSibling !== pill) {
            container.insertBefore(pill, micSibling.nextSibling);
          }
        } else if (pill.parentElement !== container || container.firstElementChild !== pill) {
          container.insertBefore(pill, container.firstChild);
        }
      }

      const allPills = document.querySelectorAll('button[data-testid="' + ACTIVE_THREADS_PILL_TEST_ID + '"]');
      for (let i = 0; i < allPills.length; i++) {
        if (allPills[i] !== pill) {
          allPills[i].remove();
        }
      }

      updateActiveThreadsPillUI();
    }

    /**
     * Reads the live Voice Mode / Antigravity Live session state straight from Antigravity's
     * native DOM controls (`voice-dock-*` when floating across threads, or `voice-mute-button` /
     * `voice-end-button` when in-thread) plus the owner thread metadata from React Fiber and Redux.
     */
    function inspectVoiceSessionState() {
      const dockMuteBtn = document.querySelector('[data-testid="voice-dock-mute"]');
      const dockEndBtn = document.querySelector('[data-testid="voice-dock-end"]');
      const dockOpenBtn = document.querySelector('[data-testid="voice-dock-open"]');
      const dockEl = dockMuteBtn
        ? dockMuteBtn.closest('[data-testid="voice-dock"]')
        : document.querySelector('[data-testid="voice-dock"]');

      const inlineMuteBtn = document.querySelector('[data-testid="voice-mute-button"]');
      const inlineEndBtn = document.querySelector('[data-testid="voice-end-button"], [data-testid="voice-call-end"]');

      const muteBtn = dockMuteBtn || inlineMuteBtn || null;
      const endBtn = dockEndBtn || inlineEndBtn || null;
      if (!muteBtn && !endBtn) {
        return { active: false };
      }

      const isMuted = Boolean(muteBtn && muteBtn.getAttribute('aria-pressed') === 'true');
      const isCrossThread = Boolean(dockMuteBtn || dockEndBtn || dockEl);

      let ownerCascadeId = null;
      const fiberTarget = dockEl || dockMuteBtn || dockEndBtn || muteBtn || endBtn;
      if (isCrossThread && fiberTarget) {
        let fiber = getReactFiber(fiberTarget);
        let hops = 0;
        while (fiber && hops < 40 && !ownerCascadeId) {
          const p = fiber.memoizedProps;
          if (p && typeof p === 'object') {
            if (typeof p.convId === 'string' && p.convId) ownerCascadeId = p.convId;
            else if (typeof p.cascadeId === 'string' && p.cascadeId) ownerCascadeId = p.cascadeId;
            else if (typeof p.voiceConvId === 'string' && p.voiceConvId) ownerCascadeId = p.voiceConvId;
          }
          fiber = fiber.return;
          hops++;
        }
      }
      if (!ownerCascadeId && fiberTarget) {
        const info = inspectFiberAncestors(fiberTarget);
        if (info && info.cascadeId) ownerCascadeId = info.cascadeId;
      }

      const state =
        cachedReduxStore && typeof cachedReduxStore.getState === 'function'
          ? cachedReduxStore.getState()
          : null;
      if (!ownerCascadeId && state && state.conversation && state.conversation.convoState && state.conversation.convoState.type === 'active') {
        ownerCascadeId = state.conversation.convoState.cascadeId || null;
      }

      let ownerTitle = '';
      if (ownerCascadeId && state && state.trajectorySummaries && state.trajectorySummaries.summaries) {
        const sum = state.trajectorySummaries.summaries[ownerCascadeId];
        if (sum && typeof sum === 'object') {
          ownerTitle =
            (sum.annotations && typeof sum.annotations.title === 'string' && sum.annotations.title.trim()) ||
            (typeof sum.summary === 'string' && sum.summary.trim()) ||
            '';
        }
      }
      if (!ownerTitle && dockOpenBtn) {
        const rawLabel = (dockOpenBtn.getAttribute('aria-label') || '').trim();
        if (rawLabel) {
          ownerTitle = rawLabel
            .replace(/^(open|return to|go to|switch to)\s+/i, '')
            .replace(/^["']|["']$/g, '')
            .trim();
        }
      }
      if (!ownerTitle) {
        ownerTitle = isCrossThread ? 'Other conversation' : 'Current conversation';
      }

      return {
        active: true,
        isMuted,
        isCrossThread,
        ownerCascadeId,
        ownerTitle,
        muteBtn,
        endBtn,
        dockOpenBtn
      };
    }

    function toggleVoiceMute() {
      const info = inspectVoiceSessionState();
      if (!info.active || !info.muteBtn) return false;
      info.muteBtn.click();
      setTimeout(() => {
        try { updateMicLivePillUI(); } catch {}
      }, 40);
      setTimeout(() => {
        try { updateMicLivePillUI(); } catch {}
      }, 180);
      return true;
    }

    function stopVoiceSession() {
      const info = inspectVoiceSessionState();
      if (!info.active || !info.endBtn) return false;
      info.endBtn.click();
      hideMicLivePopover();
      setTimeout(() => {
        try { mountMicLivePill(); } catch {}
      }, 80);
      return true;
    }

    function scheduleHideMicLivePopover() {
      if (micLivePopoverHoverTimer) clearTimeout(micLivePopoverHoverTimer);
      micLivePopoverHoverTimer = setTimeout(() => {
        micLivePopoverHoverTimer = null;
        hideMicLivePopover();
      }, 220);
    }

    function renderMicLivePopover(anchorBtn, precomputed) {
      hideUsageLimitPopover();
      hideActiveThreadsPopover();
      const info = precomputed || inspectVoiceSessionState();
      if (!info.active) {
        hideMicLivePopover();
        return;
      }

      let popover = document.getElementById(MIC_LIVE_POPOVER_ID);
      if (!popover) {
        popover = document.createElement('div');
        popover.id = MIC_LIVE_POPOVER_ID;
        popover.style.webkitAppRegion = 'no-drag';
        popover.innerHTML =
          '<div class="agy-mic-header">' +
          '<span class="agy-mic-title">Voice Session</span>' +
          '<span class="agy-mic-state-badge" data-agy-mic-badge="true"></span>' +
          '</div>' +
          '<div class="agy-mic-body" data-agy-mic-body="true"></div>';

        popover.addEventListener('mouseenter', () => {
          if (micLivePopoverHoverTimer) {
            clearTimeout(micLivePopoverHoverTimer);
            micLivePopoverHoverTimer = null;
          }
        });
        popover.addEventListener('mouseleave', () => {
          if (!micLivePopoverPinnedOpen) {
            scheduleHideMicLivePopover();
          }
        });
        popover.addEventListener('click', (e) => {
          const target = e.target;
          const actionEl =
            target && typeof target.closest === 'function' ? target.closest('[data-action]') : null;
          if (!actionEl) return;
          e.preventDefault();
          e.stopPropagation();
          const action = actionEl.getAttribute('data-action');
          if (action === 'toggle-mute') {
            toggleVoiceMute();
          } else if (action === 'stop-voice') {
            stopVoiceSession();
          } else if (action === 'jump-owner') {
            const ownerId = actionEl.getAttribute('data-cascade-id');
            const liveInfo = inspectVoiceSessionState();
            hideMicLivePopover();
            if (ownerId) {
              navigateToConversation(ownerId);
            } else if (liveInfo.dockOpenBtn) {
              liveInfo.dockOpenBtn.click();
            }
          }
        });
        document.body.appendChild(popover);
      }

      const badgeEl = popover.querySelector('[data-agy-mic-badge="true"]');
      const bodyEl = popover.querySelector('[data-agy-mic-body="true"]');
      if (badgeEl) {
        badgeEl.textContent = info.isMuted ? 'MUTED' : 'LIVE';
        badgeEl.setAttribute('data-kind', info.isMuted ? 'muted' : 'live');
      }
      if (bodyEl) {
        const subText = info.isCrossThread
          ? 'Active in another thread - click to jump'
          : 'Active in current thread';
        bodyEl.innerHTML =
          '<button type="button" class="agy-mic-owner-row" data-action="jump-owner" data-cascade-id="' +
          escapeHtml(info.ownerCascadeId || '') +
          '">' +
          '<span class="agy-mic-owner-title">' +
          escapeHtml(info.ownerTitle) +
          '</span>' +
          '<span class="agy-mic-owner-sub">' +
          escapeHtml(subText) +
          '</span>' +
          '</button>' +
          '<div class="agy-mic-actions">' +
          '<button type="button" class="agy-mic-btn" data-action="toggle-mute" data-kind="' +
          (info.isMuted ? 'muted' : 'live') +
          '">' +
          (info.isMuted ? 'Unmute (Alt+M)' : 'Mute (Alt+M)') +
          '</button>' +
          '<button type="button" class="agy-mic-btn agy-mic-btn-stop" data-action="stop-voice">End Voice</button>' +
          '</div>';
      }

      const resolvedAnchor =
        anchorBtn && anchorBtn.isConnected
          ? anchorBtn
          : document.querySelector('button[data-testid="' + MIC_LIVE_PILL_TEST_ID + '"]');
      if (resolvedAnchor) {
        const rect = resolvedAnchor.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const topPx = Math.round(rect.bottom + 6);
          const popWidth = popover.offsetWidth || 300;
          const maxRight = Math.max(8, window.innerWidth - popWidth - 8);
          const rightPx = Math.max(8, Math.min(maxRight, Math.round(window.innerWidth - rect.right)));
          popover.style.top = topPx + 'px';
          popover.style.right = rightPx + 'px';
        }
        resolvedAnchor.setAttribute('aria-expanded', 'true');
      }
      popover.setAttribute('data-visible', 'true');
    }

    function createMicLivePill() {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('data-testid', MIC_LIVE_PILL_TEST_ID);
      btn.setAttribute('data-mic-state', 'live');
      btn.setAttribute('aria-expanded', 'false');
      btn.className =
        'inline-flex items-center gap-1.5 pl-2 pr-1 h-7 rounded-md transition-colors text-[12px] whitespace-nowrap cursor-pointer select-none outline-none shrink-0';
      btn.style.webkitAppRegion = 'no-drag';
      btn.innerHTML =
        '<span class="agy-mic-dot" aria-hidden="true"></span>' +
        '<span class="agy-mic-label leading-none">Mic Live</span>' +
        '<span role="button" tabindex="-1" class="agy-mic-stop" data-action="stop-voice" title="End voice session" aria-label="End voice session">\u00d7</span>';

      btn.addEventListener('mouseenter', () => {
        if (micLivePopoverHoverTimer) {
          clearTimeout(micLivePopoverHoverTimer);
          micLivePopoverHoverTimer = null;
        }
        renderMicLivePopover(btn);
      });
      btn.addEventListener('mouseleave', () => {
        if (!micLivePopoverPinnedOpen) {
          scheduleHideMicLivePopover();
        }
      });
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        const stopEl =
          e.target && typeof e.target.closest === 'function'
            ? e.target.closest('[data-action="stop-voice"]')
            : null;
        if (stopEl) {
          stopVoiceSession();
        } else {
          toggleVoiceMute();
        }
      });

      return btn;
    }

    function updateMicLivePillUI() {
      const info = inspectVoiceSessionState();
      if (!info.active) {
        const stalePills = document.querySelectorAll('button[data-testid="' + MIC_LIVE_PILL_TEST_ID + '"]');
        for (let i = 0; i < stalePills.length; i++) {
          stalePills[i].remove();
        }
        hideMicLivePopover();
        lastMicLiveSignature = '';
        const host = resolveTopBarPillHost();
        if (host && host.mode === 'menubar') {
          syncMenuBarPillMargins(host.container);
        }
        return;
      }

      const pills = document.querySelectorAll('button[data-testid="' + MIC_LIVE_PILL_TEST_ID + '"]');
      if (pills.length === 0) return;

      const micState = info.isMuted ? 'muted' : 'live';
      const labelText = info.isMuted ? 'Muted' : 'Mic Live';
      const sig = micState + '|' + (info.ownerCascadeId || '') + '|' + info.ownerTitle + '|' + (info.isCrossThread ? '1' : '0');
      const ariaLabel = info.isMuted
        ? 'Mic muted in ' + info.ownerTitle + ' - click or Alt+M to unmute'
        : 'Mic live in ' + info.ownerTitle + ' - click or Alt+M to mute';

      if (sig !== lastMicLiveSignature || pills[0].getAttribute('data-mic-state') !== micState) {
        lastMicLiveSignature = sig;
        for (let i = 0; i < pills.length; i++) {
          const pill = pills[i];
          pill.setAttribute('data-mic-state', micState);
          pill.setAttribute('aria-label', ariaLabel);
          pill.title = ariaLabel;
          const labelEl = pill.querySelector('.agy-mic-label');
          if (labelEl) {
            labelEl.textContent = labelText;
          }
        }
      }

      const openPopover = document.getElementById(MIC_LIVE_POPOVER_ID);
      if (openPopover && openPopover.getAttribute('data-visible') === 'true') {
        renderMicLivePopover(pills[0], info);
      }
    }

    /**
     * Mounts the conditional top-bar Mic Live guard pill strictly when a Voice Mode session is active,
     * placed leftmost before `activeThreadsPill` and `usageLimitPill`. Removes itself immediately
     * when the voice session ends.
     */
    function mountMicLivePill() {
      const info = inspectVoiceSessionState();
      if (!info.active) {
        const stalePills = document.querySelectorAll('button[data-testid="' + MIC_LIVE_PILL_TEST_ID + '"]');
        for (let i = 0; i < stalePills.length; i++) {
          stalePills[i].remove();
        }
        hideMicLivePopover();
        lastMicLiveSignature = '';
        const host = resolveTopBarPillHost();
        if (host && host.mode === 'menubar') {
          syncMenuBarPillMargins(host.container);
        }
        return;
      }

      const host = resolveTopBarPillHost();
      if (!host || !host.container) return;

      const { mode, container } = host;
      let pill =
        container.querySelector('button[data-testid="' + MIC_LIVE_PILL_TEST_ID + '"]') ||
        document.querySelector('button[data-testid="' + MIC_LIVE_PILL_TEST_ID + '"]');
      if (!pill) {
        pill = createMicLivePill();
      }

      if (mode === 'menubar') {
        const nextAnchor =
          container.querySelector('button[data-testid="' + ACTIVE_THREADS_PILL_TEST_ID + '"]') ||
          container.querySelector('button[data-testid="' + USAGE_PILL_TEST_ID + '"]');
        if (nextAnchor && nextAnchor.parentElement === container) {
          if (pill.parentElement !== container || pill.nextElementSibling !== nextAnchor) {
            container.insertBefore(pill, nextAnchor);
          }
        } else if (pill.parentElement !== container || container.lastElementChild !== pill) {
          container.appendChild(pill);
        }
        syncMenuBarPillMargins(container);
      } else {
        if (pill.style.marginLeft) pill.style.marginLeft = '';
        if (pill.style.marginRight) pill.style.marginRight = '';
        if (pill.parentElement !== container || container.firstElementChild !== pill) {
          container.insertBefore(pill, container.firstChild);
        }
      }

      const allPills = document.querySelectorAll('button[data-testid="' + MIC_LIVE_PILL_TEST_ID + '"]');
      for (let i = 0; i < allPills.length; i++) {
        if (allPills[i] !== pill) {
          allPills[i].remove();
        }
      }

      updateMicLivePillUI();
    }

    // Close pinned popovers when clicking outside or pressing Escape
    if (hasFeature('usageLimitPill')) {
      document.addEventListener('pointerdown', (e) => {
        if (!popoverPinnedOpen) return;
        const popover = document.getElementById(USAGE_POPOVER_ID);
        const pill = e.target && e.target.closest ? e.target.closest('[data-testid="' + USAGE_PILL_TEST_ID + '"]') : null;
        if (pill || (popover && popover.contains(e.target))) {
          return;
        }
        hideUsageLimitPopover();
      });
    }
    if (hasFeature('activeThreadsIndicator')) {
      document.addEventListener('pointerdown', (e) => {
        if (!activeThreadsPopoverPinnedOpen) return;
        const popover = document.getElementById(ACTIVE_THREADS_POPOVER_ID);
        const pill =
          e.target && e.target.closest
            ? e.target.closest('[data-testid="' + ACTIVE_THREADS_PILL_TEST_ID + '"]')
            : null;
        if (pill || (popover && popover.contains(e.target))) {
          return;
        }
        hideActiveThreadsPopover();
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          const popover = document.getElementById(ACTIVE_THREADS_POPOVER_ID);
          if (popover && popover.getAttribute('data-visible') === 'true') {
            hideActiveThreadsPopover();
          }
        }
      });
    }
    if (hasFeature('micLiveGuard')) {
      document.addEventListener('pointerdown', (e) => {
        if (!micLivePopoverPinnedOpen) return;
        const popover = document.getElementById(MIC_LIVE_POPOVER_ID);
        const pill =
          e.target && e.target.closest
            ? e.target.closest('[data-testid="' + MIC_LIVE_PILL_TEST_ID + '"]')
            : null;
        if (pill || (popover && popover.contains(e.target))) {
          return;
        }
        hideMicLivePopover();
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          const popover = document.getElementById(MIC_LIVE_POPOVER_ID);
          if (popover && popover.getAttribute('data-visible') === 'true') {
            hideMicLivePopover();
          }
        }
      });
      // `Alt+M` toggles Voice Mode mute without colliding with `Ctrl+Alt+M` sidebar collapse.
      window.addEventListener(
        'keydown',
        (e) => {
          if (
            e.altKey &&
            !e.ctrlKey &&
            !e.metaKey &&
            !e.shiftKey &&
            (e.code === 'KeyM' || String(e.key || '').toLowerCase() === 'm')
          ) {
            if (toggleVoiceMute()) {
              e.preventDefault();
              e.stopPropagation();
            }
          }
        },
        true
      );
    }
    if (hasFeature('recentThreadsInPopover')) {
      // `Alt+Q` jumps straight back to the previous conversation (or top unread/recent thread).
      window.addEventListener(
        'keydown',
        (e) => {
          if (
            e.altKey &&
            !e.ctrlKey &&
            !e.metaKey &&
            !e.shiftKey &&
            (e.code === 'KeyQ' || String(e.key || '').toLowerCase() === 'q')
          ) {
            ensureCoreContexts();
            trackVisitedConversation();
            const state =
              cachedReduxStore && typeof cachedReduxStore.getState === 'function'
                ? cachedReduxStore.getState()
                : null;
            const currentId =
              state && state.conversation && state.conversation.convoState && state.conversation.convoState.type === 'active'
                ? state.conversation.convoState.cascadeId
                : null;
            let targetId =
              previousCascadeId && previousCascadeId !== currentId ? previousCascadeId : null;
            if (!targetId) {
              const recent = collectRecentAndUnreadThreads(
                currentId ? new Set([currentId]) : new Set(),
                1
              );
              if (recent.length > 0) {
                targetId = recent[0].cascadeId;
              }
            }
            if (targetId) {
              e.preventDefault();
              e.stopPropagation();
              hideActiveThreadsPopover();
              navigateToConversation(targetId);
            }
          }
        },
        true
      );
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
     * Distinguishes Antigravity's primary Cascade conversation composer footer from the
     * secondary chat/feed/aux-pane `.agy-composer-footer` introduced in Antigravity 2.36.0
     * (`chat-composer-send-wrapper`, `aux-pane-floating-composer`, `feeds-view`) so Voice Agent
     * and Context Usage controls only mount inside genuine conversation composers.
     */
    function isPrimaryConversationComposerFooter(el) {
      if (!el || !el.classList || !el.classList.contains('agy-composer-footer')) return false;
      if (el.querySelector && el.querySelector('[data-testid="chat-composer-send-wrapper"]')) return false;
      if (el.closest && el.closest('[data-testid="aux-pane-floating-composer"], [data-testid="feeds-view"]')) return false;
      return true;
    }

    function queryPrimaryComposerFooters(root) {
      const scope = root && typeof root.querySelectorAll === 'function' ? root : document;
      const all = scope.querySelectorAll('.agy-composer-footer');
      const result = [];
      for (let i = 0; i < all.length; i++) {
        if (isPrimaryConversationComposerFooter(all[i])) {
          result.push(all[i]);
        }
      }
      return result;
    }

    /**
     * Walks up the React Fiber tree from a composer footer to locate `<S4.Provider value={Dd}>`
     * (`{ isOn: false, convId, start, stop }`) and invokes `.start()` directly when the input box
     * contains text (so `Suc` does not mount `[data-testid="voice-start-button"]`).
     */
    function tryStartVoiceViaFiber(scopeEl) {
      const footerEl =
        isPrimaryConversationComposerFooter(scopeEl)
          ? scopeEl
          : (scopeEl ? queryPrimaryComposerFooters(scopeEl)[0] : null) ||
            queryPrimaryComposerFooters(document)[0] ||
            null;
      if (!footerEl) return false;

      let curr = getReactFiber(footerEl);
      let depth = 0;
      while (curr && depth < 120) {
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
    let lastVoiceDockPosCheckTs = 0;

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
      lastVoiceDockPosCheckTs = Date.now();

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
      const startFiber = getReactFiber(footerEl);
      const now = Date.now();
      const cached = footerEl._agyCloudCache;
      if (cached && cached.fiber === startFiber && now - cached.ts < 2000) {
        return cached.value;
      }
      const cacheAndReturn = (val) => {
        footerEl._agyCloudCache = { fiber: startFiber, ts: now, value: Boolean(val) };
        return Boolean(val);
      };

      let curr = startFiber;
      let depth = 0;
      let foundCascadeId = null;
      while (curr && depth < 120) {
        const props = curr.memoizedProps;
        if (props && typeof props === 'object') {
          if (props.isCloudProject === true) {
            return cacheAndReturn(true);
          }
          if (
            props.conversationCapabilities &&
            typeof props.conversationCapabilities === 'object' &&
            props.conversationCapabilities.voice === false
          ) {
            return cacheAndReturn(true);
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
          return cacheAndReturn(true);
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
              return cacheAndReturn(true);
            }
          } catch {}
        }
      }
      return cacheAndReturn(false);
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
        '[data-testid="voice-live-pill"], [data-testid="voice-pill"], [data-testid="voice-start-button"], [data-testid="voice-end-button"], [data-testid="voice-call-end"]'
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
      const footers = queryPrimaryComposerFooters(document);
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
      const voiceDockEl = dockEndBtn.closest ? dockEndBtn.closest('[data-testid="voice-dock"]') : null;
      const needsDockReposition =
        !voiceDockEl ||
        voiceDockEl.getAttribute('data-agy-dock-drag-bound') !== 'true' ||
        !observedComposerBox ||
        !observedComposerBox.isConnected ||
        Date.now() - lastVoiceDockPosCheckTs >= 1000;
      if (needsDockReposition) {
        repositionVoiceDockAboveComposer(dockEndBtn);
      }
    }

    /**
     * Keeps newly finished conversations (and cloud/background-updated conversations whose
     * `lastUserInputTime` is missing or older than `lastModifiedTime`) at the top of the
     * sidebar `Idle` list instead of letting `xm(summary)` (`projectsSortBy === "last_user_prompt"`)
     * or `projectsConversationOrder` (`projectsSortBy === "custom"`) drop them down.
     */
    let hasSeededInitialConversationSnapshot = false;

    /**
     * Subscribes once to Antigravity's Redux store so both `activeThreadsIndicator` and
     * `keepFinishedAtTop` react immediately to conversation status transitions, even when
     * `keepFinishedAtTop` is disabled.
     */
    function ensureReduxStoreSubscribed() {
      if (
        !hasFeature('keepFinishedAtTop') &&
        !hasFeature('activeThreadsIndicator') &&
        !hasFeature('recentThreadsInPopover') &&
        !hasFeature('accurateThreadModelSync') &&
        !hasFeature('micLiveGuard')
      ) {
        return;
      }
      if (!cachedReduxStore || typeof cachedReduxStore.subscribe !== 'function' || reduxStoreSubscribed) {
        return;
      }
      reduxStoreSubscribed = true;
      try {
        cachedReduxStore.subscribe(() => {
          if (pendingReduxSyncScheduled) return;
          pendingReduxSyncScheduled = true;
          queueMicrotask(() => {
            pendingReduxSyncScheduled = false;
            if (hasFeature('recentThreadsInPopover')) {
              try { trackVisitedConversation(); } catch {}
            }
            if (hasFeature('keepFinishedAtTop') && !isSyncingConversationOrder) {
              try { syncFinishedConversationsToTop(); } catch {}
            }
            if (hasFeature('accurateThreadModelSync')) {
              try { syncAccurateThreadModels(); } catch {}
            }
            if (hasFeature('activeThreadsIndicator')) {
              try { updateActiveThreadsPillUI(); } catch {}
            }
            if (hasFeature('micLiveGuard')) {
              try { updateMicLivePillUI(); } catch {}
            }
          });
        });
      } catch {
        reduxStoreSubscribed = false;
      }
    }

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

      ensureReduxStoreSubscribed();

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
          'enable-context-usage-indicator': hasFeature('contextUsageIndicator'),
          'enable-compact-slash-command': true,
          'enable-resource-manager': true,
          'enable-conversation-navigator': true,
          'enable-conversation-navigator-chapter-titles': true,
          'enable-input-autocomplete': true,
          'markdown-table-v2': true,
          'enable-aux-pane-redesign': true,
          'enable-jetbox-terminal-v2': true,
          'enable-bottom-terminal-panel': true,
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
        if (hasFeature('contextUsageIndicator')) {
          if (current['enable-context-usage-indicator'] !== true) {
            current['enable-context-usage-indicator'] = true;
            changed = true;
          }
        } else if (window.localStorage.getItem(CONTEXT_INDICATOR_DISABLED_MIGRATION_KEY) !== 'true') {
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

    let lastGlobalCascadeConfig = null;
    const lastCascadeConfigByConvo = new Map();
    const lastCustomAgentSpecByConvo = new Map();
    const compactingConvoIds = new Set();
    const compactErrorByConvo = new Map();

    let trajStateSyncTimer = null;
    let lastTrajObserveTs = 0;
    let lastTrajObserveSize = -1;

    /**
     * Checks whether a model config ID represents an Orchestrator / Coordinator wrapper
     * (matching Antigravity 2.43.1 `tX`).
     */
    function isOrchestratorModelId(modelId) {
      return (
        typeof modelId === 'string' &&
        (modelId === 'gemini-pro-coordinator' ||
          modelId === 'gemini-pro-orchestrator' ||
          modelId.indexOf('gemini-pro-orchestrator-') === 0)
      );
    }

    /**
     * Gathers model config arrays from the remote location catalog (when `scope` is set)
     * plus the global and remote-override `userStatus` catalogs, deduped by reference.
     */
    function collectModelConfigPools(state, scope) {
      const scopeConfigs = [];
      const allConfigs = [];
      const seenAll = new Set();
      const pushUnique = (target, list, dedupSet) => {
        if (!Array.isArray(list)) return;
        for (let i = 0; i < list.length; i++) {
          const item = list[i];
          if (!item || typeof item !== 'object') continue;
          if (dedupSet) {
            if (dedupSet.has(item)) continue;
            dedupSet.add(item);
          }
          target.push(item);
        }
      };

      const locList =
        scope && state && state.locationModelConfigs && state.locationModelConfigs.byLocation && state.locationModelConfigs.byLocation[scope]
          ? state.locationModelConfigs.byLocation[scope].clientModelConfigs
          : null;
      const globalList =
        state && state.userStatus && state.userStatus.cascadeModelConfigData
          ? state.userStatus.cascadeModelConfigData.clientModelConfigs
          : null;
      const remoteOverrideList =
        state && state.userStatus && state.userStatus.remoteCascadeModelConfigOverride
          ? state.userStatus.remoteCascadeModelConfigOverride.clientModelConfigs
          : null;

      pushUnique(scopeConfigs, locList, null);
      pushUnique(allConfigs, locList, seenAll);
      pushUnique(allConfigs, globalList, seenAll);
      pushUnique(allConfigs, remoteOverrideList, seenAll);
      return { scopeConfigs, allConfigs };
    }

    function findModelConfigEntry(configs, modelVal, reqChoice, modelName) {
      if (!Array.isArray(configs) || configs.length === 0) return null;
      for (let i = 0; i < configs.length; i++) {
        const cfg = configs[i];
        const moa = cfg && cfg.modelOrAlias;
        const choice = moa && moa.choice;
        if (modelVal !== undefined && modelVal !== 0) {
          if (choice && choice.case === 'model' && choice.value === modelVal) return cfg;
        } else if (reqChoice && reqChoice.value !== undefined) {
          if (choice && choice.case === reqChoice.case && choice.value === reqChoice.value) return cfg;
        } else if (modelName && cfg.modelId === modelName) {
          return cfg;
        }
      }
      return null;
    }

    function compactModelDisplayLabel(label) {
      if (!label) return '';
      let s = String(label).trim();
      s = s.replace(/^Gemini\s+4\s+/i, '');
      s = s.replace(/^Gemini\s+/i, '');
      s = s.replace(/\s*\(thinking\)\s*/gi, ' ');
      s = s.replace(/\s*\(([^)]+)\)\s*/g, ' $1 ');
      s = s.replace(/\s+/g, ' ').trim();
      return s;
    }

    function normalizeModelCompareTokens(str) {
      if (!str) return [];
      let s = String(str).toLowerCase();
      s = s.replace(/\bextra\s+high\b/g, 'extra');
      s = s.replace(/\bxhigh\b/g, 'extra');
      s = s.replace(/[^a-z0-9]+/g, ' ');
      const raw = s.trim().split(/\s+/);
      const ignored = new Set(['gemini', '4', 'thinking', 'default', 'ran', 'orchestrator']);
      const out = [];
      for (let i = 0; i < raw.length; i++) {
        const tok = raw[i];
        if (!tok || ignored.has(tok)) continue;
        out.push(tok);
      }
      return out;
    }

    const MODEL_EFFORT_SUFFIX_RE = /-(none|low|medium|high|xhigh|max)(?:-effort)?$/;

    function getOrchestratorRoleSets(state, scope) {
      const locRoles =
        scope &&
        state &&
        state.locationModelConfigs &&
        state.locationModelConfigs.byLocation &&
        state.locationModelConfigs.byLocation[scope]
          ? state.locationModelConfigs.byLocation[scope].orchestratorModelRoles
          : null;
      const globalRoles =
        state && state.userStatus && state.userStatus.cascadeModelConfigData
          ? state.userStatus.cascadeModelConfigData.orchestratorModelRoles
          : null;
      const roles =
        locRoles && (Array.isArray(locRoles.orchestrators) || Array.isArray(locRoles.executors))
          ? locRoles
          : globalRoles;
      const orchestrators = new Set();
      const executors = new Set();
      if (roles && Array.isArray(roles.orchestrators)) {
        for (let i = 0; i < roles.orchestrators.length; i++) {
          if (typeof roles.orchestrators[i] === 'string') orchestrators.add(roles.orchestrators[i]);
        }
      }
      if (roles && Array.isArray(roles.executors)) {
        for (let i = 0; i < roles.executors.length; i++) {
          if (typeof roles.executors[i] === 'string') executors.add(roles.executors[i]);
        }
      }
      return { orchestrators, executors };
    }

    function getModelRoleClassification(cfg, roleSets) {
      if (!cfg) return { isPlanner: false, isExecutorOnly: false };
      if (isOrchestratorModelId(cfg.modelId)) {
        return { isPlanner: false, isExecutorOnly: false };
      }
      if (roleSets && (roleSets.orchestrators.size > 0 || roleSets.executors.size > 0)) {
        const baseId = typeof cfg.modelId === 'string' ? cfg.modelId.replace(MODEL_EFFORT_SUFFIX_RE, '') : '';
        const isPlanner = Boolean(baseId && roleSets.orchestrators.has(baseId));
        const isExecutorOnly = Boolean(baseId && roleSets.executors.has(baseId) && !isPlanner);
        return { isPlanner, isExecutorOnly };
      }
      const text = ((cfg.modelId || '') + ' ' + (cfg.label || '')).toLowerCase();
      const isExecutorOnly =
        /\b(helium|hydrogen|flash)\b/.test(text) && !/\b(neon|carbon|pro|opus|sonnet)\b/.test(text);
      return { isPlanner: !isExecutorOnly, isExecutorOnly };
    }

    /**
     * Reads the ground-truth last executed model and Orchestrator planner/executor metadata
     * for `conversationId` straight from `trajectorySlice.generatorMetadatasInSlice`.
     *
     * Antigravity 2.43.1's `hYd` ignores `plannerConfig.planExecuteConfig.executionModel` and
     * `Wbe` never dispatches `orchestratorModelPicked`, so remote Orchestrator threads can show
     * the local computer's default model/effort instead of what the remote machine actually ran.
     */
    function extractObservedModelForConvo(conversationId) {
      if (!conversationId || !cachedTrajectoriesContext) return null;
      let agentState = null;
      if (typeof cachedTrajectoriesContext.peek === 'function') {
        try {
          const prov = cachedTrajectoriesContext.peek(conversationId);
          if (prov && typeof prov.getState === 'function') {
            agentState = prov.getState();
          }
        } catch {}
      }
      if (!agentState && typeof cachedTrajectoriesContext.getAgentStates === 'function') {
        try {
          const map = cachedTrajectoriesContext.getAgentStates();
          const entry = map && typeof map.get === 'function' ? map.get(conversationId) : null;
          if (entry && entry.provider && typeof entry.provider.getState === 'function') {
            agentState = entry.provider.getState();
          }
        } catch {}
      }

      const slice = agentState && agentState.trajectorySlice;
      const genList = slice && Array.isArray(slice.generatorMetadatasInSlice) ? slice.generatorMetadatasInSlice : null;
      if (!genList || genList.length === 0) return null;

      let genMeta = genList[genList.length - 1];
      for (let i = genList.length - 1; i >= 0; i--) {
        const gItem = genList[i];
        const pc = gItem && gItem.plannerConfig;
        const chatVal = gItem && gItem.metadata && gItem.metadata.case === 'chatModel' && gItem.metadata.value
          ? gItem.metadata.value.model
          : undefined;
        if (
          (pc && pc.planModel !== undefined && pc.planModel !== 0) ||
          (pc && pc.requestedModel !== undefined) ||
          (pc && pc.modelName) ||
          (pc && pc.customModelInfoOverride) ||
          (chatVal !== undefined && chatVal !== 0)
        ) {
          genMeta = gItem;
          break;
        }
      }
      if (!genMeta) return null;

      const pc = genMeta.plannerConfig || {};
      let execModelVal =
        pc.planExecuteConfig && pc.planExecuteConfig.executionModel ? pc.planExecuteConfig.executionModel : 0;
      const execId = genMeta.executionId || '';
      if (!execModelVal && execId) {
        for (let i = genList.length - 1; i >= 0; i--) {
          const gItem = genList[i];
          if (!gItem || gItem.executionId !== execId) continue;
          const itemExec =
            gItem.plannerConfig &&
            gItem.plannerConfig.planExecuteConfig &&
            gItem.plannerConfig.planExecuteConfig.executionModel;
          if (itemExec && itemExec !== 0) {
            execModelVal = itemExec;
            break;
          }
        }
      }

      let executionStartStep;
      if (execId) {
        for (let i = 0; i < genList.length; i++) {
          const gItem = genList[i];
          if (gItem && gItem.executionId === execId && Array.isArray(gItem.stepIndices) && gItem.stepIndices.length > 0) {
            executionStartStep = gItem.stepIndices[0];
            break;
          }
        }
      } else if (Array.isArray(genMeta.stepIndices) && genMeta.stepIndices.length > 0) {
        executionStartStep = genMeta.stepIndices[0];
      }

      const state = cachedReduxStore && typeof cachedReduxStore.getState === 'function'
        ? cachedReduxStore.getState()
        : null;
      const ts = state && state.trajectorySummaries;
      const summary =
        (ts && ts.summaries && ts.summaries[conversationId]) ||
        (ts && ts.externalSummaries && ts.externalSummaries[conversationId]) ||
        null;
      const ms = state && state.modelSelection;
      const scope =
        extractRcLocationId(conversationId) ||
        (ms && ms.byConversation && ms.byConversation[conversationId] && ms.byConversation[conversationId].scope) ||
        undefined;

      const { scopeConfigs, allConfigs } = collectModelConfigPools(state, scope);
      const roleSets = getOrchestratorRoleSets(state, scope);
      const lookupCfg = (modelVal, rChoice, mName) =>
        findModelConfigEntry(scopeConfigs, modelVal, rChoice, mName) ||
        findModelConfigEntry(allConfigs, modelVal, rChoice, mName);

      const chatModelVal =
        genMeta.metadata && genMeta.metadata.case === 'chatModel' && genMeta.metadata.value && genMeta.metadata.value.model
          ? genMeta.metadata.value.model
          : undefined;
      let planModelVal = pc.planModel !== undefined && pc.planModel !== 0 ? pc.planModel : chatModelVal;
      const reqChoice = pc.requestedModel && pc.requestedModel.choice ? pc.requestedModel.choice : null;

      let planCfg = lookupCfg(planModelVal, reqChoice, pc.modelName);
      let execCfg = execModelVal ? lookupCfg(execModelVal, null, null) : null;

      const isOrchestrator = Boolean(
        (execModelVal && execModelVal !== 0) ||
          (summary && summary.annotations && summary.annotations.planExecute === true) ||
          (planCfg && isOrchestratorModelId(planCfg.modelId))
      );

      // In Orchestrator turns the newest generatorMetadata (`startIndex: -1`) often comes from
      // the executor phase (e.g. Gemini Helium High), NOT the planner (e.g. Gemini Neon Medium/High).
      // Move executor-only models into `execModelVal` and scan backwards for the actual planner.
      if (isOrchestrator) {
        const planRole = planCfg ? getModelRoleClassification(planCfg, roleSets) : null;
        if (planRole && planRole.isExecutorOnly) {
          if (!execModelVal) {
            execModelVal = planModelVal;
            execCfg = planCfg;
          }
          planModelVal = undefined;
          planCfg = null;
        }

        if (!planCfg || isOrchestratorModelId(planCfg.modelId)) {
          // 1. Scan generatorMetadatasInSlice backwards for a planner entry.
          for (let i = genList.length - 1; i >= 0; i--) {
            const gItem = genList[i];
            const gpc = gItem && gItem.plannerConfig;
            const gChat =
              gItem && gItem.metadata && gItem.metadata.case === 'chatModel' && gItem.metadata.value
                ? gItem.metadata.value.model
                : undefined;
            const gVal = gpc && gpc.planModel !== undefined && gpc.planModel !== 0 ? gpc.planModel : gChat;
            if (!gVal || gVal === 0) continue;
            const gCfg = lookupCfg(gVal, null, gpc && gpc.modelName);
            const gRole = gCfg ? getModelRoleClassification(gCfg, roleSets) : null;
            if (gRole && gRole.isPlanner) {
              planModelVal = gVal;
              planCfg = gCfg;
              break;
            }
            if (!execModelVal && gRole && gRole.isExecutorOnly) {
              execModelVal = gVal;
              execCfg = gCfg;
            }
          }
        }

        if (!planCfg || isOrchestratorModelId(planCfg.modelId)) {
          // 2. Scan recent stepsInSlice (last ~50 steps) backwards by step.metadata.generatorModel,
          // stopping after passing 2 userInput boundaries so we stay on the recent turn.
          const steps = slice && Array.isArray(slice.stepsInSlice) ? slice.stepsInSlice : null;
          if (steps && steps.length > 0) {
            let userInputsPassed = 0;
            for (let i = steps.length - 1; i >= 0; i--) {
              const st = steps[i];
              if (!st) continue;
              if (st.step && st.step.case === 'userInput') {
                userInputsPassed++;
                if (userInputsPassed >= 2) break;
                continue;
              }
              const stepModelVal = st.metadata && st.metadata.generatorModel;
              if (!stepModelVal || stepModelVal === 0) continue;
              const sCfg = lookupCfg(stepModelVal, null, null);
              if (!sCfg) continue;
              const sRole = getModelRoleClassification(sCfg, roleSets);
              if (sRole.isPlanner) {
                planModelVal = stepModelVal;
                planCfg = sCfg;
                break;
              }
              if (!execModelVal && sRole.isExecutorOnly) {
                execModelVal = stepModelVal;
                execCfg = sCfg;
              }
            }
          }
        }

        // If we still only saw the Orchestrator placeholder (e.g. >50 steps deep into execution),
        // never fabricate an executor model as the planner.
        if (planCfg && isOrchestratorModelId(planCfg.modelId)) {
          planModelVal = undefined;
          planCfg = null;
        }
      }

      const customOv = pc.customModelInfoOverride;
      const planModelLabel = isOrchestrator
        ? (planCfg && planCfg.label) || ''
        : (planCfg && planCfg.label) ||
          (customOv && (customOv.displayName || customOv.chatModelName)) ||
          pc.modelName ||
          (planModelVal ? 'Model #' + planModelVal : '');
      const executionModelLabel =
        (execCfg && execCfg.label) || (execModelVal ? 'Model #' + execModelVal : '');

      if (!isOrchestrator && !planModelLabel) return null;

      const planIsOrchPlaceholder = Boolean(planCfg && isOrchestratorModelId(planCfg.modelId));
      const shortLabel = isOrchestrator
        ? planModelLabel && !planIsOrchPlaceholder
          ? 'Orchestrator \u00b7 ' + compactModelDisplayLabel(planModelLabel)
          : 'Orchestrator'
        : compactModelDisplayLabel(planModelLabel);

      let detailTooltip = planModelLabel;
      if (isOrchestrator) {
        if (planModelLabel && !planIsOrchPlaceholder) {
          detailTooltip =
            'Orchestrator (Planner: ' +
            planModelLabel +
            (executionModelLabel ? ', Executor: ' + executionModelLabel : '') +
            ')';
        } else {
          detailTooltip =
            'Orchestrator' + (executionModelLabel ? ' (Executor: ' + executionModelLabel + ')' : '');
        }
      }

      const turnKey = String(
        execId || slice.totalGeneratorMetadataLength || genList.length
      );
      const result = {
        isOrchestrator,
        planModelValue: planModelVal || 0,
        planModelLabel,
        planIsOrchPlaceholder,
        executionModelValue: execModelVal || 0,
        executionModelLabel,
        shortLabel,
        detailTooltip,
        turnKey,
        executionStartStep
      };
      observedThreadModelByConvo.set(conversationId, result);
      return result;
    }

    /**
     * Dispatches `modelSelection/trajectoryModelObserved` and (for Orchestrator threads)
     * `modelSelection/orchestratorModelPicked` so Antigravity's native bottom-bar model selector
     * reflects the remote/local turn's true model and planner instead of falling back to defaults.
     * Never overrides an explicit pending manual pick (`trajectorySync[id].pick`).
     */
    function syncReduxModelSelectionForConvo(conversationId, observed) {
      if (!conversationId || !observed) return;
      if (
        !cachedReduxStore ||
        typeof cachedReduxStore.getState !== 'function' ||
        typeof cachedReduxStore.dispatch !== 'function'
      ) {
        return;
      }
      const state = cachedReduxStore.getState();
      const ms = state && state.modelSelection;
      if (!ms) return;
      if (ms.trajectorySync && ms.trajectorySync[conversationId] && ms.trajectorySync[conversationId].pick) {
        return;
      }

      const scope =
        extractRcLocationId(conversationId) ||
        (ms.byConversation && ms.byConversation[conversationId] && ms.byConversation[conversationId].scope) ||
        undefined;
      const syncKey =
        observed.turnKey +
        '|' +
        (observed.isOrchestrator ? 'orch' : 'std') +
        '|' +
        (observed.planModelValue || '') +
        '|' +
        (scope || 'local');
      if (lastSyncedModelTurnByConvo.get(conversationId) === syncKey) return;

      const { scopeConfigs, allConfigs } = collectModelConfigPools(state, scope);
      const targetCatalog = scope ? scopeConfigs : allConfigs;
      if (targetCatalog.length === 0) return;

      if (observed.isOrchestrator) {
        let orchCfg = null;
        for (let i = 0; i < targetCatalog.length; i++) {
          const c = targetCatalog[i];
          if (c && isOrchestratorModelId(c.modelId) && !c.disabled) {
            orchCfg = c;
            break;
          }
        }
        if (!orchCfg) {
          for (let i = 0; i < targetCatalog.length; i++) {
            const c = targetCatalog[i];
            if (c && isOrchestratorModelId(c.modelId)) {
              orchCfg = c;
              break;
            }
          }
        }

        const orchVal =
          orchCfg && orchCfg.modelOrAlias && orchCfg.modelOrAlias.choice && orchCfg.modelOrAlias.choice.case === 'model'
            ? orchCfg.modelOrAlias.choice.value
            : 0;
        if (orchCfg && orchVal) {
          const curModel =
            ms.byConversation && ms.byConversation[conversationId] ? ms.byConversation[conversationId].model : undefined;
          if (curModel !== orchVal) {
            try {
              cachedReduxStore.dispatch({
                type: 'modelSelection/trajectoryModelObserved',
                payload: {
                  conversationId,
                  turnKey: observed.turnKey,
                  label: orchCfg.label,
                  model: orchVal,
                  ...(observed.executionStartStep !== undefined ? { executionStartStep: observed.executionStartStep } : {}),
                  queuedMessageIds: [],
                  ...(scope ? { scope } : {}),
                  scopeResolved: true
                }
              });
            } catch {}
          }
        }

        if (observed.planModelValue && (!orchVal || observed.planModelValue !== orchVal)) {
          const curOrch =
            ms.orchestratorByConversation ? ms.orchestratorByConversation[conversationId] : undefined;
          if (curOrch !== observed.planModelValue) {
            try {
              cachedReduxStore.dispatch({
                type: 'modelSelection/orchestratorModelPicked',
                payload: {
                  conversationId,
                  model: observed.planModelValue
                }
              });
            } catch {}
          }
        }
        lastSyncedModelTurnByConvo.set(conversationId, syncKey);
        return;
      }

      if (observed.planModelValue) {
        const stdCfg = findModelConfigEntry(targetCatalog, observed.planModelValue, null, null);
        if (stdCfg) {
          const curModel =
            ms.byConversation && ms.byConversation[conversationId] ? ms.byConversation[conversationId].model : undefined;
          if (curModel !== observed.planModelValue) {
            try {
              cachedReduxStore.dispatch({
                type: 'modelSelection/trajectoryModelObserved',
                payload: {
                  conversationId,
                  turnKey: observed.turnKey,
                  label: stdCfg.label,
                  model: observed.planModelValue,
                  ...(observed.executionStartStep !== undefined ? { executionStartStep: observed.executionStartStep } : {}),
                  queuedMessageIds: [],
                  ...(scope ? { scope } : {}),
                  scopeResolved: true
                }
              });
            } catch {}
          }
          lastSyncedModelTurnByConvo.set(conversationId, syncKey);
        }
      }
    }

    function doesSelectorMatchObserved(triggerEl, observed) {
      if (!triggerEl || !observed) return false;
      const rawSel = (
        (triggerEl.getAttribute('data-model-label') || '') +
        ' ' +
        (triggerEl.textContent || '')
      ).trim();
      const selHasOrch = /\borchestrator\b/i.test(rawSel);
      const selTokens = normalizeModelCompareTokens(rawSel);
      const selTokenSet = new Set(selTokens);

      if (observed.isOrchestrator) {
        if (!selHasOrch) return false;
        if (!observed.planModelLabel || observed.planIsOrchPlaceholder) return true;
        const planTokens = normalizeModelCompareTokens(observed.planModelLabel);
        for (let i = 0; i < planTokens.length; i++) {
          if (!selTokenSet.has(planTokens[i])) return false;
        }
        return true;
      }

      if (selHasOrch) return false;
      const planTokens = normalizeModelCompareTokens(observed.planModelLabel);
      const planTokenSet = new Set(planTokens);
      for (let i = 0; i < planTokens.length; i++) {
        if (!selTokenSet.has(planTokens[i])) return false;
      }
      const effortTokens = ['low', 'medium', 'high', 'extra', 'max'];
      for (let i = 0; i < effortTokens.length; i++) {
        const ef = effortTokens[i];
        if (selTokenSet.has(ef) && !planTokenSet.has(ef)) return false;
      }
      return true;
    }

    function upsertActualModelBadge(triggerEl, existingBadge, stateName, text, title) {
      if (!triggerEl || !triggerEl.parentElement) return;
      // Antigravity wraps `model-selector-trigger` inside a block `<div class="min-w-0">`
      // inside the horizontal composer flex row. Insert after that wrapper so the badge
      // sits inline beside the dropdown instead of wrapping underneath it.
      let anchor = triggerEl;
      const parent = triggerEl.parentElement;
      if (parent && parent.parentElement && parent.tagName === 'DIV') {
        let pDisp = '';
        try { pDisp = getComputedStyle(parent).display || ''; } catch {}
        if (pDisp !== 'flex' && pDisp !== 'inline-flex') {
          anchor = parent;
        }
      }
      const host = anchor.parentElement;
      if (!host) return;
      let badge = existingBadge;
      if (!badge) {
        badge = document.createElement('span');
        badge.setAttribute('data-testid', ACTUAL_MODEL_BADGE_TEST_ID);
      }
      if (badge.getAttribute('data-state') !== stateName) {
        badge.setAttribute('data-state', stateName);
      }
      if (badge.textContent !== text) {
        badge.textContent = text;
      }
      if (badge.title !== title) {
        badge.title = title;
      }
      if (badge.parentElement !== host || anchor.nextElementSibling !== badge) {
        host.insertBefore(badge, anchor.nextSibling);
      }
    }

    /**
     * Synchronizes Redux model selection and mounts a verified/mismatch/syncing chip beside
     * `[data-testid="model-selector-trigger"]` so remote/cloud Orchestrator threads never silently
     * display a local PC default model.
     */
    function syncAccurateThreadModels() {
      ensureCoreContexts();
      if (cachedTrajectoriesContext) {
        observeTrajectoryStateUpdates(cachedTrajectoriesContext);
      }
      const footers = queryPrimaryComposerFooters();
      if (!footers || footers.length === 0) return;

      const locCtx = getConversationLocationsContext();
      const state = cachedReduxStore && typeof cachedReduxStore.getState === 'function'
        ? cachedReduxStore.getState()
        : null;
      const ts = state && state.trajectorySummaries;

      for (let i = 0; i < footers.length; i++) {
        const footer = footers[i];
        const footerInfo = getFooterConversationInfo(footer);
        const triggerEl = footer.querySelector('[data-testid="model-selector-trigger"]');
        const existingBadge = footer.querySelector('[data-testid="' + ACTUAL_MODEL_BADGE_TEST_ID + '"]');
        const conversationId = footerInfo && footerInfo.conversationId;

        if (!triggerEl || !conversationId) {
          if (existingBadge) existingBadge.remove();
          continue;
        }

        const summary =
          (ts && ts.summaries && ts.summaries[conversationId]) ||
          (ts && ts.externalSummaries && ts.externalSummaries[conversationId]) ||
          null;
        const projectId =
          summary && summary.trajectoryMetadata ? summary.trajectoryMetadata.projectId : undefined;
        const device = resolveThreadDevice(conversationId, summary, projectId, locCtx);
        const isRemoteOrCloud = device.deviceKind === 'remote' || device.deviceKind === 'cloud';

        // Scope badge and Redux model overrides strictly to remote and cloud device chats
        // so local `This computer` chats stay untouched.
        if (!isRemoteOrCloud) {
          if (existingBadge) existingBadge.remove();
          continue;
        }

        const observed = extractObservedModelForConvo(conversationId);
        if (observed) {
          syncReduxModelSelectionForConvo(conversationId, observed);
          const matches = doesSelectorMatchObserved(triggerEl, observed);
          if (!matches) {
            const shownLabel = (
              triggerEl.getAttribute('data-model-label') ||
              triggerEl.textContent ||
              ''
            ).trim();
            upsertActualModelBadge(
              triggerEl,
              existingBadge,
              'mismatch',
              'Ran: ' + observed.shortLabel,
              'Last turn actually ran on ' +
                observed.detailTooltip +
                '. Selector currently shows: ' +
                shownLabel
            );
          } else if (isRemoteOrCloud) {
            upsertActualModelBadge(
              triggerEl,
              existingBadge,
              'verified',
              'Verified',
              'Verified from remote turn metadata: ' + observed.detailTooltip
            );
          } else if (existingBadge) {
            existingBadge.remove();
          }
        } else if (isRemoteOrCloud) {
          upsertActualModelBadge(
            triggerEl,
            existingBadge,
            'syncing',
            'Model syncing...',
            'Waiting for remote turn metadata. The selector shows a local default until turn data arrives.'
          );
        } else if (existingBadge) {
          existingBadge.remove();
        }
      }
    }

    /**
     * Observes `provider.setState` on loaded conversation providers only when the optional
     * context indicator flag is manually turned on, without ever modifying `maxContextTokens`.
     */
    function observeTrajectoryStateUpdates(trajectoriesCtx) {
      const ctx = trajectoriesCtx || cachedTrajectoriesContext;
      if (!ctx || typeof ctx.getAgentStates !== 'function') return;
      cachedTrajectoriesContext = ctx;
      if (!isContextUsageIndicatorEnabled() && !hasFeature('accurateThreadModelSync')) return;

      let statesMap = null;
      try {
        statesMap = ctx.getAgentStates();
      } catch {}
      if (!statesMap || typeof statesMap.entries !== 'function') return;

      const now = Date.now();
      if (
        typeof statesMap.size === 'number' &&
        statesMap.size === lastTrajObserveSize &&
        now - lastTrajObserveTs < 2000
      ) {
        return;
      }
      lastTrajObserveTs = now;
      if (typeof statesMap.size === 'number') {
        lastTrajObserveSize = statesMap.size;
      }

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
            if ((isContextUsageIndicatorEnabled() || hasFeature('accurateThreadModelSync')) && trajStateSyncTimer === null) {
              const delay = activeCustomContextPopover ? 16 : 250;
              trajStateSyncTimer = setTimeout(() => {
                trajStateSyncTimer = null;
                requestAnimationFrame(() => {
                  if (hasFeature('accurateThreadModelSync')) {
                    try { syncAccurateThreadModels(); } catch {}
                  }
                  if (isContextUsageIndicatorEnabled()) {
                    syncCustomContextUsageIndicators();
                    customizeContextUsagePanel();
                  }
                  const openAtPop = document.getElementById(ACTIVE_THREADS_POPOVER_ID);
                  if (openAtPop && openAtPop.getAttribute('data-visible') === 'true') {
                    try { updateActiveThreadsPillUI(); } catch {}
                  }
                });
              }, delay);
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
            if (raw === isContextUsageIndicatorEnabled._lastRaw) {
              flagEnabled = Boolean(isContextUsageIndicatorEnabled._lastFlag);
            } else {
              const parsed = JSON.parse(raw);
              flagEnabled = Boolean(
                parsed && typeof parsed === 'object' && parsed['enable-context-usage-indicator'] === true
              );
              isContextUsageIndicatorEnabled._lastRaw = raw;
              isContextUsageIndicatorEnabled._lastFlag = flagEnabled;
            }
          }
        }
      } catch {}
      try {
        if (!cachedServices) ensureCoreContexts();
        const storageSvc = cachedServices && cachedServices.core && cachedServices.core.storageService;
        if (!flagEnabled && storageSvc && typeof storageSvc.get === 'function') {
          const rawSvcFlags = storageSvc.get('jetski.developer.customFlagOverrides');
          if (rawSvcFlags) {
            const parsedSvc =
              typeof rawSvcFlags === 'string' ? JSON.parse(rawSvcFlags) : rawSvcFlags;
            if (
              parsedSvc &&
              typeof parsedSvc === 'object' &&
              parsedSvc['enable-context-usage-indicator'] === true
            ) {
              flagEnabled = true;
            }
          }
        }
        if (!flagEnabled) {
          return false;
        }
        if (storageSvc && typeof storageSvc.get === 'function') {
          const val = storageSvc.get('contextUsageIndicatorEnabled');
          if (val === 'false' || val === false) {
            return false;
          }
        }
      } catch {}
      return flagEnabled;
    }

    function getFooterConversationInfo(footerEl) {
      const info = {
        conversationId: null,
        isRunning: false,
        cascadeConfig: null,
        customAgentSpec: null
      };
      if (!footerEl) return info;

      const forceFresh = arguments[1] === true;
      const startFiber = getReactFiber(footerEl);
      const now = Date.now();
      if (
        !forceFresh &&
        cachedTrajectoriesContext &&
        footerEl._agyFooterInfoCache &&
        footerEl._agyFooterInfoCache.fiber === startFiber &&
        now - footerEl._agyFooterInfoCache.ts < 750
      ) {
        return footerEl._agyFooterInfoCache.info;
      }

      let curr = startFiber;
      let depth = 0;
      while (curr && depth < 250) {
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
        if (!info.cascadeConfig) {
          const hookedCfg = harvestCascadeConfigFromFiberHooks(curr);
          if (hookedCfg) {
            info.cascadeConfig = hookedCfg.cascadeConfig;
            info.customAgentSpec = hookedCfg.customAgentSpec;
          }
        }
        if (
          info.conversationId &&
          info.cascadeConfig &&
          cachedTrajectoriesContext &&
          cachedOptimisticTrajectory
        ) {
          break;
        }
        curr = curr.return;
        depth++;
      }
      if (!cachedTrajectoriesContext) {
        ensureCoreContexts();
      }
      if (info.conversationId) {
        footerEl._agyFooterInfoCache = { fiber: startFiber, ts: now, info };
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
      const stepsLen =
        state && state.trajectorySlice && Array.isArray(state.trajectorySlice.stepsInSlice)
          ? state.trajectorySlice.stepsInSlice.length
          : 0;
      const compLen =
        state && Array.isArray(state.compactedAtStepIndices) ? state.compactedAtStepIndices.length : 0;
      if (
        entry._agyCwCache &&
        entry._agyCwCache.state === state &&
        entry._agyCwCache.usage === usage &&
        entry._agyCwCache.stepsLen === stepsLen &&
        entry._agyCwCache.compLen === compLen
      ) {
        return entry._agyCwCache.result;
      }

      const maxTokens = (usage && Number(usage.maxContextTokens)) || 256000;
      if (maxTokens <= 0) {
        return null;
      }

      const usedTokens = Math.max(0, Number(usage && usage.estimatedTokensUsed) || 0);
      if (usedTokens === 0) {
        const zeroResult = {
          usedTokens: 0,
          maxTokens,
          usedFraction: 0,
          instructionTokens: 0,
          conversationTokens: 0,
          freeTokens: maxTokens,
          compactedSinceLastCall: false
        };
        entry._agyCwCache = { state, usage, stepsLen, compLen, result: zeroResult };
        return zeroResult;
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

      const result = {
        usedTokens,
        maxTokens,
        usedFraction,
        instructionTokens,
        conversationTokens,
        freeTokens,
        compactedSinceLastCall
      };
      entry._agyCwCache = { state, usage, stepsLen, compLen, result };
      return result;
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
      const footerInfo = getFooterConversationInfo(footerEl, true);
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
     * Extracts the percentage label (`42%` or `~42%` after compaction) from Antigravity 2.38.0+'s
     * native `[data-testid="context-usage-indicator"]` `aria-label`.
     */
    function parseNativeContextPercentLabel(ariaLabel) {
      if (!ariaLabel || typeof ariaLabel !== 'string') return '';
      const match = ariaLabel.match(/(\d+)\s*%/);
      if (!match) return '';
      const isCompacted = /\bcompacted\b|\babout\b/i.test(ariaLabel);
      return (isCompacted ? '~' : '') + match[1] + '%';
    }

    /**
     * Enhances Antigravity 2.38.0+'s native icon-only `[data-testid="context-usage-indicator"]` ring
     * button by appending a live tabular-nums percentage label (`42%` / `~42%`) driven directly by
     * Antigravity's own `aria-label` so numbers stay exact with zero duplicate buttons.
     */
    function syncNativeContextIndicatorLabel(nativeBtn) {
      if (!nativeBtn) return;
      const updateLabel = () => {
        const targetLabel = parseNativeContextPercentLabel(nativeBtn.getAttribute('aria-label'));
        let labelSpan = nativeBtn.querySelector('span[data-agy-cw-native-label="true"]');
        if (!targetLabel) {
          if (labelSpan) labelSpan.remove();
          return;
        }
        if (!labelSpan) {
          labelSpan = document.createElement('span');
          labelSpan.setAttribute('data-agy-cw-native-label', 'true');
          nativeBtn.appendChild(labelSpan);
        }
        if (labelSpan.textContent !== targetLabel) {
          labelSpan.textContent = targetLabel;
        }
      };

      updateLabel();

      if (!nativeBtn._agyCwAriaObs && typeof MutationObserver === 'function') {
        const ariaObs = new MutationObserver(updateLabel);
        ariaObs.observe(nativeBtn, {
          attributes: true,
          attributeFilter: ['aria-label']
        });
        nativeBtn._agyCwAriaObs = ariaObs;
      }
    }

    /**
     * Enhances Antigravity 2.38.0+'s native `[data-testid="context-usage-indicator"]` ring with a live
     * percentage number, or mounts our custom `[data-testid="context-usage-indicator"]` fallback inside
     * `.agy-composer-footer` on older builds where the native indicator is absent.
     */
    function syncCustomContextUsageIndicators() {
      const enabled = isContextUsageIndicatorEnabled();
      const footers = queryPrimaryComposerFooters(document);

      for (let i = 0; i < footers.length; i++) {
        const footer = footers[i];
        const nativeIndicator = footer.querySelector(
          '[data-testid="context-usage-indicator"]:not([' + CUSTOM_CONTEXT_INDICATOR_ATTR + '="true"])'
        );
        const existingCustom = footer.querySelector(
          'button[' + CUSTOM_CONTEXT_INDICATOR_ATTR + '="true"]'
        );

        if (nativeIndicator) {
          if (existingCustom) {
            if (activeCustomContextTriggerBtn === existingCustom) {
              closeCustomContextUsagePopover();
            }
            existingCustom.remove();
          }
          syncNativeContextIndicatorLabel(nativeIndicator);
          continue;
        }

        if (!enabled) {
          if (existingCustom) {
            if (activeCustomContextTriggerBtn === existingCustom) {
              closeCustomContextUsagePopover();
            }
            existingCustom.remove();
          }
          continue;
        }

        const footerInfo = getFooterConversationInfo(footer);
        if (cachedTrajectoriesContext) {
          observeTrajectoryStateUpdates(cachedTrajectoriesContext);
        }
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

        const rightTarget = findComposerRightActionTarget(footer);
        const rightToolbar = rightTarget.actionGroup;
        if (!rightToolbar) continue;

        const rawLeadingAnchor = rightToolbar.querySelector(
          '[data-tooltip-id="input-send-button-record-tooltip"], [data-testid="agy-voice-switch-here-button"], [data-testid="voice-input-button"], [data-testid="voice-agent-button"], [data-testid="voice-pill"], [data-testid*="voice"]'
        );
        let leadingAnchor = rawLeadingAnchor;
        while (leadingAnchor && leadingAnchor.parentElement && leadingAnchor.parentElement !== rightToolbar) {
          leadingAnchor = leadingAnchor.parentElement;
        }
        const anchorBefore =
          (leadingAnchor && leadingAnchor.parentElement === rightToolbar
            ? leadingAnchor
            : null) ||
          rightTarget.anchorControl ||
          rightToolbar.lastElementChild;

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

          if (anchorBefore) {
            rightToolbar.insertBefore(btn, anchorBefore);
          } else {
            rightToolbar.appendChild(btn);
          }
        } else {
          if (anchorBefore && anchorBefore !== btn && btn.nextElementSibling !== anchorBefore) {
            rightToolbar.insertBefore(btn, anchorBefore);
          } else if (!anchorBefore && btn.parentElement !== rightToolbar) {
            rightToolbar.appendChild(btn);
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

    // Antigravity 2.39.0 opt-in FeatureManager rules mapped declaratively so each mod toggle
    // can unlock runtime-gated features even when Mendel or developer customFlagOverrides are off.
    const NATIVE_OPT_IN_RULES = [
      {
        featureKey: 'sidebarInboxMode',
        customFlags: ['enable-sidebar-redesign', 'enable-sidebar-inbox-mode', 'enable-sidebar-inbox-mode-default'],
        configTargets: {
          sidebarRedesign: { enabled: true },
          sidebarInboxMode: { enabled: true },
          sidebarInboxModeDefault: { enabled: true }
        }
      },
      {
        featureKey: 'imageGenDelight',
        customFlags: ['enable-image-gen-delight'],
        configTargets: {
          imageGenDelight: { enabled: true }
        }
      },
      {
        featureKey: 'enhancedFileViewer',
        customFlags: ['enable-enhanced-file-viewer'],
        configTargets: {
          enhancedFileViewer: { enabled: true }
        },
        invalidateKeys: ['fileTokenization']
      },
      {
        featureKey: 'dictationRework',
        customFlags: ['enable-dictation-rework'],
        configTargets: {
          dictationRework: { enabled: true }
        },
        settingsTargets: {
          dictationLanguages: { visible: true }
        }
      },
      {
        featureKey: 'browserChromeCookieImport',
        customFlags: [
          'enable-browser-chrome-cookie-import',
          'enable-browser-site-data-controls',
          'enable-hub-builtin-browser'
        ],
        configTargets: {
          browserChromeCookieImport: { enabled: true },
          browserSiteDataControls: { enabled: true }
        },
        invalidateKeys: ['browserAuxPane']
      },
      {
        featureKey: 'moveConversationToProject',
        customFlags: ['enable-move-conversation-to-project'],
        configTargets: {
          moveConversationToProject: { enabled: true }
        }
      }
    ];

    function inspectFeatureProviderFiber(fiber) {
      const props = fiber && fiber.memoizedProps;
      if (!props || typeof props !== 'object') return;
      if (
        props.value &&
        typeof props.value === 'object' &&
        typeof props.value.get === 'function' &&
        props.value.runtimeEnvironment &&
        props.value.config &&
        typeof props.value.config === 'object' &&
        props.value.getCache &&
        typeof props.value.getCache.delete === 'function'
      ) {
        cachedFeatureManager = props.value;
      }
      if ('featureManagerV2' in props && 'userCohort' in props) {
        cachedFeatureProviderFiber = fiber;
      }
    }

    function captureFeatureManagerFromDom() {
      const candidates = [];
      const matched = document.querySelectorAll(
        '[data-testid="app-logo-menu-trigger"], [data-testid="sidebar-toggle"], [data-testid="sidebar-search-button"], main, aside'
      );
      for (let i = 0; i < matched.length; i++) {
        candidates.push(matched[i]);
      }
      if (document.body && document.body.firstElementChild) {
        candidates.push(document.body.firstElementChild);
      }
      for (const anchor of candidates) {
        let fiber = getReactFiber(anchor);
        let depth = 0;
        while (fiber && depth < 160) {
          inspectFeatureProviderFiber(fiber);
          if (cachedFeatureManager && cachedFeatureProviderFiber) {
            return;
          }
          fiber = fiber.return;
          depth++;
        }
      }
    }

    function injectCustomFlags(env, flags) {
      if (!env || typeof env !== 'object' || !flags.length) return false;
      if (!Array.isArray(env.customFlags)) {
        env.customFlags = flags.slice();
        return true;
      }
      let added = false;
      for (const flag of flags) {
        if (!env.customFlags.includes(flag)) {
          env.customFlags.push(flag);
          added = true;
        }
      }
      return added;
    }

    function stripCustomFlagGating(entry, activeFlagSet) {
      if (!entry || typeof entry !== 'object') return false;
      let stripped = false;
      for (const listKey of ['applyAll', 'applyFirst', 'important']) {
        const list = entry[listKey];
        if (!Array.isArray(list)) continue;
        for (const rule of list) {
          const rg = rule && rule.runtimeGating;
          if (rg && typeof rg.customFlag === 'string' && activeFlagSet.has(rg.customFlag)) {
            // Clearing only customFlag preserves host/cohort constraints and lazy getters.
            delete rg.customFlag;
            stripped = true;
          }
        }
      }
      return stripped;
    }

    function patchFeatureConfigEntry(container, key, patchObj, activeFlagSet) {
      if (!container || typeof container !== 'object') return false;
      const entry = container[key];
      if (!entry || typeof entry !== 'object') return false;
      let mutated = stripCustomFlagGating(entry, activeFlagSet);
      if (patchObj && typeof patchObj === 'object') {
        const desc = Object.getOwnPropertyDescriptor(entry, 'feature');
        // Never invoke lazy getter-backed `feature` fields like `fileTokenization`.
        if (!desc || !desc.get) {
          if (entry.feature && typeof entry.feature === 'object') {
            for (const [pk, pv] of Object.entries(patchObj)) {
              if (entry.feature[pk] !== pv) {
                entry.feature[pk] = pv;
                mutated = true;
              }
            }
          } else if (entry.feature !== true && patchObj.enabled === true) {
            entry.feature = true;
            mutated = true;
          }
        }
      }
      return mutated;
    }

    function bumpFeatureProviderFiberHook(fiber) {
      if (
        !fiber ||
        bumpedFeatureProviderFibers.has(fiber) ||
        (fiber.alternate && bumpedFeatureProviderFibers.has(fiber.alternate))
      ) {
        return false;
      }
      let hook = fiber.memoizedState;
      let guard = 0;
      while (hook && guard < 24) {
        if (
          typeof hook.memoizedState === 'number' &&
          hook.queue &&
          typeof hook.queue.dispatch === 'function'
        ) {
          bumpedFeatureProviderFibers.add(fiber);
          if (fiber.alternate) {
            bumpedFeatureProviderFibers.add(fiber.alternate);
          }
          try {
            hook.queue.dispatch((v) => (typeof v === 'number' ? v + 1 : 2));
            return true;
          } catch {
            return false;
          }
        }
        hook = hook.next;
        guard++;
      }
      return false;
    }

    function applyNativeOptInFeatureOverrides() {
      const activeRules = NATIVE_OPT_IN_RULES.filter((r) => hasFeature(r.featureKey));
      if (!activeRules.length) return;

      captureFeatureManagerFromDom();
      const fm = cachedFeatureManager;
      const providerFiber = cachedFeatureProviderFiber;
      if (!fm && !providerFiber) return;

      const activeFlags = [];
      const activeFlagSet = new Set();
      const cacheKeys = new Set();
      const settingsKeys = new Set();
      for (const rule of activeRules) {
        for (const f of rule.customFlags) {
          if (!activeFlagSet.has(f)) {
            activeFlagSet.add(f);
            activeFlags.push(f);
          }
        }
        if (rule.configTargets) {
          for (const k of Object.keys(rule.configTargets)) cacheKeys.add(k);
        }
        if (rule.invalidateKeys) {
          for (const k of rule.invalidateKeys) cacheKeys.add(k);
        }
        if (rule.settingsTargets) {
          for (const k of Object.keys(rule.settingsTargets)) settingsKeys.add(k);
        }
      }

      if (fm && patchedFeatureManagers.has(fm)) {
        return;
      }

      let mutated = false;
      const fmV2 =
        providerFiber && providerFiber.memoizedProps && typeof providerFiber.memoizedProps.featureManagerV2 === 'object'
          ? providerFiber.memoizedProps.featureManagerV2
          : null;

      if (fm) {
        if (injectCustomFlags(fm.runtimeEnvironment, activeFlags)) mutated = true;
        if (injectCustomFlags(fm.baselineRuntimeEnvironment, activeFlags)) mutated = true;
        if (fm.settings) {
          if (injectCustomFlags(fm.settings.env, activeFlags)) mutated = true;
          if (injectCustomFlags(fm.settings.runtimeEnvironment, activeFlags)) mutated = true;
          if (injectCustomFlags(fm.settings.baselineRuntimeEnvironment, activeFlags)) mutated = true;
        }
      }

      const featureContainers = [];
      const settingsContainers = [];
      if (fm) {
        if (fm.config) featureContainers.push(fm.config);
        if (fm.skin) featureContainers.push(fm.skin);
        if (fm.baselineSkin && fm.baselineSkin !== fm.skin) featureContainers.push(fm.baselineSkin);
        if (fm.settings && fm.settings.config) settingsContainers.push(fm.settings.config);
      }
      if (fmV2) {
        if (fmV2.features) featureContainers.push(fmV2.features);
        if (fmV2.outerShell) featureContainers.push(fmV2.outerShell);
        if (fmV2.platformComponents) featureContainers.push(fmV2.platformComponents);
        if (fmV2.settings) settingsContainers.push(fmV2.settings);
      }

      for (const rule of activeRules) {
        if (rule.configTargets) {
          for (const [targetKey, patchObj] of Object.entries(rule.configTargets)) {
            for (const container of featureContainers) {
              if (patchFeatureConfigEntry(container, targetKey, patchObj, activeFlagSet)) {
                mutated = true;
              }
            }
          }
        }
        if (rule.invalidateKeys) {
          for (const key of rule.invalidateKeys) {
            for (const container of featureContainers) {
              if (patchFeatureConfigEntry(container, key, null, activeFlagSet)) {
                mutated = true;
              }
            }
          }
        }
        if (rule.settingsTargets) {
          for (const [settingKey, patchObj] of Object.entries(rule.settingsTargets)) {
            for (const container of settingsContainers) {
              if (patchFeatureConfigEntry(container, settingKey, patchObj, activeFlagSet)) {
                mutated = true;
              }
            }
          }
        }
      }

      if (fm) {
        for (const k of cacheKeys) {
          if (fm.getCache && typeof fm.getCache.delete === 'function') fm.getCache.delete(k);
          if (fm.baselineCache && typeof fm.baselineCache.delete === 'function') fm.baselineCache.delete(k);
        }
        if (fm.settings) {
          for (const k of settingsKeys) {
            if (fm.settings.getCache && typeof fm.settings.getCache.delete === 'function') fm.settings.getCache.delete(k);
            if (fm.settings.baselineCache && typeof fm.settings.baselineCache.delete === 'function') fm.settings.baselineCache.delete(k);
          }
        }
        patchedFeatureManagers.add(fm);
      }

      if (mutated && providerFiber) {
        bumpFeatureProviderFiberHook(providerFiber);
      }
    }

    function runMainWorldPass() {
      try { applyNativeOptInFeatureOverrides(); } catch {}
      if (hasFeature('viewInFileExplorer')) {
        try { injectOpenInExplorerMenuItem(); } catch {}
      }
      if (hasFeature('recentThreadsInPopover')) {
        try {
          ensureCoreContexts();
          ensureReduxStoreSubscribed();
          trackVisitedConversation();
        } catch {}
      }
      if (hasFeature('micLiveGuard')) {
        try { mountMicLivePill(); } catch {}
      }
      if (hasFeature('activeThreadsIndicator')) {
        try { mountActiveThreadsPill(); } catch {}
      }
      if (hasFeature('usageLimitPill')) {
        try { mountUsageLimitPill(); } catch {}
      }
      if (hasFeature('voiceLiveButton')) {
        try { syncVoiceAgentSwitchButtons(); } catch {}
      }
      if (hasFeature('keepFinishedAtTop')) {
        try { syncFinishedConversationsToTop(); } catch {}
      }
      if (hasFeature('curatedFeatureFlags')) {
        try { cleanLegacyContextLimitStorage(); } catch {}
      }
      if (hasFeature('bottomTerminalDrawer')) {
        try { ensureBottomTerminalPlacementDefault(); } catch {}
      }
      if (hasFeature('inlineAutocomplete')) {
        try { enableNativeInlineAutocomplete(); } catch {}
      }
      if (hasFeature('accurateThreadModelSync')) {
        try { syncAccurateThreadModels(); } catch {}
      }
      if (hasFeature('contextUsageIndicator')) {
        try { syncCustomContextUsageIndicators(); } catch {}
        try { customizeContextUsagePanel(); } catch {}
      }
      if (hasFeature('runningEmptyIcon')) {
        try {
          const runningEmptyPath = document.querySelector('[data-testid="running-empty"] > svg > path');
          if (runningEmptyPath && !runningEmptyPath.hasAttribute('data-agy-task-alt')) {
            runningEmptyPath.setAttribute('data-agy-task-alt', 'true');
            runningEmptyPath.setAttribute(
              'd',
              'M480.07-100q-78.84,0-148.2-29.92T211.18-211.13T129.93-331.76T100-479.93t29.92-148.2t81.22-120.68T331.8-830.07T480-860q63.2,0 119.6,19t103.47,53l-43.38,44.38q-38.77-26.69-83.99-41.54T480-800q-133,0-226.5,93.5T160-480t93.5,226.5T480-160t226.5-93.5T800-480q0-21.08-2.77-41.69t-8.31-40.08l48.46-48.84q11,30.85 16.81,63.46T860-480q0,78.85-29.92,148.2T748.87-211.15T628.24-129.93T480.07-100ZM423.23-309.85L267.08-466l42.15-42.15l114,114L817.85-789.38L860-747.23L423.23-309.85Z'
            );
          }
        } catch {}
      }
    }

    const MAIN_PASS_THROTTLE_MS = 180;
    let mainPassTimer = null;
    let lastMainPassTs = 0;
    const scheduleMainWorldPass = () => {
      if (mainPassTimer !== null) return;
      const elapsed = Date.now() - lastMainPassTs;
      const waitMs = elapsed >= MAIN_PASS_THROTTLE_MS ? 16 : MAIN_PASS_THROTTLE_MS - elapsed;
      mainPassTimer = setTimeout(() => {
        mainPassTimer = null;
        requestAnimationFrame(() => {
          lastMainPassTs = Date.now();
          runMainWorldPass();
        });
      }, waitMs);
    };
    const obs = new MutationObserver(scheduleMainWorldPass);

    if (document.body) {
      obs.observe(document.body, {
        childList: true,
        subtree: true
      });
      if (
        document.documentElement &&
        (hasFeature('usageLimitPill') || hasFeature('activeThreadsIndicator') || hasFeature('micLiveGuard'))
      ) {
        const rootAttrObs = new MutationObserver(() => {
          if (hasFeature('micLiveGuard')) {
            mountMicLivePill();
          }
          if (hasFeature('activeThreadsIndicator')) {
            mountActiveThreadsPill();
          }
          if (hasFeature('usageLimitPill')) {
            mountUsageLimitPill();
          }
        });
        rootAttrObs.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ['data-agy-nav-collapsed', 'data-agy-logo-menu']
        });
      }
      if (
        hasFeature('usageLimitPill') ||
        hasFeature('activeThreadsIndicator') ||
        hasFeature('micLiveGuard') ||
        hasFeature('voiceLiveButton') ||
        hasFeature('contextUsageIndicator')
      ) {
        window.addEventListener('resize', () => {
          requestAnimationFrame(() => {
            if (hasFeature('micLiveGuard')) {
              mountMicLivePill();
            }
            if (hasFeature('activeThreadsIndicator')) {
              mountActiveThreadsPill();
            }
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
      const QUOTA_LIVE_POLL_INTERVAL_MS = 60000;
      const QUOTA_POLL_TICK_MS = 15000;
      const maybeRefreshLiveQuota = () => {
        if (document.visibilityState === 'hidden') return;
        const now = Date.now();
        const forceExpired =
          hasExpiredQuotaBucket() && now - lastExpiredQuotaRefreshTs > 15000;
        if (forceExpired) {
          lastExpiredQuotaRefreshTs = now;
          fetchQuotaGroups(true);
        } else if (now - lastQuotaFetchTs >= QUOTA_LIVE_POLL_INTERVAL_MS) {
          // Pass `forceRefresh = true` so `language_server.exe` bypasses its 5-minute
          // `retrieveUserQuotaSummaryCache` and returns live quota every 60s while visible.
          fetchQuotaGroups(true);
        }
        updateUsageLimitPillUI();
      };
      if (hasFeature('usageLimitPill')) {
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            maybeRefreshLiveQuota();
          }
        });
      }
      runMainWorldPass();
      if (hasFeature('micLiveGuard')) {
        // Lightweight 1s poll so mute toggles on native voice buttons (which only mutate
        // `aria-pressed`, not childList) reflect immediately on the top-bar guard pill.
        setInterval(() => {
          if (document.visibilityState === 'hidden') return;
          if (
            !document.querySelector('button[data-testid="' + MIC_LIVE_PILL_TEST_ID + '"]') &&
            !document.querySelector('[data-testid="voice-dock-mute"], [data-testid="voice-mute-button"], [data-testid="voice-dock-end"], [data-testid="voice-end-button"]')
          ) {
            return;
          }
          try { mountMicLivePill(); } catch {}
        }, 1000);
      }
      if (hasFeature('activeThreadsIndicator')) {
        // Fallback sync in case the Redux store attaches shortly after initial mount.
        setTimeout(() => {
          try { mountActiveThreadsPill(); } catch {}
        }, 1200);
        setInterval(() => {
          if (document.visibilityState === 'hidden') return;
          try {
            ensureCoreContexts();
            ensureReduxStoreSubscribed();
            updateActiveThreadsPillUI();
          } catch {}
        }, 15000);
      }
      if (hasFeature('usageLimitPill')) {
        setTimeout(() => fetchQuotaGroups(false), 1200);
        // Check every 15s so countdown minutes tick promptly and live quota refreshes cleanly
        // 60s after the last manual or scheduled fetch without double-hitting right after hover/click.
        setInterval(maybeRefreshLiveQuota, QUOTA_POLL_TICK_MS);
      }
    }
  }

  /**
   * Injects `initMainWorldBridge` into the renderer's main JavaScript world.
   */
  function ensureMainWorldBridgeInjected() {
    const needsMainWorld =
      isFeatureEnabled('usageLimitPill') ||
      isFeatureEnabled('activeThreadsIndicator') ||
      isFeatureEnabled('micLiveGuard') ||
      isFeatureEnabled('recentThreadsInPopover') ||
      isFeatureEnabled('accurateThreadModelSync') ||
      isFeatureEnabled('voiceLiveButton') ||
      isFeatureEnabled('viewInFileExplorer') ||
      isFeatureEnabled('keepFinishedAtTop') ||
      isFeatureEnabled('bottomTerminalDrawer') ||
      isFeatureEnabled('inlineAutocomplete') ||
      isFeatureEnabled('contextUsageIndicator') ||
      isFeatureEnabled('curatedFeatureFlags') ||
      isFeatureEnabled('sidebarInboxMode') ||
      isFeatureEnabled('imageGenDelight') ||
      isFeatureEnabled('enhancedFileViewer') ||
      isFeatureEnabled('dictationRework') ||
      isFeatureEnabled('browserChromeCookieImport') ||
      isFeatureEnabled('moveConversationToProject') ||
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

      /* 2. Hide the legacy 30px/35px top application menu bar (Antigravity, Workspace, View, Window).
         Scoped to :not([data-agy-logo-menu="true"]) because Antigravity's windows-titlebar-redesign
         already removes the legacy top bar and applies native windowControlsReservePx: 138, heightPx: 46,
         and drag-region styling. Guarding these rules avoids double right-padding or fighting native drag regions. */
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) [data-testid="title-menu-bar"],
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) .agy-shell > div.shrink-0:has(> [data-testid="title-menu-bar"]),
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) .agy-shell > div.shrink-0:has(> div > [data-testid="title-menu-bar"]),
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) [${ATTR_TOPBAR_WRAPPER}="true"] {
        display: none !important;
      }

      /* Reserve space on the top-right for Windows native titleBarOverlay (- [] X) when the legacy 35px top bar is hidden. */
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) .agy-shell > div.flex-1 > div.absolute.right-0.z-50 > div {
        padding-right: max(138px, calc(100vw - env(titlebar-area-width, 100vw))) !important;
      }
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) [data-testid="pane-titlebar-toolbar"]:not([style*="padding-right: 8px"]),
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) [data-testid="pane-titlebar-toolbar"]:has([data-testid="header-usage-limit-pill"]),
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) [data-testid="pane-titlebar-toolbar"]:has([data-testid="header-active-threads-pill"]),
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) [data-testid="pane-titlebar-toolbar"]:has([data-testid="header-mic-live-pill"]) {
        padding-right: max(8px, calc(var(--right-cluster-width, 146px) - 4px - var(--aux-pane-width, 0px) - var(--card-gap-right, 0px))) !important;
      }
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) [data-side-panel-focus-scope="true"] > div[data-active-tab-id] {
        padding-right: calc(var(--right-cluster-width, 218px) + 4px) !important;
      }

      /* Keep the window draggable along the exposed 40px top header row when the legacy 35px menu bar is hidden */
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) [role="navigation"][aria-label="Sidebar"] > div:first-child,
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) .agy-sheet [class*="@container/titlebar"],
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) [data-side-panel-focus-scope="true"] > div[data-active-tab-id],
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) [data-testid="plugin-view-title-bar"] {
        -webkit-app-region: drag !important;
      }

      /* Ensure interactive controls inside the 40px header row remain clickable (no-drag) */
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) .agy-shell > div.flex-1 > div.absolute.left-0.z-50,
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) .agy-shell > div.flex-1 > div.absolute.right-0.z-50,
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) [data-testid="pane-titlebar-toolbar"],
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) [data-testid="sidebar-sash"],
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) [data-testid="side-panel-sash"],
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) [role="navigation"][aria-label="Sidebar"] > div:first-child button,
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) [role="navigation"][aria-label="Sidebar"] > div:first-child [role="button"],
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) [data-testid="plugin-view-title-bar"] button,
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) [data-testid="plugin-view-title-bar"] [role="button"],
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) [data-side-panel-focus-scope="true"] > div[data-active-tab-id] button,
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) [data-side-panel-focus-scope="true"] > div[data-active-tab-id] [role="button"],
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) [data-side-panel-focus-scope="true"] > div[data-active-tab-id] [role="tab"],
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) .agy-sheet [class*="@container/titlebar"] button,
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) .agy-sheet [class*="@container/titlebar"] a,
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) .agy-sheet [class*="@container/titlebar"] input,
      html[${ATTR_COLLAPSED}="true"]:not([${ATTR_LOGO_MENU}="true"]) .agy-sheet [class*="@container/titlebar"] [role="button"] {
        -webkit-app-region: no-drag !important;
      }

      button[data-testid="${TOGGLE_TEST_ID}"] {
        -webkit-app-region: no-drag !important;
        position: relative;
      }
      `);
    }

    if (isFeatureEnabled('logoMenuDirectNav')) {
      cssParts.push(`
      /* Hide the redundant 3-item sidebar navigation block (+ New Conversation, Automations, Plugins)
         unconditionally when Automations, Plugins, and Settings are promoted into the Antigravity logo
         dropdown, regardless of any previously persisted collapsed:false toggle state. The native buttons
         stay mounted in the DOM so dropdown clicks still invoke Antigravity's React handlers cleanly. */
      [data-testid="sidebar-navigation-items"],
      div.px-2:has(> [data-testid="sidebar-navigation-items"]),
      [${ATTR_NAV_BLOCK}="true"] {
        display: none !important;
      }
      [role="navigation"][aria-label="Sidebar"] > div.mb-3:first-child {
        margin-bottom: 0 !important;
      }
      div.px-2:has(> [data-testid="sidebar-navigation-items"]) + div.mt-3,
      [${ATTR_NAV_BLOCK}="true"] + div.mt-3 {
        margin-top: 0 !important;
      }
      `);
    }

    if (isFeatureEnabled('headerSettings') || isFeatureEnabled('logoMenuDirectNav')) {
      cssParts.push(`
      /* 3. Hide the bottom Settings footer bar in the left sidebar so Conversations extends to the bottom.
         Use bounded child combinators (> and > div >) so we avoid expensive subtree :has() invalidation on
         the conversations scroll container while still matching 2.35.0+'s optional WSL flex wrapper. */
      [role="navigation"][aria-label="Sidebar"] {
        padding-bottom: 0 !important;
      }
      [role="navigation"][aria-label="Sidebar"] [data-testid="settings-button"],
      [role="navigation"][aria-label="Sidebar"] > div:has(> [data-testid="settings-button"]),
      [role="navigation"][aria-label="Sidebar"] > div:has(> div > [data-testid="settings-button"]),
      [role="navigation"][aria-label="Sidebar"] > div.h-px:has(+ div > [data-testid="settings-button"]),
      [role="navigation"][aria-label="Sidebar"] > div.h-px:has(+ div > div > [data-testid="settings-button"]),
      [${ATTR_SETTINGS_FOOTER}="true"] {
        display: none !important;
      }

      button[data-testid="${HEADER_SETTINGS_TEST_ID}"] {
        -webkit-app-region: no-drag !important;
        position: relative;
      }
      `);
    }

    if (isFeatureEnabled('swapSearchAndNewConversation')) {
      cssParts.push(`
      /* Hide native top-left Search Conversations button while keeping it mounted in the DOM
         so clicking Search inside the app logo dropdown can invoke its React click handler directly. */
      button[data-testid="sidebar-search-button"] {
        display: none !important;
      }
      `);
    }

    if (hasSidebarRowNewConvo() && !isFeatureEnabled('headerNewConversation')) {
      cssParts.push(`
      /* Keep the top-left header bar lean when New Conversation lives in the sidebar section row,
         revealing the top-bar New Conversation button automatically when the sidebar is hidden. */
      div:has(> button[data-testid="sidebar-toggle"][aria-expanded="true"]) > button[data-testid="${HEADER_NEW_CONVO_TEST_ID}"] {
        display: none !important;
      }
      `);
    }

    if (hasHeaderNewConvo()) {
      cssParts.push(`
      button[data-testid="${HEADER_NEW_CONVO_TEST_ID}"],
      button[data-testid="${SIDEBAR_ROW_NEW_CONVO_TEST_ID}"] {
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

    if (isFeatureEnabled('activeThreadsIndicator')) {
      cssParts.push(`
      [data-testid="pane-titlebar-toolbar"]:has([data-testid="header-active-threads-pill"]) {
        opacity: 1 !important;
        pointer-events: auto !important;
      }

      button[data-testid="header-active-threads-pill"] {
        -webkit-app-region: no-drag !important;
        position: relative;
        background: transparent;
        border: 1px solid transparent;
        color: var(--muted-foreground, #a1a1aa);
      }
      button[data-testid="header-active-threads-pill"]:hover {
        background-color: var(--secondary, rgba(255, 255, 255, 0.08));
        color: var(--foreground, #f4f4f5);
      }
      button[data-testid="header-active-threads-pill"][data-active-state="running"] {
        background-color: rgba(34, 197, 94, 0.10);
        border-color: rgba(34, 197, 94, 0.28);
        color: var(--foreground, #f4f4f5);
      }
      button[data-testid="header-active-threads-pill"][data-active-state="running"]:hover {
        background-color: rgba(34, 197, 94, 0.16);
        border-color: rgba(34, 197, 94, 0.42);
      }
      button[data-testid="header-active-threads-pill"][data-active-state="waiting"] {
        background-color: rgba(245, 158, 11, 0.12);
        border-color: rgba(245, 158, 11, 0.34);
        color: var(--foreground, #f4f4f5);
      }
      button[data-testid="header-active-threads-pill"][data-active-state="waiting"]:hover {
        background-color: rgba(245, 158, 11, 0.18);
        border-color: rgba(245, 158, 11, 0.48);
      }

      @keyframes agy-active-dot-pulse-green {
        0%, 100% { box-shadow: 0 0 0 0 rgba(34, 197, 94, 0.50); }
        50% { box-shadow: 0 0 0 4px rgba(34, 197, 94, 0); }
      }
      @keyframes agy-active-dot-pulse-amber {
        0%, 100% { box-shadow: 0 0 0 0 rgba(245, 158, 11, 0.55); }
        50% { box-shadow: 0 0 0 4px rgba(245, 158, 11, 0); }
      }

      button[data-testid="header-active-threads-pill"] .agy-at-dot {
        width: 7px;
        height: 7px;
        border-radius: 9999px;
        flex-shrink: 0;
        background-color: var(--muted-foreground, #71717a);
        opacity: 0.72;
      }
      button[data-testid="header-active-threads-pill"][data-active-state="running"] .agy-at-dot {
        background-color: #22c55e;
        opacity: 1;
        animation: agy-active-dot-pulse-green 2s ease-in-out infinite;
      }
      button[data-testid="header-active-threads-pill"][data-active-state="waiting"] .agy-at-dot {
        background-color: #f59e0b;
        opacity: 1;
        animation: agy-active-dot-pulse-amber 1.8s ease-in-out infinite;
      }

      @media (prefers-reduced-motion: reduce) {
        button[data-testid="header-active-threads-pill"] .agy-at-dot {
          animation: none !important;
        }
      }

      /* Floating Active Threads switcher popover */
      #agy-active-threads-popover {
        position: fixed;
        z-index: 99998;
        -webkit-app-region: no-drag !important;
        width: 340px;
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
      #agy-active-threads-popover[data-visible="true"] {
        opacity: 1;
        pointer-events: auto;
        transform: translateY(0);
      }
      #agy-active-threads-popover .agy-at-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 2px 4px 6px 4px;
        border-bottom: 1px solid var(--border, rgba(255, 255, 255, 0.08));
        margin-bottom: 6px;
        -webkit-app-region: no-drag !important;
      }
      #agy-active-threads-popover .agy-at-title {
        font-weight: 600;
        font-size: 11px;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--muted-foreground, #a1a1aa);
      }
      #agy-active-threads-popover .agy-at-meta {
        font-size: 11px;
        font-variant-numeric: tabular-nums;
        color: var(--muted-foreground, #a1a1aa);
      }
      #agy-active-threads-popover .agy-at-list {
        display: flex;
        flex-direction: column;
        gap: 4px;
        max-height: 260px;
        overflow-y: auto;
      }
      #agy-active-threads-popover .agy-at-row {
        -webkit-app-region: no-drag !important;
        display: flex;
        flex-direction: column;
        width: 100%;
        text-align: left;
        padding: 6px 8px;
        border-radius: 6px;
        border: 1px solid transparent;
        background-color: rgba(255, 255, 255, 0.02);
        color: inherit;
        cursor: pointer;
        transition: background-color 110ms ease, border-color 110ms ease;
      }
      #agy-active-threads-popover .agy-at-row:hover {
        background-color: var(--secondary, rgba(255, 255, 255, 0.08));
        border-color: var(--border, rgba(255, 255, 255, 0.12));
      }
      #agy-active-threads-popover .agy-at-row[data-current="true"] {
        border-color: rgba(255, 255, 255, 0.14);
      }
      #agy-active-threads-popover .agy-at-row-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        width: 100%;
      }
      #agy-active-threads-popover .agy-at-row-left {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        flex: 1;
      }
      #agy-active-threads-popover .agy-at-row-dot {
        width: 6px;
        height: 6px;
        border-radius: 9999px;
        flex-shrink: 0;
        background-color: #22c55e;
      }
      #agy-active-threads-popover .agy-at-row-dot[data-kind="waiting"] {
        background-color: #f59e0b;
      }
      #agy-active-threads-popover .agy-at-row-dot[data-kind="canceling"] {
        background-color: #fb923c;
      }
      #agy-active-threads-popover .agy-at-row-name {
        font-weight: 500;
        color: var(--foreground, #f4f4f5);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      #agy-active-threads-popover .agy-at-badge {
        font-size: 10.5px;
        font-weight: 600;
        line-height: 1;
        padding: 2px 6px;
        border-radius: 9999px;
        flex-shrink: 0;
        color: #4ade80;
        background-color: rgba(34, 197, 94, 0.14);
      }
      #agy-active-threads-popover .agy-at-badge[data-kind="waiting"] {
        color: #fbbf24;
        background-color: rgba(245, 158, 11, 0.16);
      }
      #agy-active-threads-popover .agy-at-badge[data-kind="canceling"] {
        color: #fdba74;
        background-color: rgba(251, 146, 60, 0.16);
      }
      #agy-active-threads-popover .agy-at-row-sub {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        margin-top: 2px;
        padding-left: 12px;
        font-size: 11px;
        color: var(--muted-foreground, #a1a1aa);
      }
      #agy-active-threads-popover .agy-at-row-sub-text {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        min-width: 0;
      }
      #agy-active-threads-popover .agy-at-device-chip {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        flex-shrink: 0;
        max-width: 150px;
        padding: 1px 5px;
        border-radius: 4px;
        font-size: 10.5px;
        line-height: 14px;
        font-weight: 500;
        color: var(--muted-foreground, #a1a1aa);
        background-color: rgba(255, 255, 255, 0.05);
        border: 1px solid transparent;
      }
      #agy-active-threads-popover .agy-at-device-chip[data-device="remote"] {
        color: #38bdf8;
        background-color: rgba(56, 189, 248, 0.14);
        border-color: rgba(56, 189, 248, 0.28);
      }
      #agy-active-threads-popover .agy-at-device-chip[data-device="cloud"] {
        color: #c4b5fd;
        background-color: rgba(139, 92, 246, 0.14);
        border-color: rgba(139, 92, 246, 0.28);
      }
      #agy-active-threads-popover .agy-at-device-chip .truncate {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      [data-testid="agy-actual-model-badge"] {
        display: inline-flex;
        align-items: center;
        height: 20px;
        padding: 0 7px;
        border-radius: 9999px;
        font-size: 11px;
        font-weight: 500;
        line-height: 1;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        max-width: 210px;
        min-width: 0;
        flex-shrink: 1;
        margin-left: 4px;
        border: 1px solid transparent;
        user-select: none;
        vertical-align: middle;
      }
      [data-testid="agy-actual-model-badge"][data-state="verified"] {
        color: #34d399;
        background-color: rgba(16, 185, 129, 0.14);
        border-color: rgba(16, 185, 129, 0.30);
      }
      [data-testid="agy-actual-model-badge"][data-state="mismatch"] {
        color: #fbbf24;
        background-color: rgba(245, 158, 11, 0.16);
        border-color: rgba(245, 158, 11, 0.36);
      }
      [data-testid="agy-actual-model-badge"][data-state="syncing"] {
        color: #94a3b8;
        background-color: rgba(148, 163, 184, 0.14);
        border-color: rgba(148, 163, 184, 0.28);
      }
      #agy-active-threads-popover .agy-at-empty {
        padding: 8px 6px;
        color: var(--muted-foreground, #a1a1aa);
        text-align: center;
      }
      #agy-active-threads-popover .agy-at-divider {
        height: 1px;
        background-color: var(--border, rgba(255, 255, 255, 0.08));
        margin: 8px 2px 6px 2px;
      }
      #agy-active-threads-popover .agy-at-section-hdr {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 0 4px 5px 4px;
        font-size: 10.5px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--muted-foreground, #a1a1aa);
      }
      #agy-active-threads-popover .agy-at-section-hint {
        font-weight: 500;
        text-transform: none;
        letter-spacing: 0;
        opacity: 0.78;
      }
      #agy-active-threads-popover .agy-at-row-dot[data-kind="unread"] {
        background-color: #3b82f6;
      }
      #agy-active-threads-popover .agy-at-row-dot[data-kind="recent"] {
        background-color: var(--muted-foreground, #71717a);
        opacity: 0.65;
      }
      #agy-active-threads-popover .agy-at-badge[data-kind="unread"] {
        color: #60a5fa;
        background-color: rgba(59, 130, 246, 0.16);
      }
      #agy-active-threads-popover .agy-at-age {
        font-size: 10.5px;
        font-variant-numeric: tabular-nums;
        color: var(--muted-foreground, #a1a1aa);
        flex-shrink: 0;
      }
      `);
    }

    if (isFeatureEnabled('micLiveGuard')) {
      cssParts.push(`
      [data-testid="pane-titlebar-toolbar"]:has([data-testid="header-mic-live-pill"]) {
        opacity: 1 !important;
        pointer-events: auto !important;
      }

      button[data-testid="header-mic-live-pill"] {
        -webkit-app-region: no-drag !important;
        position: relative;
        border: 1px solid transparent;
      }
      button[data-testid="header-mic-live-pill"][data-mic-state="live"] {
        background-color: rgba(239, 68, 68, 0.14);
        border-color: rgba(239, 68, 68, 0.42);
        color: #fecaca;
      }
      button[data-testid="header-mic-live-pill"][data-mic-state="live"]:hover {
        background-color: rgba(239, 68, 68, 0.22);
        border-color: rgba(239, 68, 68, 0.58);
      }
      button[data-testid="header-mic-live-pill"][data-mic-state="muted"] {
        background-color: rgba(161, 161, 170, 0.10);
        border-color: rgba(161, 161, 170, 0.28);
        color: var(--muted-foreground, #a1a1aa);
      }
      button[data-testid="header-mic-live-pill"][data-mic-state="muted"]:hover {
        background-color: rgba(161, 161, 170, 0.18);
        color: var(--foreground, #f4f4f5);
      }

      @keyframes agy-mic-dot-pulse-red {
        0%, 100% { box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.65); }
        50% { box-shadow: 0 0 0 4px rgba(239, 68, 68, 0); }
      }
      button[data-testid="header-mic-live-pill"] .agy-mic-dot {
        width: 7px;
        height: 7px;
        border-radius: 9999px;
        flex-shrink: 0;
        background-color: #ef4444;
        animation: agy-mic-dot-pulse-red 1.5s ease-in-out infinite;
      }
      button[data-testid="header-mic-live-pill"][data-mic-state="muted"] .agy-mic-dot {
        background-color: var(--muted-foreground, #71717a);
        animation: none;
        opacity: 0.72;
      }
      button[data-testid="header-mic-live-pill"] .agy-mic-stop {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 18px;
        height: 18px;
        margin-left: 1px;
        border-radius: 9999px;
        font-size: 13px;
        line-height: 1;
        opacity: 0.78;
        transition: background-color 100ms ease, opacity 100ms ease;
      }
      button[data-testid="header-mic-live-pill"] .agy-mic-stop:hover {
        background-color: rgba(239, 68, 68, 0.30);
        opacity: 1;
        color: #ffffff;
      }

      @media (prefers-reduced-motion: reduce) {
        button[data-testid="header-mic-live-pill"] .agy-mic-dot {
          animation: none !important;
        }
      }

      #agy-mic-live-popover {
        position: fixed;
        z-index: 99998;
        -webkit-app-region: no-drag !important;
        width: 300px;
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
      #agy-mic-live-popover[data-visible="true"] {
        opacity: 1;
        pointer-events: auto;
        transform: translateY(0);
      }
      #agy-mic-live-popover .agy-mic-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 2px 4px 6px 4px;
        border-bottom: 1px solid var(--border, rgba(255, 255, 255, 0.08));
        margin-bottom: 6px;
      }
      #agy-mic-live-popover .agy-mic-title {
        font-weight: 600;
        font-size: 11px;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--muted-foreground, #a1a1aa);
      }
      #agy-mic-live-popover .agy-mic-state-badge {
        font-size: 10px;
        font-weight: 700;
        line-height: 1;
        padding: 2px 6px;
        border-radius: 9999px;
        letter-spacing: 0.04em;
      }
      #agy-mic-live-popover .agy-mic-state-badge[data-kind="live"] {
        color: #fecaca;
        background-color: rgba(239, 68, 68, 0.22);
      }
      #agy-mic-live-popover .agy-mic-state-badge[data-kind="muted"] {
        color: var(--muted-foreground, #a1a1aa);
        background-color: rgba(161, 161, 170, 0.16);
      }
      #agy-mic-live-popover .agy-mic-owner-row {
        display: flex;
        flex-direction: column;
        width: 100%;
        text-align: left;
        padding: 6px 8px;
        border-radius: 6px;
        border: 1px solid transparent;
        background-color: rgba(255, 255, 255, 0.02);
        color: inherit;
        cursor: pointer;
        margin-bottom: 6px;
        transition: background-color 110ms ease, border-color 110ms ease;
      }
      #agy-mic-live-popover .agy-mic-owner-row:hover {
        background-color: var(--secondary, rgba(255, 255, 255, 0.08));
        border-color: var(--border, rgba(255, 255, 255, 0.12));
      }
      #agy-mic-live-popover .agy-mic-owner-title {
        font-weight: 500;
        color: var(--foreground, #f4f4f5);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      #agy-mic-live-popover .agy-mic-owner-sub {
        margin-top: 2px;
        font-size: 11px;
        color: var(--muted-foreground, #a1a1aa);
      }
      #agy-mic-live-popover .agy-mic-actions {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      #agy-mic-live-popover .agy-mic-btn {
        flex: 1;
        height: 28px;
        border-radius: 6px;
        border: 1px solid var(--border, rgba(255, 255, 255, 0.12));
        background-color: var(--secondary, rgba(255, 255, 255, 0.06));
        color: var(--foreground, #f4f4f5);
        font-size: 11.5px;
        font-weight: 500;
        cursor: pointer;
        transition: background-color 110ms ease, border-color 110ms ease;
      }
      #agy-mic-live-popover .agy-mic-btn:hover {
        background-color: rgba(255, 255, 255, 0.12);
      }
      #agy-mic-live-popover .agy-mic-btn-stop {
        border-color: rgba(239, 68, 68, 0.36);
        background-color: rgba(239, 68, 68, 0.14);
        color: #fecaca;
      }
      #agy-mic-live-popover .agy-mic-btn-stop:hover {
        background-color: rgba(239, 68, 68, 0.24);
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

    if (
      isFeatureEnabled('sidebarNavCollapse') ||
      isFeatureEnabled('headerSettings') ||
      hasSidebarRowNewConvo()
    ) {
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

    if (isFeatureEnabled('automationsLayoutFix')) {
      cssParts.push(`
      /* 7. Restore grid layout on Automations group headers ('Scheduled', 'Next run', 'Last run')
         where compiled_tailwind.css omits '@min-[640px]/automation-list:grid'. */
      @container automation-list (width >= 640px) {
        [data-testid="sidecar-list"] [data-testid="automation-group"][class*="/automation-list:grid"] {
          display: grid !important;
        }
      }
      `);
    }

    if (isFeatureEnabled('contextUsageIndicator')) {
      cssParts.push(`
      /* Widen Antigravity 2.38.0+ native icon-only context-usage-indicator button into a clean pill
         when our live percentage label span is attached next to its SVG ring. */
      button[data-testid="context-usage-indicator"]:has([data-agy-cw-native-label="true"]) {
        width: auto !important;
        min-width: auto !important;
        height: 24px !important;
        padding-left: 8px !important;
        padding-right: 8px !important;
        gap: 4px !important;
        border-radius: 6px !important;
        font-size: 12px !important;
        line-height: 16px !important;
        font-weight: 500 !important;
        font-variant-numeric: tabular-nums !important;
      }
      button[data-testid="context-usage-indicator"] [data-agy-cw-native-label="true"] {
        pointer-events: none;
        white-space: nowrap;
      }
      `);
    }

    if (isFeatureEnabled('exactScheduleRunNow')) {
      cssParts.push(`
      /* Custom Run Now button styles for exact_schedule.py sidecars */
      @keyframes agy-exact-run-spin {
        0% { transform: rotate(0deg); }
        100% { transform: rotate(360deg); }
      }
      .agy-exact-run-spinner {
        animation: agy-exact-run-spin 0.75s linear infinite;
      }
      [data-testid="sidecar-row"]:has([data-testid="${EXACT_RUN_NOW_ROW_TEST_ID}"]) > span:last-child {
        min-width: max-content;
      }
      `);
    }

    if (isFeatureEnabled('removeInsetShellBorder')) {
      cssParts.push(`
      /* Remove Antigravity 2.39.0's native .agy-inset-shell 8px outer frame, 12px rounded
         corners, and 0.5px inset border so the workspace and side panel sit flush edge-to-edge. */
      .agy-inset-shell,
      .dark .agy-inset-shell {
        --card-gap: 0px !important;
        --card-radius: 0px !important;
        --card-edge: transparent !important;
      }
      .agy-sheet[data-sheet-inset] [data-main-content-body],
      .agy-inset-shell [data-side-panel-body],
      .agy-sheet[data-sheet-inset] [data-main-content-body] .agy-layout-vars,
      .agy-inset-shell [data-side-panel-body] .agy-layout-vars,
      .agy-sheet[data-sidebar-closed] [data-main-content-body],
      .agy-sheet[data-sidebar-closed] [data-main-content-body] .agy-layout-vars,
      .agy-sheet[data-sidebar-closed][data-side-panel-maximized] [data-side-panel-body],
      .agy-sheet[data-sidebar-closed][data-side-panel-maximized] [data-side-panel-body] .agy-layout-vars {
        --card-gap-left: 0px !important;
        --card-gap-right: 0px !important;
        margin: 0 !important;
        border-radius: 0 !important;
      }
      .agy-sheet[data-sheet-inset] [data-main-content-body]::after,
      .agy-inset-shell [data-side-panel-body]::after,
      .agy-sheet[data-sheet-inset] [data-hoisted-slot-rim='side'],
      [data-split-panes] .agy-sheet[data-sheet-inset] [data-tiling-pane]::after,
      [data-split-panes] .agy-sheet[data-sheet-inset] [data-main-content-body] > [data-testid='bottom-terminal-panel']::after {
        box-shadow: none !important;
      }
      body:not([data-has-browser-hole="true"]) .agy-sheet[data-sheet-inset],
      body:not([data-has-browser-hole="true"]) .agy-sheet[data-sheet-inset] [data-main-content-header],
      body:not([data-has-browser-hole="true"]) .agy-inset-shell > div.right-0 > div {
        background-color: var(--background) !important;
      }
      body:not([data-has-browser-hole="true"]) [data-split-panes] .agy-sheet[data-sheet-inset] [data-tiling-pane] [data-testid='pane-titlebar-toolbar'] {
        --background: inherit !important;
        --color-background: inherit !important;
        background-color: var(--background) !important;
      }
      body:not([data-has-browser-hole="true"]) .agy-inset-shell > div.right-0 > div [data-testid="right-cluster-fade"] {
        background-image: linear-gradient(to right, transparent, var(--background)) !important;
      }
      .agy-sheet[data-sheet-inset]:not([data-sidebar-closed]) {
        border-left: 1px solid var(--border);
      }
      body:not([data-has-browser-hole="true"]) .agy-inset-shell [data-side-panel-strip] {
        background-color: var(--background) !important;
        border-bottom: 1px solid var(--border) !important;
        box-shadow: none !important;
      }
      `);
    }

    if (isFeatureEnabled('performanceMode')) {
      cssParts.push(`
      /* 8. Optional performance mode: strip expensive 20px-40px backdrop-filter blur and ambient
         animations inside Antigravity while keeping glass surfaces solid via var(--card). */
      body[data-agy-theme] .surface-glass,
      body[data-agy-theme] .surface-composer > .surface-composer-card,
      body[data-agy-theme] .agy-fastpick.surface-glass,
      body[data-agy-theme] .quick-input-widget.surface-glass,
      body[data-agy-theme].dark .surface-composer > .surface-composer-card {
        background: var(--card) !important;
        -webkit-backdrop-filter: none !important;
        backdrop-filter: none !important;
      }
      .surface-glass,
      .agy-overlay,
      [class*="backdrop-blur"] {
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
      }
      [data-testid="status-unread-dot"] > div:first-child,
      [class*="animate-pulse"],
      [class*="skeleton"],
      .skeleton-shimmer,
      .animate-shimmer-text {
        animation: none !important;
      }
      html, body, * {
        scroll-behavior: auto !important;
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
   * exact `qVa` + `lt` span hierarchy with `pointer-events-none` at `sizePx` (default 18px
   * for top-header `icon-lg` buttons, or 16px for sidebar `icon-sm` row buttons).
   */
  function wrapNativeMaterialIcon(pathData, sizePx) {
    const sz = sizePx || 18;
    return `<span class="pointer-events-none relative flex items-center justify-center" style="width: ${sz}px; height: ${sz}px;"><span class="pointer-events-none absolute inset-0 flex items-center justify-center"><svg xmlns="http://www.w3.org/2000/svg" width="${sz}" height="${sz}" viewBox="0 -960 960 960" fill="currentColor" class="pointer-events-none outline-none"><path d="${pathData}"></path></svg></span></span>`;
  }

  /**
   * Returns the inner HTML for the sidebar visibility toggle button using Antigravity's native
   * Material Symbols `VisibilityOffIcon` (`zSa`, slashed eye when items are hidden) and
   * `VisibilityIcon` (`ySa`, open eye when items are visible) from Antigravity 2.37.0.
   */
  function getToggleIconSvg(collapsed) {
    const visibilityOffIconPath =
      'M630.92-441.08L586-486q9-49.69-28.35-89.35T466-606l-44.92-44.92q13.54-6.08 27.77-9.12T480-663.08q68.08,0 115.58,47.5T643.08-500q0,16.92-3.04,31.54t-9.12,27.38ZM758.15-316.62L714-358q38-29 67.5-63.5T832-500Q782-601 688.5-660.5T480-720q-29,0-57,4t-55,12l-46.61-46.61q37.92-15.08 77.46-22.23T480-780q140.61,0 253.61,77.54T898.46-500q-22.23,53.61-57.42,100.08t-82.88,83.31ZM790.46-85.23L628.62-245.85q-30.77,11.38-68.19,18.62T480-220q-141,0-253.61-77.54T61.54-500q22.15-53 57.23-98.88T196-678.46l-110.77-112l42.15-42.15L832.61-127.39L790.46-85.23ZM238.16-636.31q-31.69,25.23-61.65,60.65T128-500q50,101 143.5,160.5T480-280q27.31,0 54.39-4.62t45.92-9.54L529.69-346q-10.23,4.15-23.69,6.62t-26,2.46q-68.08,0-115.58-47.5T316.92-500q0-12.15 2.46-25.42T326-549.69l-87.85-86.62ZM541-531ZM409.23-465.23Z';
    const visibilityIconPath =
      'M595.58-384.51q47.5-47.59 47.5-115.58T595.49-615.58t-115.58-47.5T364.42-615.49t-47.5,115.58t47.59,115.49t115.58,47.5t115.49-47.59ZM403.5-423.5Q372-455 372-500t31.5-76.5T480-608t76.5,31.5T588-500t-31.5,76.5T480-392t-76.5-31.5ZM228.62-296.12Q115.16-372.23 61.54-500q53.62-127.77 167.02-203.88T479.95-780t251.44,76.11T898.46-500Q844.84-372.23 731.44-296.12T480.05-220T228.62-296.12ZM480-500ZM687.5-339.5Q782-399 832-500Q782-601 687.5-660.5T480-720T272.5-660.5T128-500q50,101 144.5,160.5T480-280t207.5-59.5Z';
    return wrapNativeMaterialIcon(collapsed ? visibilityOffIconPath : visibilityIconPath);
  }

  /**
   * Returns the inner HTML for New Conversation buttons using Antigravity's native
   * `ChatAddOnIcon` (`hOa`, the exact `chat_add_on` icon mapped to `openNewConversation`).
   */
  function getNewConversationIconSvg(sizePx) {
    const chatAddOnIconPath =
      'M130-184.23V-757.69q0-29.83 21.24-51.07T202.31-830H677.69q29.83,0 51.07,21.24T750-757.69v199.54q-7.5-1.23-15-1.54T720-560t-15,0.31t-15,1.54V-757.69q0-5.39-3.46-8.85T677.69-770H202.31q-5.39,0-8.85,3.46T190-757.69V-350H481.85q-1.23,7.5-1.54,15T480-320t0.31,15t1.54,15H235.77L130-184.23ZM282.31-610H597.69v-60H282.31v60Zm0,160H477.69v-60H282.31v60ZM690-170V-290H570v-60H690V-470h60v120H870v60H750v120H690ZM190-350V-757.69q0-5.39 0-8.85t0-3.46t0,3.46t0,8.85v199.54q0,30.77 0,86T190-350Z';
    return wrapNativeMaterialIcon(chatAddOnIconPath, sizePx || 18);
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
   * Syncs `data-agy-logo-menu="true"` on `<html>` when Antigravity's `windows-titlebar-redesign`
   * (`[data-testid="app-logo-menu-trigger"]`) is active so legacy top-bar CSS overrides stay inactive.
   */
  function syncLogoMenuAttribute(doc) {
    if (!doc || !doc.documentElement) return false;
    if (doc.querySelector('[data-testid="app-logo-menu-trigger"]')) {
      if (doc.documentElement.getAttribute(ATTR_LOGO_MENU) !== 'true') {
        doc.documentElement.setAttribute(ATTR_LOGO_MENU, 'true');
      }
      return true;
    }
    if (doc.querySelector('[data-testid="title-menu-bar"]')) {
      if (doc.documentElement.hasAttribute(ATTR_LOGO_MENU)) {
        doc.documentElement.removeAttribute(ATTR_LOGO_MENU);
      }
      return false;
    }
    return doc.documentElement.getAttribute(ATTR_LOGO_MENU) === 'true';
  }

  /**
   * Fallback structural tagger for:
   * 1. The legacy 30px/35px top menu bar wrapper (skipped when `app-logo-menu-trigger` is active)
   * 2. The bottom Settings footer wrapper and divider in the sidebar
   * 3. The 3-item sidebar navigation block
   */
  function tagStructuralTargets() {
    const doc = g.document;
    if (!doc) return;

    const hasLogoMenu = syncLogoMenuAttribute(doc);

    // 1. Tag the outer 30px/35px top-bar wrapper in `.agy-shell` around `[data-testid="title-menu-bar"]`
    //    (in Antigravity 2.35.0+, `title-menu-bar` is wrapped in `div.flex-1.min-w-0` inside `.agy-shell > div.shrink-0`).
    const titleMenuBar = !hasLogoMenu ? doc.querySelector('[data-testid="title-menu-bar"]') : null;
    if (titleMenuBar && titleMenuBar.parentElement) {
      let topWrapper = titleMenuBar.parentElement;
      if (
        topWrapper.parentElement &&
        topWrapper.parentElement.classList &&
        topWrapper.parentElement.classList.contains('shrink-0') &&
        (!topWrapper.parentElement.parentElement ||
          !topWrapper.parentElement.parentElement.classList ||
          topWrapper.parentElement.parentElement.classList.contains('agy-shell'))
      ) {
        topWrapper = topWrapper.parentElement;
      }
      if (topWrapper.getAttribute(ATTR_TOPBAR_WRAPPER) !== 'true') {
        topWrapper.setAttribute(ATTR_TOPBAR_WRAPPER, 'true');
      }
    }

    // 2. Tag the bottom Settings footer container and its preceding divider in the sidebar.
    //    Walk up to the direct child of Sidebar so 2.35.0+'s optional inner flex wrapper is handled cleanly.
    const sidebarNav = doc.querySelector('[role="navigation"][aria-label="Sidebar"]');
    const settingsBtn = sidebarNav
      ? sidebarNav.querySelector('[data-testid="settings-button"]')
      : doc.querySelector('[role="navigation"][aria-label="Sidebar"] [data-testid="settings-button"]');
    if (settingsBtn && settingsBtn.parentElement) {
      let footerContainer = settingsBtn.parentElement;
      if (sidebarNav) {
        while (footerContainer && footerContainer.parentElement && footerContainer.parentElement !== sidebarNav) {
          footerContainer = footerContainer.parentElement;
        }
      }
      if (footerContainer && footerContainer !== sidebarNav) {
        if (footerContainer.getAttribute(ATTR_SETTINGS_FOOTER) !== 'true') {
          footerContainer.setAttribute(ATTR_SETTINGS_FOOTER, 'true');
        }
        const prevDivider = footerContainer.previousElementSibling;
        if (prevDivider && prevDivider.classList.contains('h-px') && prevDivider.getAttribute(ATTR_SETTINGS_FOOTER) !== 'true') {
          prevDivider.setAttribute(ATTR_SETTINGS_FOOTER, 'true');
        }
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

    const isMac = typeof g.navigator !== 'undefined' && /mac/i.test(g.navigator.platform || g.navigator.userAgent || '');
    if (kind === 'settings') {
      tooltip.innerHTML = `<span>Settings</span><span class="agy-tt-kbd">${isMac ? 'Cmd+,' : 'Ctrl+,'}</span>`;
    } else if (kind === 'new-conversation') {
      tooltip.innerHTML = `<span>New Conversation</span><span class="agy-tt-kbd">${isMac ? 'Cmd+N' : 'Ctrl+N'}</span>`;
    } else {
      const hasLogoMenu = doc.documentElement?.getAttribute(ATTR_LOGO_MENU) === 'true';
      const label = hasLogoMenu
        ? isCollapsed
          ? 'Show Sidebar Menu'
          : 'Hide Sidebar Menu'
        : isCollapsed
          ? 'Show Menus'
          : 'Hide Menus';
      tooltip.innerHTML = `<span>${label}</span><span class="agy-tt-kbd">Ctrl+Alt+${SHORTCUT_KEY.toUpperCase()}</span>`;
    }

    const rect = buttonEl.getBoundingClientRect();
    if (rect.width <= 0 && rect.height <= 0) return;
    const tipWidth = tooltip.offsetWidth || 120;
    const tipHeight = tooltip.offsetHeight || 26;
    const placeAbove = buttonEl.getAttribute('data-testid') === SIDEBAR_ROW_NEW_CONVO_TEST_ID;
    const topPx = placeAbove
      ? Math.max(8, Math.round(rect.top - tipHeight - 6))
      : Math.round(rect.bottom + 6);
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

    // 1. Update sidebar visibility eye toggle button(s)
    const toggleButtons = doc.querySelectorAll(`button[data-testid="${TOGGLE_TEST_ID}"]`);
    const collapsedStr = String(isCollapsed);
    const hasLogoMenu = doc.documentElement?.getAttribute(ATTR_LOGO_MENU) === 'true';
    const label = hasLogoMenu
      ? isCollapsed
        ? 'Show Sidebar Menu'
        : 'Hide Sidebar Menu'
      : isCollapsed
        ? 'Show Top Bar and Sidebar Menu'
        : 'Hide Top Bar and Sidebar Menu';

    for (const btn of toggleButtons) {
      if (
        btn.getAttribute('data-nav-collapsed') === collapsedStr &&
        btn.getAttribute('aria-label') === label &&
        btn.childElementCount > 0
      ) {
        continue;
      }
      btn.setAttribute('aria-label', label);
      btn.setAttribute('aria-expanded', String(!isCollapsed));
      btn.setAttribute('data-nav-collapsed', collapsedStr);
      // Always refresh the SVG when state changes so the eye icon flips between VisibilityOff and Visibility.
      btn.innerHTML = getToggleIconSvg(isCollapsed);
    }

    // 2. Ensure top-header New Conversation button(s) have their native ChatAddOn icon and ARIA label
    const newConvoButtons = doc.querySelectorAll(`button[data-testid="${HEADER_NEW_CONVO_TEST_ID}"]`);
    for (const btn of newConvoButtons) {
      if (btn.childElementCount > 0) {
        continue;
      }
      btn.setAttribute('aria-label', 'New Conversation');
      btn.innerHTML = getNewConversationIconSvg(18);
    }

    // 2b. Ensure sidebar-row New Conversation button(s) have their compact 16px ChatAddOn icon and ARIA label
    const sidebarNewConvoButtons = doc.querySelectorAll(`button[data-testid="${SIDEBAR_ROW_NEW_CONVO_TEST_ID}"]`);
    for (const btn of sidebarNewConvoButtons) {
      if (btn.childElementCount > 0) {
        continue;
      }
      btn.setAttribute('aria-label', 'New Conversation');
      btn.innerHTML = getNewConversationIconSvg(16);
    }

    // 3. Ensure top-header Settings button(s) have their icon and ARIA label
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
   * Shared Settings trigger: clicks the hidden native `[data-testid="settings-button"]` when
   * mounted in the DOM, falling back to Antigravity's native `Ctrl+,` (`Cmd+,` on macOS) shortcut.
   */
  function triggerOpenSettings(doc) {
    if (!doc) return;
    const nativeSettingsBtn = doc.querySelector('[data-testid="settings-button"]');
    if (nativeSettingsBtn && typeof nativeSettingsBtn.click === 'function') {
      nativeSettingsBtn.click();
      return;
    }

    const isMac = typeof g.navigator !== 'undefined' && /mac/i.test(g.navigator.platform || g.navigator.userAgent || '');
    const evt = new g.KeyboardEvent('keydown', {
      key: ',',
      code: 'Comma',
      ctrlKey: !isMac,
      metaKey: isMac,
      bubbles: true,
      cancelable: true
    });
    doc.dispatchEvent(evt);
  }

  /**
   * Opens Antigravity's Settings view by delegating to the native `[data-testid="settings-button"]`
   * (with a synthetic `Ctrl+,` / `Cmd+,` fallback if the sidebar button is not currently in the DOM).
   */
  function openSettingsFromHeader(event) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    hideTooltip();
    triggerOpenSettings(g.document);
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
   * Mounts a compact 16px `ChatAddOnIcon` New Conversation button
   * (`[data-testid="sidebar-row-new-conversation-button"]`) inside Antigravity's native
   * `[data-testid="section-hover-reveal"]` span right after `Create New Project` and to the
   * left of `[data-testid="customize-sidebar-button"]`, producing left-to-right order:
   * [Create New Project (hover)] -> [New Conversation (hover)] -> [Customize Sidebar (far right)].
   */
  function mountSidebarRowNewConvoButton(doc) {
    if (!doc) return;
    if (!hasSidebarRowNewConvo()) {
      for (const staleBtn of doc.querySelectorAll(`button[data-testid="${SIDEBAR_ROW_NEW_CONVO_TEST_ID}"]`)) {
        staleBtn.remove();
      }
      return;
    }

    const customizeBtn =
      doc.querySelector('[role="navigation"][aria-label="Sidebar"] button[data-testid="customize-sidebar-button"]') ||
      doc.querySelector('button[data-testid="customize-sidebar-button"]');

    if (!customizeBtn || !customizeBtn.parentElement) {
      for (const staleBtn of doc.querySelectorAll(`button[data-testid="${SIDEBAR_ROW_NEW_CONVO_TEST_ID}"]`)) {
        staleBtn.remove();
      }
      return;
    }

    const container = customizeBtn.parentElement;
    // Prefer Antigravity's native `section-hover-reveal` span (which already wraps `Create New Project`
    // with `opacity-0 group-hover/section-header:opacity-100`) so both creation buttons reveal in sync
    // while keeping `Customize Sidebar` permanently anchored on the far right.
    const hoverRevealSpan = container.querySelector('[data-testid="section-hover-reveal"]');
    const targetParent = hoverRevealSpan || container;
    const needsOwnHoverClasses = !hoverRevealSpan;

    let rowBtn = container.querySelector(`button[data-testid="${SIDEBAR_ROW_NEW_CONVO_TEST_ID}"]`);
    if (!rowBtn) {
      rowBtn = doc.createElement('button');
      rowBtn.type = 'button';
      rowBtn.setAttribute('data-testid', SIDEBAR_ROW_NEW_CONVO_TEST_ID);
      rowBtn.setAttribute('aria-label', 'New Conversation');

      // Mirror Customize Sidebar's native `icon-sm` classes while stripping any open-popover
      // active fill (`bg-sidebar-secondary` / `text-foreground`) so rest state stays clean.
      const fallbackClasses =
        'agy-button agy-button-icon-sm inline-flex items-center font-medium transition-colors select-none outline-none cursor-pointer justify-center disabled:opacity-50 h-6 w-6 shrink-0 rounded-md bg-transparent text-muted-foreground hover:bg-sidebar-secondary hover:text-foreground focus-visible:text-foreground focus-visible:bg-sidebar-secondary';
      const baseClasses = customizeBtn.className
        ? customizeBtn.className
            .split(/\s+/)
            .filter((cls) => cls && cls !== 'bg-sidebar-secondary' && cls !== 'text-foreground')
            .join(' ')
        : fallbackClasses;
      rowBtn.className = needsOwnHoverClasses
        ? `${baseClasses} opacity-0 group-hover/section-header:opacity-100 group-focus-within/section-header:opacity-100 transition-opacity duration-100`
        : baseClasses;
      rowBtn.style.webkitAppRegion = 'no-drag';
      rowBtn.innerHTML = getNewConversationIconSvg(16);

      rowBtn.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
      });
      rowBtn.addEventListener('click', openNewConversationFromHeader);
      rowBtn.addEventListener('mouseenter', () => {
        if (tooltipTimer) clearTimeout(tooltipTimer);
        tooltipTimer = setTimeout(() => showTooltip(rowBtn, 'new-conversation'), 260);
      });
      rowBtn.addEventListener('mouseleave', hideTooltip);
      rowBtn.addEventListener('blur', hideTooltip);
    }

    if (hoverRevealSpan) {
      if (rowBtn.parentElement !== hoverRevealSpan || hoverRevealSpan.lastElementChild !== rowBtn) {
        hoverRevealSpan.appendChild(rowBtn);
      }
    } else if (rowBtn.parentElement !== container || rowBtn.nextElementSibling !== customizeBtn) {
      container.insertBefore(rowBtn, customizeBtn);
    }

    // Remove any orphaned duplicates left behind from virtualized/switched section headers.
    for (const btn of doc.querySelectorAll(`button[data-testid="${SIDEBAR_ROW_NEW_CONVO_TEST_ID}"]`)) {
      if (btn !== rowBtn) {
        btn.remove();
      }
    }
  }

  /**
   * Mounts `[data-testid="header-new-conversation-button"]`,
   * `[data-testid="sidebar-nav-collapse-toggle"]` (visibility eye toggle), and/or
   * `[data-testid="header-settings-button"]` (Settings gear icon) inside the top-left
   * header button container (`div.flex.items-center`) based on active feature toggles.
   */
  function ensureButtonsInContainer(container, referenceButton) {
    const wantNewConvo = hasHeaderNewConvo();
    // When `logoMenuDirectNav` is enabled, Automations and Plugins live in the Antigravity logo
    // dropdown and the redundant eye toggle stays out of the top bar, while `Settings` remains
    // directly beside the default top-left Search button (`Logo, Sidebar Toggle, Back, Forward, Search, Settings`).
    const wantToggle =
      isFeatureEnabled('sidebarNavCollapse') &&
      !isFeatureEnabled('sidebarToggleInLogoMenu') &&
      !isFeatureEnabled('logoMenuDirectNav');
    const wantSettings = isFeatureEnabled('headerSettings');

    let newConvoBtn = container.querySelector(`button[data-testid="${HEADER_NEW_CONVO_TEST_ID}"]`);
    if (wantNewConvo) {
      if (!newConvoBtn) {
        newConvoBtn = createHeaderIconButton(
          referenceButton,
          HEADER_NEW_CONVO_TEST_ID,
          openNewConversationFromHeader,
          'new-conversation'
        );
        container.appendChild(newConvoBtn);
      }
    } else if (newConvoBtn) {
      newConvoBtn.remove();
      newConvoBtn = null;
    }

    let toggleBtn = container.querySelector(`button[data-testid="${TOGGLE_TEST_ID}"]`);
    if (wantToggle) {
      if (!toggleBtn) {
        toggleBtn = createHeaderIconButton(referenceButton, TOGGLE_TEST_ID, toggleSidebarNav, 'toggle');
        container.appendChild(toggleBtn);
      }
    } else if (toggleBtn) {
      toggleBtn.remove();
      toggleBtn = null;
    }

    let settingsBtn = container.querySelector(`button[data-testid="${HEADER_SETTINGS_TEST_ID}"]`);
    if (wantSettings) {
      if (!settingsBtn) {
        settingsBtn = createHeaderIconButton(referenceButton, HEADER_SETTINGS_TEST_ID, openSettingsFromHeader, 'settings');
        container.appendChild(settingsBtn);
      }
    } else if (settingsBtn) {
      settingsBtn.remove();
      settingsBtn = null;
    }

    // Keep enabled custom buttons at the far right of the button cluster in deterministic order:
    // [Sidebar Toggle] -> [Settings (gear) beside Search] -> [New Conversation]
    const orderedButtons = [];
    if (toggleBtn) orderedButtons.push(toggleBtn);
    if (settingsBtn) orderedButtons.push(settingsBtn);
    if (newConvoBtn) orderedButtons.push(newConvoBtn);

    let needsReorder = false;
    if (orderedButtons.length > 0) {
      let cursor = container.lastElementChild;
      for (let i = orderedButtons.length - 1; i >= 0; i--) {
        if (cursor !== orderedButtons[i]) {
          needsReorder = true;
          break;
        }
        cursor = cursor ? cursor.previousElementSibling : null;
      }
    }
    if (needsReorder) {
      for (const btn of orderedButtons) {
        container.appendChild(btn);
      }
    }
  }

  let lastChangelogOpenTs = 0;
  let lastNewConvoOpenTs = 0;
  let lastSearchOpenTs = 0;
  let lastAutomationsOpenTs = 0;
  let lastPluginsOpenTs = 0;
  let lastPluginNavOpenTs = 0;
  let lastSidebarNavMenuToggleTs = 0;

  /**
   * Dispatches `Escape` to dismiss an open Base UI (`app-logo-menu`) or legacy `Z4` dropdown menu.
   */
  function closeOpenAppMenus(doc) {
    if (!doc) return;
    const escEvt = new g.KeyboardEvent('keydown', {
      key: 'Escape',
      code: 'Escape',
      bubbles: true,
      cancelable: true
    });
    if (doc.activeElement && typeof doc.activeElement.dispatchEvent === 'function') {
      doc.activeElement.dispatchEvent(escEvt);
    }
    doc.dispatchEvent(
      new g.KeyboardEvent('keydown', {
        key: 'Escape',
        code: 'Escape',
        bubbles: true,
        cancelable: true
      })
    );
  }

  /**
   * Shared New Conversation trigger: clicks native `[data-testid="new-conversation-button"]`
   * directly when mounted (works even when hidden by `sidebarNavCollapse`), and falls back
   * to Antigravity's native `Ctrl+N` (`Cmd+N` on macOS) shortcut when the sidebar is unmounted.
   */
  function triggerNewConversation(doc, delayFallbackMs) {
    if (!doc) return;
    const nativeNewConvoBtn =
      doc.querySelector('[data-testid="new-conversation-button"]') ||
      doc.querySelector('[data-testid="app-icon-new-conversation-button"]');
    if (nativeNewConvoBtn && typeof nativeNewConvoBtn.click === 'function') {
      nativeNewConvoBtn.click();
      return;
    }

    const isMac = typeof g.navigator !== 'undefined' && /mac/i.test(g.navigator.platform || g.navigator.userAgent || '');
    const dispatchShortcut = () => {
      try {
        const keyEvt = new g.KeyboardEvent('keydown', {
          key: 'n',
          code: 'KeyN',
          ctrlKey: !isMac,
          metaKey: isMac,
          bubbles: true,
          cancelable: true
        });
        doc.dispatchEvent(keyEvt);
      } catch {}
    };

    if (delayFallbackMs > 0) {
      const scheduleFn = typeof g.setTimeout === 'function' ? g.setTimeout.bind(g) : setTimeout;
      scheduleFn(dispatchShortcut, delayFallbackMs);
    } else {
      dispatchShortcut();
    }
  }

  /**
   * Starts a new conversation directly from `[data-testid="header-new-conversation-button"]`
   * without dispatching synthetic `Escape` into an active conversation view.
   */
  function openNewConversationFromHeader(event) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    hideTooltip();
    triggerNewConversation(g.document, 0);
  }

  /**
   * Starts a new Antigravity conversation from the top-left app logo dropdown.
   */
  function openNewConversationFromMenu(event) {
    if (event) {
      if ((event.type === 'pointerdown' || event.type === 'mousedown') && typeof event.button === 'number' && event.button !== 0) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    }
    const now = Date.now();
    if (now - lastNewConvoOpenTs < 500) {
      return;
    }
    lastNewConvoOpenTs = now;

    const doc = g.document;
    closeOpenAppMenus(doc);
    triggerNewConversation(doc, 15);
  }

  /**
   * Opens Antigravity's Conversation Search picker (`openConvoPicker`) from the top-left
   * app logo dropdown: closes the menu first, then invokes the hidden native
   * `[data-testid="sidebar-search-button"]` click handler (falling back to `Ctrl+K` / `Cmd+K`)
   * after a 20ms tick so Base UI menu focus restoration never steals focus from the Search input.
   */
  function openSearchFromMenu(event) {
    if (event) {
      if ((event.type === 'pointerdown' || event.type === 'mousedown') && typeof event.button === 'number' && event.button !== 0) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    }
    const now = Date.now();
    if (now - lastSearchOpenTs < 500) {
      return;
    }
    lastSearchOpenTs = now;

    const doc = g.document;
    closeOpenAppMenus(doc);
    if (!doc) return;

    const isMac = typeof g.navigator !== 'undefined' && /mac/i.test(g.navigator.platform || g.navigator.userAgent || '');
    const scheduleFn = typeof g.setTimeout === 'function' ? g.setTimeout.bind(g) : setTimeout;
    scheduleFn(() => {
      const nativeSearchBtn = doc.querySelector('button[data-testid="sidebar-search-button"]');
      if (nativeSearchBtn && typeof nativeSearchBtn.click === 'function') {
        nativeSearchBtn.click();
        return;
      }
      try {
        const keyEvt = new g.KeyboardEvent('keydown', {
          key: 'k',
          code: 'KeyK',
          ctrlKey: !isMac,
          metaKey: isMac,
          bubbles: true,
          cancelable: true
        });
        doc.dispatchEvent(keyEvt);
      } catch {}
    }, 20);
  }

  /**
   * Opens the Antigravity Changelog page (`https://antigravity.google/docs/changelog`)
   * in the system browser using Antigravity's native `shell:open-external` IPC channel,
   * and closes the open Antigravity logo menu or legacy title-menu-bar dropdown.
   */
  function openChangelogFromMenu(event) {
    if (event) {
      // Ignore non-primary mouse buttons so right-click does not open the changelog.
      if ((event.type === 'pointerdown' || event.type === 'mousedown') && typeof event.button === 'number' && event.button !== 0) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    }
    // Deduplicate rapid capture-phase pointerdown/mousedown/click pairs on Base UI portaled menus.
    const now = Date.now();
    if (now - lastChangelogOpenTs < 500) {
      return;
    }
    lastChangelogOpenTs = now;

    if (ipcRenderer) {
      try {
        void ipcRenderer.invoke('shell:open-external', CHANGELOG_URL).catch(() => undefined);
      } catch {}
    } else if (typeof g.open === 'function') {
      try {
        g.open(CHANGELOG_URL, '_blank', 'noopener,noreferrer');
      } catch {}
    }

    closeOpenAppMenus(g.document);
  }

  /**
   * Toggles the collapsible sidebar navigation section (`New Conversation`, `Automations`,
   * `Customizations`) from inside the top-left Antigravity logo dropdown or legacy menu bar,
   * then dismisses the open menu cleanly.
   */
  function toggleSidebarNavFromMenu(event) {
    if (event) {
      if ((event.type === 'pointerdown' || event.type === 'mousedown') && typeof event.button === 'number' && event.button !== 0) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    }
    const now = Date.now();
    if (now - lastSidebarNavMenuToggleTs < 500) {
      return;
    }
    lastSidebarNavMenuToggleTs = now;

    toggleSidebarNav();
    closeOpenAppMenus(g.document);
  }

  /**
   * Finds Antigravity's native `[data-testid="automations-button"]` inside the sidebar
   * (remains mounted in the DOM even when hidden by `sidebarNavCollapse`).
   */
  function findNativeAutomationsButton(doc) {
    if (!doc) return null;
    return doc.querySelector('[data-testid="automations-button"]');
  }

  /**
   * Finds Antigravity's native Plugins / Customizations navigation control inside
   * `[data-testid="sidebar-navigation-items"]` (`[data-testid="plugins-button"]` in Onyx
   * theme, or the `/customizations` link/button on legacy themes).
   */
  function findNativePluginsButton(doc) {
    if (!doc) return null;
    const byTestId = doc.querySelector('[data-testid="plugins-button"]');
    if (byTestId) return byTestId;
    const navItems = doc.querySelector('[data-testid="sidebar-navigation-items"]');
    if (!navItems) return null;
    const byHref = navItems.querySelector('a[href*="/customizations"]');
    if (byHref) return byHref;
    const candidates = navItems.querySelectorAll('a, button, [role="button"]');
    for (const el of candidates) {
      const txt = (el.textContent || '').trim();
      if (txt === 'Plugins' || txt === 'Customizations') {
        return el;
      }
    }
    return null;
  }

  /**
   * Resolves whether the current Antigravity theme labels the route `Plugins` or `Customizations`.
   */
  function resolvePluginsMenuLabel(doc) {
    const nativeBtn = findNativePluginsButton(doc);
    if (nativeBtn) {
      if (nativeBtn.getAttribute('data-testid') === 'plugins-button') {
        return 'Plugins';
      }
      const txt = (nativeBtn.textContent || '').trim();
      if (txt.startsWith('Customizations')) return 'Customizations';
      if (txt.startsWith('Plugins')) return 'Plugins';
    }
    return 'Plugins';
  }

  /**
   * Opens Antigravity's Automations view directly from the Antigravity logo dropdown or legacy
   * menu bar by closing the menu and clicking the hidden native `[data-testid="automations-button"]`.
   */
  function openAutomationsFromMenu(event) {
    if (event) {
      if ((event.type === 'pointerdown' || event.type === 'mousedown') && typeof event.button === 'number' && event.button !== 0) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    }
    const now = Date.now();
    if (now - lastAutomationsOpenTs < 500) {
      return;
    }
    lastAutomationsOpenTs = now;

    const doc = g.document;
    closeOpenAppMenus(doc);
    if (!doc) return;

    const scheduleFn = typeof g.setTimeout === 'function' ? g.setTimeout.bind(g) : setTimeout;
    scheduleFn(() => {
      const nativeBtn = findNativeAutomationsButton(doc);
      if (nativeBtn && typeof nativeBtn.click === 'function') {
        nativeBtn.click();
      }
    }, 20);
  }

  /**
   * Opens Antigravity's Plugins / Customizations view directly from the Antigravity logo dropdown
   * or legacy menu bar by closing the menu and clicking the hidden native Plugins/Customizations button.
   */
  function openPluginsFromMenu(event) {
    if (event) {
      if ((event.type === 'pointerdown' || event.type === 'mousedown') && typeof event.button === 'number' && event.button !== 0) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    }
    const now = Date.now();
    if (now - lastPluginsOpenTs < 500) {
      return;
    }
    lastPluginsOpenTs = now;

    const doc = g.document;
    closeOpenAppMenus(doc);
    if (!doc) return;

    const scheduleFn = typeof g.setTimeout === 'function' ? g.setTimeout.bind(g) : setTimeout;
    scheduleFn(() => {
      const nativeBtn = findNativePluginsButton(doc);
      if (nativeBtn && typeof nativeBtn.click === 'function') {
        nativeBtn.click();
      }
    }, 20);
  }

  /**
   * Collects dynamic plugin sidebar navigation entries (such as `Apps` added in Antigravity 2.41.x)
   * rendered inside `[data-testid="plugin-nav-items"]` under `[data-testid="sidebar-navigation-items"]`.
   * Because `sidebarNavCollapse` + `logoMenuDirectNav` hides the sidebar navigation block, mirroring
   * these entries into the logo dropdown keeps them reachable without re-expanding the sidebar.
   */
  function findNativePluginNavItems(doc) {
    if (!doc) return [];
    const container = doc.querySelector('[data-testid="plugin-nav-items"], #sidebar-plugin-nav-items');
    if (!container) return [];
    const entries = container.querySelectorAll('[data-entry-key]');
    const seen = new Set();
    const results = [];
    for (const el of entries) {
      const key = (el.getAttribute('data-entry-key') || '').trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const label = (el.textContent || '').trim() || (el.getAttribute('aria-label') || '').trim() || key;
      results.push({ key, label, element: el });
    }
    return results;
  }

  /**
   * Opens a dynamic plugin sidebar entry (such as `Apps`) from the Antigravity logo dropdown
   * or legacy menu bar by dismissing the open menu and clicking the hidden native `[data-entry-key]` link.
   * Matches `entryKey` in JS rather than a CSS selector because plugin keys (`sidecarId:path`) contain colons.
   */
  function openPluginNavItemFromMenu(entryKey, event) {
    if (event) {
      if ((event.type === 'pointerdown' || event.type === 'mousedown') && typeof event.button === 'number' && event.button !== 0) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    }
    const now = Date.now();
    if (now - lastPluginNavOpenTs < 500) {
      return;
    }
    lastPluginNavOpenTs = now;

    const doc = g.document;
    closeOpenAppMenus(doc);
    if (!doc || !entryKey) return;

    const scheduleFn = typeof g.setTimeout === 'function' ? g.setTimeout.bind(g) : setTimeout;
    scheduleFn(() => {
      const match = findNativePluginNavItems(doc).find((item) => item.key === entryKey);
      if (match && match.element && typeof match.element.click === 'function') {
        match.element.click();
      }
    }, 20);
  }

  /**
   * Creates a native-matched Base UI `Menu.Item` `<div role="menuitem">` for `[data-testid="app-logo-menu"]`,
   * mirroring `data-highlighted` hover/focus states and capture-phase click handling so Base UI's
   * outside-press dismissal never drops clicks.
   */
  function createAppLogoMenuItem(doc, label, referenceItem, attrName, testId, onActivate, shortcutHint) {
    const item = doc.createElement('div');
    item.setAttribute('role', 'menuitem');
    item.setAttribute('tabindex', '0');
    item.setAttribute(attrName, 'true');
    if (testId) {
      item.setAttribute('data-testid', testId);
    }
    item.className =
      referenceItem && referenceItem.className
        ? referenceItem.className
        : 'agy-overlay-item group w-full pr-2 pl-2 text-left text-compact outline-none no-focus-ring select-none flex items-center rounded-md cursor-pointer h-7 text-secondary-foreground hover:bg-secondary hover:text-foreground data-[highlighted]:bg-secondary data-[highlighted]:text-foreground';
    if (shortcutHint) {
      const labelSpan = doc.createElement('span');
      labelSpan.className = 'whitespace-nowrap';
      labelSpan.textContent = label;
      const hintSpan = doc.createElement('span');
      hintSpan.className = 'ml-auto pl-4 whitespace-nowrap text-xs text-muted-foreground font-sans';
      hintSpan.textContent = shortcutHint;
      item.appendChild(labelSpan);
      item.appendChild(hintSpan);
    } else {
      item.textContent = label;
    }

    const setHighlighted = (on) => {
      if (on) {
        item.setAttribute('data-highlighted', '');
      } else {
        item.removeAttribute('data-highlighted');
      }
    };
    item.addEventListener('mouseenter', () => setHighlighted(true));
    item.addEventListener('mouseleave', () => setHighlighted(false));
    item.addEventListener('focus', () => setHighlighted(true));
    item.addEventListener('blur', () => setHighlighted(false));

    item.addEventListener('pointerdown', onActivate, true);
    item.addEventListener('mousedown', onActivate, true);
    item.addEventListener('click', onActivate, true);
    item.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        onActivate(e);
      }
    });
    return item;
  }

  /**
   * Injects custom menu options into the redesigned app logo dropdown (`[data-testid="app-logo-menu"]`)
   * and legacy `[data-testid="title-menu-bar"]` dropdowns:
   * 1. `Search` (when `swapSearchAndNewConversation` is enabled) or `New Conversation` (when
   *    `logoMenuNewConversation` is enabled without the swap) directly above `File` inside
   *    `[data-testid="app-logo-menu"]`.
   * 2. `Changelog` directly below `Version X.Y.Z` inside `[data-testid="app-logo-menu"]` or legacy `Antigravity` menu.
   * 3. Optional `View` menu enhancements on legacy builds when enabled.
   */
  function injectChangelogMenuItem() {
    const doc = g.document;
    if (!doc) return;

    // 1. Redesigned top-left App Logo dropdown (`[data-testid="app-logo-menu"]`, portaled under document.body)
    const logoMenu = doc.querySelector('[data-testid="app-logo-menu"]');
    if (logoMenu) {
      const menuItems = Array.from(logoMenu.querySelectorAll('[role="menuitem"]'));
      const checkUpdatesItem =
        menuItems.find((el) => (el.textContent || '').trim() === 'Check for Updates') ||
        menuItems[menuItems.length - 1] ||
        null;

      // 1a. Inject `Search` (swapped from top-left header) or legacy `New Conversation` directly above `File`
      const fileTrigger = logoMenu.querySelector('[data-testid="app-logo-menu-file-trigger"]');
      const isMac = typeof g.navigator !== 'undefined' && /mac/i.test(g.navigator.platform || g.navigator.userAgent || '');
      if (isFeatureEnabled('swapSearchAndNewConversation')) {
        if (fileTrigger && fileTrigger.parentElement && !logoMenu.querySelector(`[${ATTR_SEARCH_OPTION}="true"]`)) {
          const searchItem = createAppLogoMenuItem(
            doc,
            'Search',
            checkUpdatesItem,
            ATTR_SEARCH_OPTION,
            LOGO_MENU_SEARCH_TEST_ID,
            openSearchFromMenu,
            isMac ? 'Cmd+K' : 'Ctrl+K'
          );
          fileTrigger.parentElement.insertBefore(searchItem, fileTrigger);
        }
      } else if (isFeatureEnabled('logoMenuNewConversation') && !logoMenu.querySelector(`[${ATTR_NEW_CONVO_OPTION}="true"]`)) {
        if (fileTrigger && fileTrigger.parentElement) {
          const newConvoItem = createAppLogoMenuItem(
            doc,
            'New Conversation',
            checkUpdatesItem,
            ATTR_NEW_CONVO_OPTION,
            LOGO_MENU_NEW_CONVO_TEST_ID,
            openNewConversationFromMenu
          );
          fileTrigger.parentElement.insertBefore(newConvoItem, fileTrigger);
        }
      }

      // 1a-2. Inject direct `Automations` and `Plugins`/`Customizations` items right after `Search`
      //       (above `File`), or fall back to the `Show/Hide Sidebar Menu` toggle when `logoMenuDirectNav` is off.
      if (isFeatureEnabled('logoMenuDirectNav')) {
        if (fileTrigger && fileTrigger.parentElement) {
          if (!logoMenu.querySelector(`[${ATTR_AUTOMATIONS_OPTION}="true"]`)) {
            const automationsItem = createAppLogoMenuItem(
              doc,
              'Automations',
              checkUpdatesItem,
              ATTR_AUTOMATIONS_OPTION,
              LOGO_MENU_AUTOMATIONS_TEST_ID,
              openAutomationsFromMenu
            );
            // Mirror native credential warning/error dot if present on the hidden Automations button.
            const statusDot = doc.querySelector('[data-testid="automations-button"] [data-testid="automations-status-dot"]');
            if (statusDot) {
              const status = statusDot.getAttribute('data-status');
              const dot = doc.createElement('span');
              dot.className = `ml-auto h-2 w-2 shrink-0 rounded-full ${status === 'expired' ? 'bg-error' : 'bg-warning'}`;
              automationsItem.appendChild(dot);
            }
            fileTrigger.parentElement.insertBefore(automationsItem, fileTrigger);
          }

          if (!logoMenu.querySelector(`[${ATTR_PLUGINS_OPTION}="true"]`)) {
            const pluginsItem = createAppLogoMenuItem(
              doc,
              resolvePluginsMenuLabel(doc),
              checkUpdatesItem,
              ATTR_PLUGINS_OPTION,
              LOGO_MENU_PLUGINS_TEST_ID,
              openPluginsFromMenu
            );
            fileTrigger.parentElement.insertBefore(pluginsItem, fileTrigger);
          }

          // Mirror dynamic plugin sidebar entries (e.g. `Apps`) directly below `Plugins` and above `File`.
          const pluginNavItems = findNativePluginNavItems(doc);
          const activePluginKeys = new Set(pluginNavItems.map((item) => item.key));
          const existingPluginMenuItems = Array.from(logoMenu.querySelectorAll(`[${ATTR_PLUGIN_NAV_OPTION}]`));
          for (const existingEl of existingPluginMenuItems) {
            if (!activePluginKeys.has(existingEl.getAttribute(ATTR_PLUGIN_NAV_OPTION))) {
              existingEl.remove();
            }
          }
          for (const item of pluginNavItems) {
            const existingEl = existingPluginMenuItems.find(
              (el) => el.getAttribute(ATTR_PLUGIN_NAV_OPTION) === item.key && el.parentElement
            );
            if (existingEl) {
              // `createAppLogoMenuItem` without `shortcutHint` writes plain `textContent` directly
              // on the menuitem with no child `<span>`, so fall back to `existingEl` itself.
              const labelTarget = existingEl.firstElementChild || existingEl;
              if (labelTarget.textContent !== item.label) {
                labelTarget.textContent = item.label;
              }
            } else {
              const safeTestId = `app-logo-menu-plugin-nav-${item.key.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
              const mirroredItem = createAppLogoMenuItem(
                doc,
                item.label,
                checkUpdatesItem,
                ATTR_PLUGIN_NAV_OPTION,
                safeTestId,
                (evt) => openPluginNavItemFromMenu(item.key, evt)
              );
              // Store the raw entry key so lookup and stale-entry cleanup never rely on CSS selector escaping.
              mirroredItem.setAttribute(ATTR_PLUGIN_NAV_OPTION, item.key);
              fileTrigger.parentElement.insertBefore(mirroredItem, fileTrigger);
            }
          }
        }
      } else if (isFeatureEnabled('sidebarNavCollapse') && isFeatureEnabled('sidebarToggleInLogoMenu')) {
        const toggleLabel = isCollapsed ? 'Show Sidebar Menu' : 'Hide Sidebar Menu';
        const existingToggleItem = logoMenu.querySelector(`[${ATTR_SIDEBAR_TOGGLE_OPTION}="true"]`);
        if (existingToggleItem) {
          const labelSpan = existingToggleItem.firstElementChild;
          if (labelSpan && labelSpan.textContent !== toggleLabel) {
            labelSpan.textContent = toggleLabel;
          }
        } else if (fileTrigger && fileTrigger.parentElement) {
          const toggleShortcut = `${isMac ? 'Cmd+Opt+' : 'Ctrl+Alt+'}${SHORTCUT_KEY.toUpperCase()}`;
          const toggleItem = createAppLogoMenuItem(
            doc,
            toggleLabel,
            checkUpdatesItem,
            ATTR_SIDEBAR_TOGGLE_OPTION,
            LOGO_MENU_SIDEBAR_TOGGLE_TEST_ID,
            toggleSidebarNavFromMenu,
            toggleShortcut
          );
          fileTrigger.parentElement.insertBefore(toggleItem, fileTrigger);
        }
      }

      // 1b. Inject `Changelog` directly below `Version X.Y.Z`
      if (isFeatureEnabled('changelogMenuItem') && !logoMenu.querySelector(`[${ATTR_CHANGELOG_OPTION}="true"]`)) {
        const presentationNodes = Array.from(logoMenu.querySelectorAll('[role="presentation"], div, span'));
        const versionEl =
          presentationNodes.find(
            (el) => el.childElementCount === 0 && (el.textContent || '').trim().startsWith('Version ')
          ) || null;

        if (versionEl || checkUpdatesItem) {
          const changelogItem = createAppLogoMenuItem(
            doc,
            'Changelog',
            checkUpdatesItem,
            ATTR_CHANGELOG_OPTION,
            null,
            openChangelogFromMenu
          );

          if (versionEl && versionEl.parentElement) {
            versionEl.after(changelogItem);
          } else if (checkUpdatesItem && checkUpdatesItem.parentElement) {
            checkUpdatesItem.parentElement.insertBefore(changelogItem, checkUpdatesItem);
          }
        }
      }
    }

    // 2. Legacy `[data-testid="title-menu-bar"]` dropdowns
    const menuBar = doc.querySelector('[data-testid="title-menu-bar"]');
    if (!menuBar) return;

    const options = menuBar.querySelectorAll('button[data-testid="title-menu-bar-option"]');
    for (const optBtn of options) {
      const text = optBtn.textContent ? optBtn.textContent.trim() : '';

      // 1. Antigravity menu -> inject Search / direct nav (or Sidebar Menu toggle) at top and Changelog below Version X.Y.Z
      if (
        (isFeatureEnabled('changelogMenuItem') ||
          isFeatureEnabled('swapSearchAndNewConversation') ||
          isFeatureEnabled('logoMenuDirectNav') ||
          (isFeatureEnabled('sidebarNavCollapse') && isFeatureEnabled('sidebarToggleInLogoMenu'))) &&
        text.startsWith('Version ')
      ) {
        const versionRow = optBtn.parentElement;
        const dropdownMenu = versionRow ? versionRow.parentElement : null;
        if (versionRow && dropdownMenu) {
          const siblingInteractiveBtn = Array.from(
            dropdownMenu.querySelectorAll('button[data-testid="title-menu-bar-option"]')
          ).find((b) => b !== optBtn && !b.className.includes('pointer-events-none'));

          const optionClasses = siblingInteractiveBtn
            ? siblingInteractiveBtn.className
            : 'w-full px-3 py-1.5 text-left text-sm transition-colors flex justify-between items-center duration-100 select-none outline-none cursor-default hover:bg-secondary';

          const isMacLegacy = typeof g.navigator !== 'undefined' && /mac/i.test(g.navigator.platform || g.navigator.userAgent || '');
          if (isFeatureEnabled('swapSearchAndNewConversation') && !dropdownMenu.querySelector(`button[${ATTR_SEARCH_OPTION}="true"]`)) {
            const searchRow = doc.createElement('div');
            const searchBtn = doc.createElement('button');
            searchBtn.type = 'button';
            searchBtn.setAttribute('data-testid', 'title-menu-bar-option');
            searchBtn.setAttribute(ATTR_SEARCH_OPTION, 'true');
            searchBtn.className = optionClasses;
            searchBtn.innerHTML =
              `<span>Search</span><span class="agy-menu-kbd ml-4 text-xs text-muted-foreground font-sans">${isMacLegacy ? 'Cmd+K' : 'Ctrl+K'}</span>`;
            searchBtn.addEventListener('click', openSearchFromMenu);
            searchRow.appendChild(searchBtn);
            dropdownMenu.insertBefore(searchRow, dropdownMenu.firstElementChild);
          }

          if (isFeatureEnabled('logoMenuDirectNav')) {
            if (!dropdownMenu.querySelector(`button[${ATTR_AUTOMATIONS_OPTION}="true"]`)) {
              const autoRow = doc.createElement('div');
              const autoBtn = doc.createElement('button');
              autoBtn.type = 'button';
              autoBtn.setAttribute('data-testid', 'title-menu-bar-option');
              autoBtn.setAttribute(ATTR_AUTOMATIONS_OPTION, 'true');
              autoBtn.className = optionClasses;
              autoBtn.innerHTML = '<span>Automations</span>';
              autoBtn.addEventListener('click', openAutomationsFromMenu);
              autoRow.appendChild(autoBtn);
              dropdownMenu.insertBefore(autoRow, versionRow);
            }
            if (!dropdownMenu.querySelector(`button[${ATTR_PLUGINS_OPTION}="true"]`)) {
              const pluginsRow = doc.createElement('div');
              const pluginsBtn = doc.createElement('button');
              pluginsBtn.type = 'button';
              pluginsBtn.setAttribute('data-testid', 'title-menu-bar-option');
              pluginsBtn.setAttribute(ATTR_PLUGINS_OPTION, 'true');
              pluginsBtn.className = optionClasses;
              pluginsBtn.innerHTML = `<span>${resolvePluginsMenuLabel(doc)}</span>`;
              pluginsBtn.addEventListener('click', openPluginsFromMenu);
              pluginsRow.appendChild(pluginsBtn);
              dropdownMenu.insertBefore(pluginsRow, versionRow);
            }
            const legacyPluginNavItems = findNativePluginNavItems(doc);
            const legacyActiveKeys = new Set(legacyPluginNavItems.map((item) => item.key));
            const existingLegacyBtns = Array.from(dropdownMenu.querySelectorAll(`button[${ATTR_PLUGIN_NAV_OPTION}]`));
            for (const existingBtn of existingLegacyBtns) {
              if (!legacyActiveKeys.has(existingBtn.getAttribute(ATTR_PLUGIN_NAV_OPTION))) {
                const row = existingBtn.parentElement;
                if (row && row.parentElement === dropdownMenu) {
                  row.remove();
                } else {
                  existingBtn.remove();
                }
              }
            }
            for (const item of legacyPluginNavItems) {
              const existingBtn = existingLegacyBtns.find(
                (btn) => btn.getAttribute(ATTR_PLUGIN_NAV_OPTION) === item.key && btn.parentElement
              );
              if (existingBtn) {
                const labelSpan = existingBtn.firstElementChild;
                if (labelSpan && labelSpan.textContent !== item.label) {
                  labelSpan.textContent = item.label;
                }
              } else {
                const pluginRow = doc.createElement('div');
                const pluginBtn = doc.createElement('button');
                pluginBtn.type = 'button';
                pluginBtn.setAttribute('data-testid', 'title-menu-bar-option');
                pluginBtn.setAttribute(ATTR_PLUGIN_NAV_OPTION, item.key);
                pluginBtn.className = optionClasses;
                const labelSpan = doc.createElement('span');
                labelSpan.textContent = item.label;
                pluginBtn.appendChild(labelSpan);
                pluginBtn.addEventListener('click', (evt) => openPluginNavItemFromMenu(item.key, evt));
                pluginRow.appendChild(pluginBtn);
                dropdownMenu.insertBefore(pluginRow, versionRow);
              }
            }
          } else if (
            isFeatureEnabled('sidebarNavCollapse') &&
            isFeatureEnabled('sidebarToggleInLogoMenu') &&
            !dropdownMenu.querySelector(`button[${ATTR_SIDEBAR_TOGGLE_OPTION}="true"]`)
          ) {
            const toggleRow = doc.createElement('div');
            const toggleBtn = doc.createElement('button');
            toggleBtn.type = 'button';
            toggleBtn.setAttribute('data-testid', 'title-menu-bar-option');
            toggleBtn.setAttribute(ATTR_SIDEBAR_TOGGLE_OPTION, 'true');
            toggleBtn.className = optionClasses;
            const legacyToggleLabel = isCollapsed ? 'Show Menus' : 'Hide Menus';
            toggleBtn.innerHTML =
              `<span>${legacyToggleLabel}</span><span class="agy-menu-kbd ml-4 text-xs text-muted-foreground font-sans">${isMacLegacy ? 'Cmd+Opt+' : 'Ctrl+Alt+'}${SHORTCUT_KEY.toUpperCase()}</span>`;
            toggleBtn.addEventListener('click', toggleSidebarNavFromMenu);
            toggleRow.appendChild(toggleBtn);
            dropdownMenu.insertBefore(toggleRow, versionRow);
          }

          if (isFeatureEnabled('changelogMenuItem') && !dropdownMenu.querySelector(`button[${ATTR_CHANGELOG_OPTION}="true"]`)) {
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

  const PLAY_ARROW_OUTLINE_PATH =
    'M340-236.16V-723.84L723.07-480L340-236.16ZM400-480Zm0,134L610.77-480L400-614v268Z';
  const PLAY_ARROW_FILL_PATH = 'M340-236.16V-723.84L723.07-480L340-236.16Z';
  const CHECK_ICON_PATH = 'M382-240 154-468l57-57 171 171 367-367 57 57-424 424Z';
  const ERROR_ICON_PATH =
    'M480-280q17 0 28.5-11.5T520-320q0-17-11.5-28.5T480-360q-17 0-28.5 11.5T440-320q0 17 11.5 28.5T480-280Zm-40-160h80v-240h-80v240Zm40 360q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Z';

  const exactScheduleSupportCache = new Map();
  const exactScheduleStateMap = new Map();
  const exactScheduleLastTriggerTs = new Map();
  let lastClickedSidecarKebabId = null;

  /**
   * Computes the next exact run Date from `scheduleConfig` (`scheduleHours`, `minute`, `second`,
   * `utcOffsetHours`) matching `exact_schedule.py`'s zero-jitter wall-clock boundary math.
   */
  function computeNextExactRunDate(scheduleConfig, nowDate) {
    if (!scheduleConfig || !Array.isArray(scheduleConfig.scheduleHours) || scheduleConfig.scheduleHours.length === 0) {
      return null;
    }
    const now = nowDate || new Date();
    const offsetMs = (Number(scheduleConfig.utcOffsetHours) || 0) * 3600000;
    const shiftedNowMs = now.getTime() + offsetMs;
    const shiftedNow = new Date(shiftedNowMs);
    const minute = Number(scheduleConfig.minute) || 0;
    const second = Number(scheduleConfig.second) || 0;
    const hours = Array.from(new Set(scheduleConfig.scheduleHours.map((h) => Number(h))))
      .filter((h) => Number.isInteger(h) && h >= 0 && h <= 23)
      .sort((a, b) => a - b);
    if (hours.length === 0) return null;

    const baseY = shiftedNow.getUTCFullYear();
    const baseM = shiftedNow.getUTCMonth();
    const baseD = shiftedNow.getUTCDate();
    for (let dayDelta = 0; dayDelta <= 1; dayDelta++) {
      for (const hr of hours) {
        const candShiftedMs = Date.UTC(baseY, baseM, baseD + dayDelta, hr, minute, second);
        if (candShiftedMs > shiftedNowMs) {
          return new Date(candShiftedMs - offsetMs);
        }
      }
    }
    return null;
  }

  /**
   * Formats a Date identically to Antigravity's native Automations `myd()` formatter
   * (`Today 4:00 PM`, `Tomorrow 12:00 AM`, `Yesterday 12:10 PM`, `Thu 4:00 PM`, or `Nov 26`).
   */
  function formatAutomationDateLikeNative(targetDate, nowDate) {
    if (!targetDate || isNaN(targetDate.getTime())) return '';
    const now = nowDate || new Date();
    const h24 = targetDate.getHours();
    const m = targetDate.getMinutes();
    const ampm = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    const timeStr = `${h12}:${String(m).padStart(2, '0')} ${ampm}`;

    const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const dayDiff = Math.round((dayStart(targetDate) - dayStart(now)) / 86400000);
    if (dayDiff === 0) return `Today ${timeStr}`;
    if (dayDiff === 1) return `Tomorrow ${timeStr}`;
    if (dayDiff === -1) return `Yesterday ${timeStr}`;
    if (Math.abs(dayDiff) < 7) {
      const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      return `${days[targetDate.getDay()]} ${timeStr}`;
    }
    return targetDate.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: targetDate.getFullYear() !== now.getFullYear() ? 'numeric' : undefined
    });
  }

  function formatExactScheduleMetaLabel(scheduleConfig) {
    if (!scheduleConfig || !Array.isArray(scheduleConfig.scheduleHours) || scheduleConfig.scheduleHours.length === 0) {
      return 'Exact schedule';
    }
    const hours = Array.from(new Set(scheduleConfig.scheduleHours.map((h) => Number(h)))).sort((a, b) => a - b);
    if (hours.length >= 2) {
      const step = hours[1] - hours[0];
      const uniform =
        step > 0 &&
        24 % step === 0 &&
        hours.length === 24 / step &&
        hours.every((h, idx) => h === hours[0] + idx * step);
      if (uniform) {
        return `Every ${step} ${step === 1 ? 'hour' : 'hours'} (exact)`;
      }
    }
    const minStr = String(Number(scheduleConfig.minute) || 0).padStart(2, '0');
    return `Exact at ${hours.map((h) => `${String(h).padStart(2, '0')}:${minStr}`).join(', ')}`;
  }

  function buildExactScheduleSvg(kind, sizePx) {
    const sz = sizePx || 16;
    if (kind === 'running') {
      return (
        `<svg xmlns="http://www.w3.org/2000/svg" width="${sz}" height="${sz}" viewBox="0 0 16 16" fill="none" aria-hidden="true" class="agy-exact-run-spinner shrink-0">` +
        `<circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="2" class="opacity-25"></circle>` +
        `<path d="M14 8a6 6 0 0 0-6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round"></path>` +
        `</svg>`
      );
    }
    if (kind === 'success') {
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${sz}" height="${sz}" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true" class="shrink-0 text-green-500"><path d="${CHECK_ICON_PATH}"></path></svg>`;
    }
    if (kind === 'error') {
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${sz}" height="${sz}" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true" class="shrink-0 text-red-500"><path d="${ERROR_ICON_PATH}"></path></svg>`;
    }
    const pathData = kind === 'fill' ? PLAY_ARROW_FILL_PATH : PLAY_ARROW_OUTLINE_PATH;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${sz}" height="${sz}" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true" class="shrink-0"><path d="${pathData}"></path></svg>`;
  }

  /**
   * Queries the main process (with a 10s cache) to check whether `sidecarId` runs `exact_schedule.py`.
   * Returns the cached boolean immediately if fresh, or `null` while an async lookup is in flight.
   */
  function getExactScheduleInfo(sidecarId) {
    if (!sidecarId || !ipcRenderer || typeof ipcRenderer.invoke !== 'function') {
      return { supported: false, pending: false };
    }
    const now = Date.now();
    const cached = exactScheduleSupportCache.get(sidecarId);
    if (cached && now - cached.ts < 10000 && !cached.pending) {
      return cached;
    }
    if (cached && cached.pending) {
      return cached;
    }
    const prevSupported = cached ? cached.supported : false;
    const pendingEntry = {
      supported: prevSupported,
      displayName: cached ? cached.displayName : sidecarId,
      scheduleConfig: cached ? cached.scheduleConfig : null,
      lastRunMs: cached ? cached.lastRunMs : null,
      ts: now,
      pending: true
    };
    exactScheduleSupportCache.set(sidecarId, pendingEntry);
    void Promise.resolve(ipcRenderer.invoke(CHECK_EXACT_SCHEDULE_CHANNEL, { sidecarId }))
      .then((res) => {
        const supported = Boolean(res && res.ok && res.supported);
        exactScheduleSupportCache.set(sidecarId, {
          supported,
          displayName: (res && res.displayName) || sidecarId,
          scheduleConfig: (res && res.scheduleConfig) || null,
          lastRunMs: res && typeof res.lastRunMs === 'number' ? res.lastRunMs : null,
          ts: Date.now(),
          pending: false
        });
        if (supported !== prevSupported || supported) {
          g.requestAnimationFrame(() => mountExactScheduleRunNowUI());
        }
      })
      .catch(() => {
        exactScheduleSupportCache.set(sidecarId, {
          supported: false,
          scheduleConfig: null,
          lastRunMs: null,
          ts: Date.now(),
          pending: false
        });
      });
    return pendingEntry;
  }

  function getExactScheduleSupport(sidecarId) {
    const info = getExactScheduleInfo(sidecarId);
    if (info.supported) return true;
    return info.pending ? null : false;
  }

  function getExactScheduleRunState(sidecarId) {
    return exactScheduleStateMap.get(sidecarId) || { status: 'idle', message: '' };
  }

  function setExactScheduleRunState(sidecarId, status, message, resetDelayMs) {
    const prev = exactScheduleStateMap.get(sidecarId);
    if (prev && prev.timer) {
      clearTimeout(prev.timer);
    }
    const entry = { status, message: message || '', timer: null };
    if (resetDelayMs && resetDelayMs > 0) {
      entry.timer = setTimeout(() => {
        exactScheduleStateMap.delete(sidecarId);
        mountExactScheduleRunNowUI();
      }, resetDelayMs);
    }
    exactScheduleStateMap.set(sidecarId, entry);
    mountExactScheduleRunNowUI();
  }

  /**
   * Invokes the main-process `exact_schedule.py --trigger-now` runner for `sidecarId`
   * (piping all stdout/stderr straight into the sidecar's live `sidecar.log`) and updates UI button state.
   */
  function triggerExactScheduleRunNow(sidecarId) {
    if (!sidecarId || !ipcRenderer || typeof ipcRenderer.invoke !== 'function') return;
    const now = Date.now();
    const lastTs = exactScheduleLastTriggerTs.get(sidecarId) || 0;
    if (now - lastTs < 600) return;
    const cur = getExactScheduleRunState(sidecarId);
    if (cur.status === 'running') return;
    exactScheduleLastTriggerTs.set(sidecarId, now);

    setExactScheduleRunState(sidecarId, 'running', 'Executing exact_schedule.py --trigger-now...', 0);
    void Promise.resolve(ipcRenderer.invoke(RUN_EXACT_SCHEDULE_NOW_CHANNEL, { sidecarId }))
      .then((res) => {
        // Refresh cached metadata so Last run updates promptly after a successful launch.
        exactScheduleSupportCache.delete(sidecarId);
        if (res && res.ok) {
          const msg = res.stdout || 'Launched conversation via exact_schedule.py; output sent to sidecar logs.';
          setExactScheduleRunState(sidecarId, 'success', msg, 2400);
        } else {
          const errMsg = (res && (res.error || res.stderr)) || 'Failed to trigger exact_schedule.py';
          setExactScheduleRunState(sidecarId, 'error', errMsg, 4000);
        }
      })
      .catch((err) => {
        const errMsg = String(err && err.message ? err.message : err);
        setExactScheduleRunState(sidecarId, 'error', errMsg, 4000);
      });
  }

  function isDetailSidecarEnabled(detailEl, sidecarId) {
    const toggle = detailEl.querySelector('[data-testid="sidecar-detail-enable-toggle"]');
    if (toggle) {
      return toggle.getAttribute('aria-checked') === 'true';
    }
    const matchingRow = g.document?.querySelector(
      `[data-testid="sidecar-row"][data-sidecar-id="${sidecarId}"]`
    );
    if (matchingRow && matchingRow.hasAttribute('data-enabled')) {
      return matchingRow.getAttribute('data-enabled') !== 'false';
    }
    const statusParas = detailEl.querySelectorAll('p');
    for (const p of statusParas) {
      const txt = p.textContent ? p.textContent.trim() : '';
      if (txt.startsWith('Paused.')) return false;
    }
    return true;
  }

  /**
   * Mounts native-styled custom `Run Now` controls across Antigravity's Automations / Schedule UI
   * for any sidecar backed by `exact_schedule.py`:
   * 1. Sidecar detail header (`[data-testid="sidecar-detail"]`) beside the 3-dot kebab button
   * 2. Automations list rows (`[data-testid="sidecar-row"]`) in the row hover action cluster
   * 3. Sidecar 3-dot dropdown menus (`[data-testid="sidecar-action-restart"]`) right above Restart
   */
  function mountExactScheduleRunNowUI() {
    const doc = g.document;
    if (!doc || !doc.body) return;

    const hasAnyTarget = doc.querySelector(
      '[data-testid="sidecar-detail"], [data-testid="sidecar-row"], [data-testid="sidecar-action-restart"]'
    );
    if (!hasAnyTarget) return;

    // 1. Detail page header (`[data-testid="sidecar-detail"][data-sidecar-id]`)
    const detailEls = doc.querySelectorAll('[data-testid="sidecar-detail"][data-sidecar-id]');
    for (const detailEl of detailEls) {
      const sidecarId = detailEl.getAttribute('data-sidecar-id');
      const existingBtn = detailEl.querySelector(`button[data-testid="${EXACT_RUN_NOW_DETAIL_TEST_ID}"]`);
      if (!sidecarId || detailEl.querySelector('[data-testid="sidecar-detail-run-now"]')) {
        if (existingBtn) existingBtn.remove();
        continue;
      }

      const supported = getExactScheduleSupport(sidecarId);
      if (supported !== true) {
        if (supported === false && existingBtn) existingBtn.remove();
        continue;
      }

      const kebabBtn = detailEl.querySelector('[data-testid="sidecar-detail-kebab"]');
      const actionBar = kebabBtn ? kebabBtn.parentElement : null;
      if (!actionBar) continue;

      const isCompact = !detailEl.querySelector('[data-testid="sidecar-detail-enable-toggle"]');
      const isEnabled = isDetailSidecarEnabled(detailEl, sidecarId);
      const runState = getExactScheduleRunState(sidecarId);
      const isRunning = runState.status === 'running';

      let btn = existingBtn;
      if (!btn || btn.getAttribute('data-sidecar-id') !== sidecarId) {
        if (btn) btn.remove();
        btn = doc.createElement('button');
        btn.type = 'button';
        btn.setAttribute('data-testid', EXACT_RUN_NOW_DETAIL_TEST_ID);
        btn.setAttribute('data-sidecar-id', sidecarId);
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const sid = btn.getAttribute('data-sidecar-id');
          if (!sid || btn.disabled) return;
          triggerExactScheduleRunNow(sid);
        });
      }

      const targetClass = isCompact
        ? 'agy-button agy-button-sm inline-flex items-center font-medium transition-colors select-none outline-none cursor-pointer justify-center disabled:opacity-50 bg-secondary text-secondary-foreground hover:text-foreground border-none h-7 text-sm rounded-md gap-1.5 pl-1.5 pr-2 shrink-0'
        : 'agy-button agy-button-md inline-flex items-center font-medium transition-colors select-none outline-none cursor-pointer justify-center disabled:opacity-50 bg-secondary text-secondary-foreground hover:text-foreground border-none h-8 text-base rounded-lg gap-1.5 pl-1.5 pr-2 shrink-0';
      if (btn.className !== targetClass) {
        btn.className = targetClass;
      }

      const shouldDisable = !isEnabled || isRunning;
      if (btn.disabled !== shouldDisable) {
        btn.disabled = shouldDisable;
      }

      const sig = `${runState.status}|${isCompact}`;
      if (btn.getAttribute('data-run-sig') !== sig) {
        btn.setAttribute('data-run-sig', sig);
        const iconKind =
          runState.status === 'running'
            ? 'running'
            : runState.status === 'success'
              ? 'success'
              : runState.status === 'error'
                ? 'error'
                : 'fill';
        const label =
          runState.status === 'running'
            ? 'Running...'
            : runState.status === 'success'
              ? 'Triggered'
              : runState.status === 'error'
                ? 'Failed'
                : 'Run Now';
        btn.innerHTML = `<span class="shrink-0 flex items-center">${buildExactScheduleSvg(iconKind, 16)}</span><span>${label}</span>`;
      }

      const targetTitle = !isEnabled
        ? 'Enable this automation before running'
        : runState.message || 'Execute exact_schedule.py --trigger-now and send output to logs';
      if (btn.title !== targetTitle) {
        btn.title = targetTitle;
        btn.setAttribute('aria-label', targetTitle);
      }

      const closeBtn = actionBar.querySelector('[data-testid="sidecar-detail-close"]');
      if (closeBtn && closeBtn.parentElement === actionBar) {
        if (btn.parentElement !== actionBar || btn.nextElementSibling !== closeBtn) {
          actionBar.insertBefore(btn, closeBtn);
        }
      } else if (btn.parentElement !== actionBar || kebabBtn.nextElementSibling !== btn) {
        kebabBtn.after(btn);
      }
    }

    // 2. Automations list rows (`[data-testid="sidecar-row"][data-sidecar-id]`)
    const rowEls = doc.querySelectorAll('[data-testid="sidecar-row"][data-sidecar-id]');
    let liveTotalCount = 0;
    let liveExactCount = 0;
    const nowDate = new Date();
    for (const rowEl of rowEls) {
      const sidecarId = rowEl.getAttribute('data-sidecar-id');
      const existingRowBtn = rowEl.querySelector(`button[data-testid="${EXACT_RUN_NOW_ROW_TEST_ID}"]`);
      const isEnabled = rowEl.getAttribute('data-enabled') !== 'false';
      const rowGroup = rowEl.getAttribute('data-group');
      if (rowGroup === 'live') liveTotalCount++;

      const info = sidecarId ? getExactScheduleInfo(sidecarId) : { supported: false, pending: false };
      const supported = info.supported ? true : info.pending ? null : false;
      if (rowGroup === 'live' && supported === true) liveExactCount++;

      // Populate exact Next run, Last run, and schedule meta label on exact_schedule.py rows
      if (supported === true && info.scheduleConfig) {
        const nextRunEl = rowEl.querySelector('[data-testid="automation-next-run"]');
        if (nextRunEl) {
          if (isEnabled) {
            const nextDt = computeNextExactRunDate(info.scheduleConfig, nowDate);
            const nextStr = nextDt ? formatAutomationDateLikeNative(nextDt, nowDate) : '\u2014';
            if (nextRunEl.textContent !== nextStr) {
              nextRunEl.textContent = nextStr;
            }
            if (nextRunEl.className !== 'text-secondary-foreground') {
              nextRunEl.className = 'text-secondary-foreground';
            }
            const nextTitle = nextDt
              ? `Exact schedule (${info.scheduleConfig.timezoneName || 'local'}, zero jitter)`
              : '';
            if (nextRunEl.title !== nextTitle) {
              nextRunEl.title = nextTitle;
            }
          }
        }
        const lastRunEl = rowEl.querySelector('[data-testid="automation-last-run"]');
        if (lastRunEl && typeof info.lastRunMs === 'number' && info.lastRunMs > 0 && isEnabled) {
          const lastStr = formatAutomationDateLikeNative(new Date(info.lastRunMs), nowDate);
          if (lastStr) {
            const innerSpan = lastRunEl.querySelector('span');
            const targetSpan = innerSpan || lastRunEl;
            if (!targetSpan.getAttribute('data-agy-orig-uptime') && targetSpan.textContent) {
              targetSpan.setAttribute('data-agy-orig-uptime', targetSpan.textContent.trim());
            }
            const origUp = targetSpan.getAttribute('data-agy-orig-uptime') || '';
            if (targetSpan.textContent !== lastStr) {
              targetSpan.textContent = lastStr;
            }
            if (origUp && lastRunEl.title !== origUp) {
              lastRunEl.title = origUp;
            }
          }
        }
        const nameEl = rowEl.querySelector('[data-testid="automation-name"]');
        const metaRow = nameEl && nameEl.parentElement ? nameEl.parentElement.nextElementSibling : null;
        if (metaRow) {
          const firstMetaSpan = metaRow.querySelector('span') || metaRow;
          const labelTxt = formatExactScheduleMetaLabel(info.scheduleConfig);
          const curTxt = firstMetaSpan.textContent ? firstMetaSpan.textContent.trim() : '';
          if ((curTxt === 'Always on' || firstMetaSpan.getAttribute('data-agy-exact-meta') === 'true') && curTxt !== labelTxt) {
            firstMetaSpan.textContent = labelTxt;
            firstMetaSpan.setAttribute('data-agy-exact-meta', 'true');
          }
        }
      }

      if (!sidecarId || !isEnabled || rowEl.querySelector('[data-testid="automation-run-now"]')) {
        if (existingRowBtn) existingRowBtn.remove();
        continue;
      }

      if (supported !== true) {
        if (supported === false && existingRowBtn) existingRowBtn.remove();
        continue;
      }

      const kebabBtn = rowEl.querySelector('[data-testid="sidecar-kebab"]');
      const restartBtn = rowEl.querySelector('[data-testid="automation-restart"]');
      const anchorBtn = restartBtn || kebabBtn;
      const actionSpan = anchorBtn ? anchorBtn.parentElement : null;
      if (!actionSpan) continue;

      const runState = getExactScheduleRunState(sidecarId);
      const isRunning = runState.status === 'running';

      let btn = existingRowBtn;
      if (!btn || btn.getAttribute('data-sidecar-id') !== sidecarId) {
        if (btn) btn.remove();
        btn = doc.createElement('button');
        btn.type = 'button';
        btn.setAttribute('data-testid', EXACT_RUN_NOW_ROW_TEST_ID);
        btn.setAttribute('data-row-action', 'true');
        btn.setAttribute('data-sidecar-id', sidecarId);
        btn.className =
          'agy-button agy-button-icon inline-flex items-center font-medium transition-colors select-none outline-none cursor-pointer justify-center disabled:opacity-50 bg-transparent text-muted-foreground hover:text-foreground hover:bg-secondary focus-visible:text-foreground focus-visible:bg-secondary h-6 w-6 shrink-0 flex items-center justify-center rounded-md';
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const sid = btn.getAttribute('data-sidecar-id');
          if (!sid || btn.disabled) return;
          triggerExactScheduleRunNow(sid);
        });
      }

      if (btn.disabled !== isRunning) {
        btn.disabled = isRunning;
      }

      if (btn.getAttribute('data-run-sig') !== runState.status) {
        btn.setAttribute('data-run-sig', runState.status);
        const iconKind =
          runState.status === 'running'
            ? 'running'
            : runState.status === 'success'
              ? 'success'
              : runState.status === 'error'
                ? 'error'
                : 'outline';
        btn.innerHTML = buildExactScheduleSvg(iconKind, runState.status === 'running' ? 14 : 18);
      }

      const targetTitle = runState.message || 'Run Now (exact_schedule.py --trigger-now)';
      if (btn.title !== targetTitle) {
        btn.title = targetTitle;
        btn.setAttribute('aria-label', targetTitle);
      }

      if (btn.parentElement !== actionSpan || btn.nextElementSibling !== anchorBtn) {
        actionSpan.insertBefore(btn, anchorBtn);
      }
    }

    // 2b. Restore the `Next run` and `Last run` section column headers on the `live` group
    //     header (`h2[data-testid="automation-group"][data-group="live"]`) whenever it contains
    //     an `exact_schedule.py` automation, and display `Scheduled` when all live entries are
    //     exact-schedule automations (matching native `Scheduled` group headline layout).
    const liveGroupHeading = doc.querySelector('[data-testid="automation-group"][data-group="live"]');
    if (liveGroupHeading) {
      const injectedCols = liveGroupHeading.querySelectorAll('[data-agy-exact-col-header="true"]');
      if (liveExactCount > 0) {
        const titleWrap = liveGroupHeading.firstElementChild;
        if (titleWrap) {
          const textNode = titleWrap.firstChild;
          if (liveExactCount === liveTotalCount) {
            if (textNode && textNode.nodeType === 3 && textNode.nodeValue === 'Always on') {
              textNode.nodeValue = 'Scheduled';
              liveGroupHeading.setAttribute('data-agy-renamed-scheduled', 'true');
            }
          } else if (liveGroupHeading.getAttribute('data-agy-renamed-scheduled') === 'true') {
            if (textNode && textNode.nodeType === 3 && textNode.nodeValue === 'Scheduled') {
              textNode.nodeValue = 'Always on';
            }
            liveGroupHeading.removeAttribute('data-agy-renamed-scheduled');
          }
        }
        if (injectedCols.length === 0) {
          const nextCol = doc.createElement('span');
          nextCol.setAttribute('data-agy-exact-col-header', 'true');
          nextCol.className = 'hidden opacity-70 @min-[640px]/automation-list:inline';
          nextCol.textContent = 'Next run';

          const lastCol = doc.createElement('span');
          lastCol.setAttribute('data-agy-exact-col-header', 'true');
          lastCol.className = 'hidden opacity-70 @min-[640px]/automation-list:inline';
          lastCol.textContent = 'Last run';

          liveGroupHeading.appendChild(nextCol);
          liveGroupHeading.appendChild(lastCol);
        }
      } else if (injectedCols.length > 0) {
        for (const col of injectedCols) col.remove();
        if (liveGroupHeading.getAttribute('data-agy-renamed-scheduled') === 'true') {
          const titleWrap = liveGroupHeading.firstElementChild;
          const textNode = titleWrap && titleWrap.firstChild;
          if (textNode && textNode.nodeType === 3 && textNode.nodeValue === 'Scheduled') {
            textNode.nodeValue = 'Always on';
          }
          liveGroupHeading.removeAttribute('data-agy-renamed-scheduled');
        }
      }
    }

    // 3. Open sidecar 3-dot dropdown menu (`[data-testid="sidecar-action-restart"]`)
    const restartMenuItem = doc.querySelector('[data-testid="sidecar-action-restart"]');
    if (restartMenuItem && restartMenuItem.parentElement) {
      const menuPopup = restartMenuItem.parentElement;
      const hasNativeMenuRunNow = Boolean(menuPopup.querySelector('[data-testid="sidecar-action-run-now"]'));
      const existingMenuBtn = menuPopup.querySelector(`[data-testid="${EXACT_RUN_NOW_MENU_TEST_ID}"]`);
      if (!hasNativeMenuRunNow) {
        const activeDetail = doc.querySelector('[data-testid="sidecar-detail"][data-sidecar-id]');
        const sidecarId =
          lastClickedSidecarKebabId || (activeDetail && activeDetail.getAttribute('data-sidecar-id')) || '';
        const supported = sidecarId ? getExactScheduleSupport(sidecarId) : false;

        if (supported === true) {
          const runState = getExactScheduleRunState(sidecarId);
          const restartDisabled = Boolean(
            restartMenuItem.disabled ||
              restartMenuItem.getAttribute('aria-disabled') === 'true' ||
              restartMenuItem.hasAttribute('data-disabled')
          );
          const isDisabled = restartDisabled || runState.status === 'running';

          let item = existingMenuBtn;
          if (!item || item.getAttribute('data-sidecar-id') !== sidecarId) {
            if (item) item.remove();
            item = doc.createElement(restartMenuItem.tagName.toLowerCase() === 'button' ? 'button' : 'div');
            if (item.tagName === 'BUTTON') {
              item.type = 'button';
            } else {
              item.setAttribute('role', 'menuitem');
              item.tabIndex = -1;
            }
            item.setAttribute('data-testid', EXACT_RUN_NOW_MENU_TEST_ID);
            item.setAttribute('data-sidecar-id', sidecarId);
            item.className = (restartMenuItem.className || '')
              .replace(/\bdata-\[disabled\]:[^\s]+/g, '')
              .trim();
            if (!item.className.includes('hover:bg-secondary')) {
              item.className += ' hover:bg-secondary hover:text-foreground data-[highlighted]:bg-secondary data-[highlighted]:text-foreground';
            }

            const highlightItem = () => {
              if (item.getAttribute('aria-disabled') === 'true') return;
              for (const sib of menuPopup.querySelectorAll('[data-highlighted]')) {
                if (sib !== item) sib.removeAttribute('data-highlighted');
              }
              item.setAttribute('data-highlighted', '');
            };
            const unhighlightItem = () => {
              item.removeAttribute('data-highlighted');
            };
            item.addEventListener('pointerenter', highlightItem);
            item.addEventListener('mouseenter', highlightItem);
            item.addEventListener('pointerleave', unhighlightItem);
            item.addEventListener('mouseleave', unhighlightItem);

            const activate = (e) => {
              if (e.type === 'pointerdown' || e.type === 'mousedown') {
                if (typeof e.button === 'number' && e.button !== 0) return;
              }
              e.preventDefault();
              e.stopPropagation();
              if (typeof e.stopImmediatePropagation === 'function') {
                e.stopImmediatePropagation();
              }
              if (item.getAttribute('aria-disabled') === 'true') return;
              const sid = item.getAttribute('data-sidecar-id');
              if (sid) {
                triggerExactScheduleRunNow(sid);
              }
              doc.dispatchEvent(
                new g.KeyboardEvent('keydown', {
                  key: 'Escape',
                  code: 'Escape',
                  bubbles: true,
                  cancelable: true
                })
              );
            };
            // Bind on pointerdown/mousedown as well as click so Base UI's Menu.Popup outside-press
            // or blur dismissal never unmounts the item before the trigger fires.
            item.addEventListener('pointerdown', activate, true);
            item.addEventListener('mousedown', activate, true);
            item.addEventListener('click', activate, true);
            item.addEventListener('keydown', (e) => {
              if (e.key === 'Enter' || e.key === ' ') activate(e);
            });
          }

          if (item.tagName === 'BUTTON') {
            item.disabled = isDisabled;
          }
          item.setAttribute('aria-disabled', String(isDisabled));
          if (isDisabled) {
            item.setAttribute('data-disabled', '');
            item.style.opacity = '0.5';
            item.style.pointerEvents = 'none';
          } else {
            item.removeAttribute('data-disabled');
            item.style.opacity = '';
            item.style.pointerEvents = '';
          }

          if (item.getAttribute('data-run-sig') !== runState.status) {
            item.setAttribute('data-run-sig', runState.status);
            const iconKind = runState.status === 'running' ? 'running' : 'outline';
            const label = runState.status === 'running' ? 'Running...' : 'Run Now';
            item.innerHTML = `${buildExactScheduleSvg(iconKind, 16)}<span>${label}</span>`;
          }

          if (item.parentElement !== menuPopup || item.nextElementSibling !== restartMenuItem) {
            menuPopup.insertBefore(item, restartMenuItem);
          }
        } else if (supported === false && existingMenuBtn) {
          existingMenuBtn.remove();
        }
      } else if (existingMenuBtn) {
        existingMenuBtn.remove();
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
    syncLogoMenuAttribute(doc);

    if (
      isFeatureEnabled('sidebarNavCollapse') ||
      isFeatureEnabled('headerSettings') ||
      isFeatureEnabled('logoMenuDirectNav')
    ) {
      tagStructuralTargets();
    }
    if (
      isFeatureEnabled('changelogMenuItem') ||
      isFeatureEnabled('viewMenuEnhancements') ||
      isFeatureEnabled('logoMenuNewConversation') ||
      isFeatureEnabled('swapSearchAndNewConversation') ||
      isFeatureEnabled('logoMenuDirectNav') ||
      (isFeatureEnabled('sidebarNavCollapse') && isFeatureEnabled('sidebarToggleInLogoMenu'))
    ) {
      injectChangelogMenuItem();
    }
    if (isFeatureEnabled('exactScheduleRunNow')) {
      mountExactScheduleRunNowUI();
    }

    mountSidebarRowNewConvoButton(doc);

    if (
      !isFeatureEnabled('sidebarNavCollapse') &&
      !isFeatureEnabled('headerSettings') &&
      !hasHeaderNewConvo()
    ) {
      return;
    }

    // Remove any legacy button if present.
    for (const legacyBtn of doc.querySelectorAll(`button[data-testid="${LEGACY_TOPBAR_TEST_ID}"]`)) {
      legacyBtn.remove();
    }

    if (isFeatureEnabled('sidebarNavCollapse') && doc.documentElement.getAttribute(ATTR_COLLAPSED) !== String(isCollapsed)) {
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
      for (const testId of [HEADER_NEW_CONVO_TEST_ID, TOGGLE_TEST_ID, HEADER_SETTINGS_TEST_ID]) {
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
          ['enable-context-usage-indicator', isFeatureEnabled('contextUsageIndicator')],
          ['enable-compact-slash-command', true],
          ['enable-resource-manager', true],
          ['enable-conversation-navigator', true],
          ['enable-conversation-navigator-chapter-titles', true],
          ['enable-input-autocomplete', true],
          ['markdown-table-v2', true],
          ['enable-aux-pane-redesign', true],
          ['enable-jetbox-terminal-v2', true],
          ['enable-bottom-terminal-panel', true],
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
          if (!isFeatureEnabled('contextUsageIndicator')) {
            const alreadyMigrated =
              (diskItems && (diskItems[migrationKey] === 'true' || diskItems[migrationKey] === true)) ||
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
            if (!diskItems || (diskItems[migrationKey] !== 'true' && diskItems[migrationKey] !== true)) {
              diskUpdates[migrationKey] = 'true';
              diskUpdates.contextUsageIndicatorEnabled = 'false';
              hasDiskUpdates = true;
            }
          }
          for (const [k, v] of CURATED_MOD_FLAGS) {
            if (typeof current[k] !== 'boolean') {
              current[k] = v;
              changed = true;
            }
          }
        } else {
          // Minimal mode: strip previously injected curated flags once so Antigravity uses its native defaults.
          const alreadyCleaned =
            (diskItems && (diskItems[minimalCleanupKey] === 'true' || diskItems[minimalCleanupKey] === true)) ||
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
            if (!diskItems || (diskItems[minimalCleanupKey] !== 'true' && diskItems[minimalCleanupKey] !== true)) {
              diskUpdates[minimalCleanupKey] = 'true';
              hasDiskUpdates = true;
            }
          }
        }

        // Antigravity 2.38.0 removed the `enable-context-usage-indicator` custom flag and promoted
        // the Context and Quota Indicator into a native Settings > Appearance toggle
        // (`contextUsageIndicatorEnabled`). Strip any stale `enable-context-usage-indicator` override
        // when `curatedFeatureFlags` is off, while keeping the one-time migration that flips
        // `contextUsageIndicatorEnabled` on without overriding future manual user changes.
        if (isFeatureEnabled('contextUsageIndicator')) {
          if (!isFeatureEnabled('curatedFeatureFlags') && 'enable-context-usage-indicator' in current) {
            delete current['enable-context-usage-indicator'];
            changed = true;
          }
          const contextEnableMigrationKey = 'agy.contextIndicatorEnabled.v1';
          const alreadyEnabledContext =
            (diskItems && (diskItems[contextEnableMigrationKey] === 'true' || diskItems[contextEnableMigrationKey] === true)) ||
            ls.getItem(contextEnableMigrationKey) === 'true';
          if (!alreadyEnabledContext) {
            ls.setItem(contextEnableMigrationKey, 'true');
            ls.setItem('agy.contextIndicatorEnabled.pendingMainSync.v1', 'true');
            if (ls.getItem('contextUsageIndicatorEnabled') === 'false') {
              ls.setItem('contextUsageIndicatorEnabled', 'true');
            }
            diskUpdates[contextEnableMigrationKey] = 'true';
            diskUpdates.contextUsageIndicatorEnabled = 'true';
            hasDiskUpdates = true;
          }
        }

        // Seed Inbox Mode preference once when `sidebarInboxMode` is enabled without overwriting
        // an explicit false choice toggled later inside Customize Sidebar.
        if (isFeatureEnabled('sidebarInboxMode')) {
          const inboxSeedKey = 'agy.sidebarInboxModeSeeded.v1';
          const alreadySeededInbox =
            (diskItems && (diskItems[inboxSeedKey] === 'true' || diskItems[inboxSeedKey] === true)) ||
            ls.getItem(inboxSeedKey) === 'true';
          if (!alreadySeededInbox) {
            ls.setItem(inboxSeedKey, 'true');
            diskUpdates[inboxSeedKey] = 'true';
            hasDiskUpdates = true;
            const currentInboxDisk = diskItems ? diskItems.sidebar_inbox_mode : undefined;
            const currentInboxLs = ls.getItem('sidebar_inbox_mode');
            if (
              currentInboxDisk !== 'false' &&
              currentInboxDisk !== false &&
              currentInboxLs !== 'false'
            ) {
              ls.setItem('sidebar_inbox_mode', 'true');
              ls.setItem('agy.sidebarInboxMode.pendingMainSync.v1', 'true');
              diskUpdates.sidebar_inbox_mode = 'true';
            }
          }
        } else {
          const inboxSeedKey = 'agy.sidebarInboxModeSeeded.v1';
          const hadInboxSeed =
            (diskItems && (diskItems[inboxSeedKey] === 'true' || diskItems[inboxSeedKey] === true)) ||
            ls.getItem(inboxSeedKey) === 'true' ||
            (diskItems && (diskItems.sidebar_inbox_mode === 'true' || diskItems.sidebar_inbox_mode === true)) ||
            ls.getItem('sidebar_inbox_mode') === 'true';
          if (hadInboxSeed) {
            ls.removeItem(inboxSeedKey);
            ls.removeItem('sidebar_inbox_mode');
            ls.removeItem('agy.sidebarInboxMode.pendingMainSync.v1');
            diskUpdates[inboxSeedKey] = null;
            diskUpdates.sidebar_inbox_mode = null;
            hasDiskUpdates = true;
          }
        }

        // Antigravity 2.39.0 graduated conversation forking (`enable-conversation-forking`,
        // `enable-fork-at-historical-step`, `enable-fork-in-new-worktree`) to native server defaults
        // and removed `windows-titlebar-redesign` in favor of native `enable-custom-window-controls`.
        // Clean up any previously written overrides so native defaults govern cleanly.
        if ('windows-titlebar-redesign' in current) {
          delete current['windows-titlebar-redesign'];
          changed = true;
        }
        if (!isFeatureEnabled('curatedFeatureFlags')) {
          const RETIRED_FORK_FLAGS = [
            'enable-conversation-forking',
            'enable-fork-at-historical-step',
            'enable-fork-in-new-worktree'
          ];
          for (const fk of RETIRED_FORK_FLAGS) {
            if (fk in current) {
              delete current[fk];
              changed = true;
            }
          }
        }

        const serializedFlags = JSON.stringify(current);
        if (changed || ls.getItem(storageKey) !== serializedFlags) {
          ls.setItem(storageKey, serializedFlags);
        }
        if (changed) {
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

    const PRELOAD_MOUNT_THROTTLE_MS = 200;
    const scheduleTimer = typeof g.setTimeout === 'function' ? g.setTimeout.bind(g) : setTimeout;
    let mountTimer = null;
    let lastMountTs = 0;
    const scheduleMount = () => {
      if (mountTimer !== null) return;
      const elapsed = Date.now() - lastMountTs;
      const waitMs = elapsed >= PRELOAD_MOUNT_THROTTLE_MS ? 16 : PRELOAD_MOUNT_THROTTLE_MS - elapsed;
      mountTimer = scheduleTimer(() => {
        mountTimer = null;
        g.requestAnimationFrame(() => {
          lastMountTs = Date.now();
          mountHeaderButtons();
        });
      }, waitMs);
    };

    const startObserving = () => {
      ensureStylesInjected();
      lastMountTs = Date.now();
      mountHeaderButtons();

      // Inject Search / New Conversation / Changelog / View enhancements immediately when opening either the
      // redesigned app logo menu (`app-logo-menu-trigger`, portaled under document.body) or legacy `title-menu-bar`.
      if (
        isFeatureEnabled('changelogMenuItem') ||
        isFeatureEnabled('viewMenuEnhancements') ||
        isFeatureEnabled('logoMenuNewConversation') ||
        isFeatureEnabled('swapSearchAndNewConversation') ||
        isFeatureEnabled('logoMenuDirectNav') ||
        (isFeatureEnabled('sidebarNavCollapse') && isFeatureEnabled('sidebarToggleInLogoMenu'))
      ) {
        const triggerMenuInjection = () => {
          scheduleTimer(injectChangelogMenuItem, 25);
          scheduleTimer(injectChangelogMenuItem, 110);
        };
        g.document.addEventListener(
          'pointerdown',
          (e) => {
            const target = e.target;
            if (
              target &&
              typeof target.closest === 'function' &&
              target.closest('[data-testid="title-menu-bar"], [data-testid="app-logo-menu-trigger"]')
            ) {
              triggerMenuInjection();
            }
          },
          true
        );
        g.document.addEventListener(
          'click',
          (e) => {
            const target = e.target;
            if (
              target &&
              typeof target.closest === 'function' &&
              target.closest('[data-testid="app-logo-menu-trigger"]')
            ) {
              triggerMenuInjection();
            }
          },
          true
        );
        g.document.addEventListener(
          'keydown',
          (e) => {
            if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'ArrowDown') return;
            const target = e.target;
            if (
              target &&
              typeof target.closest === 'function' &&
              target.closest('[data-testid="app-logo-menu-trigger"]')
            ) {
              triggerMenuInjection();
            }
          },
          true
        );
      }

      // Track clicked sidecar 3-dot kebab menus so custom Run Now appears immediately on open,
      // and sync Run Now enabled state immediately when toggling Pause/Resume switches.
      if (isFeatureEnabled('exactScheduleRunNow')) {
        g.document.addEventListener(
          'pointerdown',
          (e) => {
            const target = e.target;
            if (!target || typeof target.closest !== 'function') return;
            const kebab = target.closest('[data-testid="sidecar-kebab"], [data-testid="sidecar-detail-kebab"]');
            if (kebab) {
              const host = kebab.closest('[data-sidecar-id]');
              if (host) {
                lastClickedSidecarKebabId = host.getAttribute('data-sidecar-id');
              }
              scheduleTimer(mountExactScheduleRunNowUI, 30);
              return;
            }
            const menuRunNow = target.closest(`[data-testid="${EXACT_RUN_NOW_MENU_TEST_ID}"]`);
            if (menuRunNow && (typeof e.button !== 'number' || e.button === 0)) {
              if (menuRunNow.getAttribute('aria-disabled') === 'true') return;
              const sid = menuRunNow.getAttribute('data-sidecar-id');
              if (sid) {
                e.preventDefault();
                e.stopPropagation();
                triggerExactScheduleRunNow(sid);
                g.document.dispatchEvent(
                  new g.KeyboardEvent('keydown', {
                    key: 'Escape',
                    code: 'Escape',
                    bubbles: true,
                    cancelable: true
                  })
                );
              }
            }
          },
          true
        );
        g.document.addEventListener(
          'click',
          (e) => {
            const target = e.target;
            if (!target || typeof target.closest !== 'function') return;
            if (target.closest('[data-testid="sidecar-detail-enable-toggle"], [data-testid="sidecar-enable-toggle"]')) {
              scheduleTimer(mountExactScheduleRunNowUI, 80);
              scheduleTimer(mountExactScheduleRunNowUI, 300);
            }
          },
          true
        );
      }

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
