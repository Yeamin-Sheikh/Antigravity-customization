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
 * 3. Persists the unified collapsed/expanded preference across sessions using three synchronized layers:
 *    - `localStorage` (`agy.sidebarNavCollapsed.v1`) for instant zero-flicker application on startup
 *    - Antigravity's built-in `storage:get-items` / `storage:update-items` (`app_storage.json`)
 *    - Our dedicated main-process JSON config (`%APPDATA%\Antigravity\sidebar-toggle-config.json`)
 */
;(() => {
  'use strict';

  const g = typeof globalThis !== 'undefined' ? globalThis : window;
  // Do not run inside sub-frames or isolated extension iframes.
  if (!g.document || (g.top && g.self && g.top !== g.self)) {
    return;
  }

  const runtimeCfg = g.__AGY_SIDEBAR_MOD_CONFIG__ || {};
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

  let isCollapsed = readInitialLocalStorageState();
  let hasUserToggled = false;
  let tooltipTimer = null;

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
   * Injects the stylesheet into `<head>` that handles:
   * 1. Hiding `[data-testid="sidebar-navigation-items"]` and collapsing surrounding margins.
   * 2. Hiding `[data-testid="title-menu-bar"]` and its 35px wrapper when `data-agy-nav-collapsed="true"`,
   *    adding `padding-right` for Windows' native `-  []  X` `titleBarOverlay` controls so `Open IDE`
   *    and right-hand buttons never overlap the caption buttons, and enabling `-webkit-app-region: drag`
   *    on the exposed 40px top header bar.
   * 3. Hiding the bottom Settings footer bar in `[role="navigation"][aria-label="Sidebar"]` so the
   *    Conversations list extends all the way to the bottom edge.
   * 4. Styling our header buttons and native-matched tooltip.
   */
  function ensureStylesInjected() {
    const doc = g.document;
    if (!doc || !doc.head || doc.getElementById(STYLE_ELEMENT_ID)) {
      return;
    }

    const styleEl = doc.createElement('style');
    styleEl.id = STYLE_ELEMENT_ID;
    styleEl.textContent = `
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

      /* Reserve space on the top-right for Windows native titleBarOverlay (- [] X) when the 35px top bar is hidden.
         Applied to the inner flex child (> div) so Z's content-box width changes and triggers Antigravity's
         ResizeObserver on Z to update --right-cluster-width automatically.
         NOTE: Target div[data-active-tab-id] specifically (the 40px top tab bar in jIc), NOT > div:first-child,
         because VHc (the inner tab content wrapper) also has data-side-panel-focus-scope="true". */
      html[${ATTR_COLLAPSED}="true"] .agy-shell > div.flex-1 > div.absolute.right-0.top-0.z-50 > div {
        padding-right: max(138px, calc(100vw - env(titlebar-area-width, 100vw))) !important;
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
      html[${ATTR_COLLAPSED}="true"] .agy-shell > div.flex-1 > div.absolute.left-0.top-0.z-50,
      html[${ATTR_COLLAPSED}="true"] .agy-shell > div.flex-1 > div.absolute.right-0.top-0.z-50,
      html[${ATTR_COLLAPSED}="true"] [data-testid="pane-titlebar-toolbar"],
      html[${ATTR_COLLAPSED}="true"] [data-testid="sidebar-sash"],
      html[${ATTR_COLLAPSED}="true"] [data-testid="side-panel-sash"],
      html[${ATTR_COLLAPSED}="true"] [data-side-panel-focus-scope="true"] > div[data-active-tab-id] button,
      html[${ATTR_COLLAPSED}="true"] [data-side-panel-focus-scope="true"] > div[data-active-tab-id] [role="button"],
      html[${ATTR_COLLAPSED}="true"] .agy-sheet [class*="@container/titlebar"] button,
      html[${ATTR_COLLAPSED}="true"] .agy-sheet [class*="@container/titlebar"] a,
      html[${ATTR_COLLAPSED}="true"] .agy-sheet [class*="@container/titlebar"] input,
      html[${ATTR_COLLAPSED}="true"] .agy-sheet [class*="@container/titlebar"] [role="button"] {
        -webkit-app-region: no-drag !important;
      }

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

      /* Fallback header button styling */
      button[data-testid="${TOGGLE_TEST_ID}"],
      button[data-testid="${HEADER_SETTINGS_TEST_ID}"] {
        -webkit-app-region: no-drag !important;
        position: relative;
      }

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
    `;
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
    if (!doc || !doc.body) return;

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
    const topPx = Math.round(rect.bottom + 6);
    const leftPx = Math.max(8, Math.round(rect.left + rect.width / 2 - 55));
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
   * Injects a flush `Changelog` menu option directly below `Version X.Y.Z` (and above
   * `Check for Updates`) inside the `Antigravity` dropdown in `[data-testid="title-menu-bar"]`.
   */
  function injectChangelogMenuItem() {
    const doc = g.document;
    if (!doc) return;

    const menuBar = doc.querySelector('[data-testid="title-menu-bar"]');
    if (!menuBar) return;

    const options = menuBar.querySelectorAll('button[data-testid="title-menu-bar-option"]');
    for (const optBtn of options) {
      const text = optBtn.textContent ? optBtn.textContent.trim() : '';
      if (!text.startsWith('Version ')) continue;

      const versionRow = optBtn.parentElement;
      const dropdownMenu = versionRow ? versionRow.parentElement : null;
      if (!versionRow || !dropdownMenu) continue;

      // Guard so we only inject once per opened dropdown instance.
      if (dropdownMenu.querySelector(`button[${ATTR_CHANGELOG_OPTION}="true"]`)) {
        return;
      }

      // Copy the exact interactive classes from "Check for Updates" if present,
      // or use Antigravity's exact `Z4` option classes.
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
      return;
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
    tagStructuralTargets();
    injectChangelogMenuItem();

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
   * Invokes Antigravity's native `window:reset-zoom` main-process IPC handler (which sets
   * `win.webContents.setZoomLevel(0)` and persists `zoomLevel: "0"` in `app_storage.json`),
   * fixing the upstream bug where `View -> Reset Zoom` (`owc`) and `electronNativeFeature.resetZoom`
   * were left as empty no-op callbacks `() => {}`.
   */
  function triggerResetZoom() {
    if (ipcRenderer) {
      try {
        void ipcRenderer.invoke('window:reset-zoom').catch(() => undefined);
      } catch {}
    }
    if (webFrame && typeof webFrame.setZoomLevel === 'function') {
      try {
        webFrame.setZoomLevel(0);
      } catch {}
    }
  }

  /**
   * Registers:
   * 1. `Ctrl+Alt+M` (`Cmd+Option+M` on macOS) to toggle both the top menu bar and the 3-item sidebar menu.
   * 2. `Ctrl+0` / `Ctrl+Numpad0` to reset window zoom level to 0 (100%).
   * 3. A capture-phase click listener for `View -> Reset Zoom` (`button[data-testid="title-menu-bar-option"]`)
   *    so clicking `Reset Zoom` invokes `window:reset-zoom` while allowing React to close the menu dropdown.
   */
  function registerKeyboardShortcut() {
    g.addEventListener(
      'keydown',
      (e) => {
        const isCmdOrCtrl = e.ctrlKey || e.metaKey;
        if (!isCmdOrCtrl) return;

        if (e.altKey && !e.shiftKey && e.key && e.key.toLowerCase() === SHORTCUT_KEY) {
          e.preventDefault();
          e.stopPropagation();
          toggleSidebarNav();
          return;
        }

        if (!e.altKey && !e.shiftKey && (e.key === '0' || e.code === 'Digit0' || e.code === 'Numpad0')) {
          e.preventDefault();
          e.stopPropagation();
          triggerResetZoom();
        }
      },
      true
    );

    g.addEventListener(
      'click',
      (e) => {
        const target = e.target;
        if (!target || typeof target.closest !== 'function') return;
        const menuOption = target.closest('button[data-testid="title-menu-bar-option"]');
        if (menuOption && menuOption.textContent && menuOption.textContent.trim() === 'Reset Zoom') {
          triggerResetZoom();
        }
      },
      true
    );
  }

  /**
   * Bootstraps the DOM observer and initial state synchronization.
   */
  function initSidebarToggleMod() {
    if (g.document?.documentElement) {
      g.document.documentElement.setAttribute(ATTR_COLLAPSED, String(isCollapsed));
    }

    syncWithMainProcessStorage();
    registerKeyboardShortcut();

    let rafPending = false;
    const scheduleMount = () => {
      if (rafPending) return;
      rafPending = true;
      g.requestAnimationFrame(() => {
        rafPending = false;
        mountHeaderButtons();
      });
    };

    const startObserver = () => {
      mountHeaderButtons();
      const target = g.document.getElementById('root') || g.document.body || g.document.documentElement;
      if (target && typeof g.MutationObserver === 'function') {
        const observer = new g.MutationObserver(() => {
          // Run injectChangelogMenuItem synchronously in the MutationObserver microtask
          // so the Changelog row is present before the browser paints the opened dropdown.
          injectChangelogMenuItem();
          scheduleMount();
        });
        observer.observe(target, { childList: true, subtree: true });
      }
    };

    if (g.document.readyState === 'loading') {
      g.document.addEventListener('DOMContentLoaded', startObserver, { once: true });
    } else {
      startObserver();
    }
    g.addEventListener('load', scheduleMount, { once: true });
  }

  initSidebarToggleMod();
})();
