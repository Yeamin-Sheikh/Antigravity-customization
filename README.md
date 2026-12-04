# Antigravity customization

![Version](https://img.shields.io/badge/version-1.10.27-blue)
![Target](https://img.shields.io/badge/Antigravity_Desktop-2.32.0%2B-4f46e5)
![Platform](https://img.shields.io/badge/platform-Windows_x64-0078d4)
![Runtime](https://img.shields.io/badge/runtime-Node.js_18%2B-339933)

Zero-dependency Electron ASAR binary patcher and UI customization suite for Google Antigravity Desktop on Windows. It modifies `resources/app.asar` in place with full SHA-256 block-hash recalculation, syntax pre-validation, and one-command rollback.

---

## Key modifications

| Feature | Target selector or IPC channel | Shortcut | Description |
| :--- | :--- | :--- | :--- |
| Unified top-bar and sidebar toggle | `[data-testid="sidebar-nav-collapse-toggle"]` | `Ctrl+Alt+M` | Adds a flush Google Material Symbols dynamic eye button (`VisibilityOffIcon` when hidden, `VisibilityIcon` when visible) beside the top-left New Conversation button that collapses or restores the 3-item sidebar navigation block (`New Conversation`, `Automations`, `Customizations`). On builds with Antigravity's `windows-titlebar-redesign` (`[data-testid="app-logo-menu-trigger"]`), skips legacy top-bar hiding and right-padding overrides so native 138px caption clearance stays untouched; on legacy builds, collapses the 35px top menu bar together with the sidebar block. |
| Permanent Windows titlebar redesign (`windowsTitlebarRedesign`) | `[data-testid="app-logo-menu-trigger"]`, `FeatureManager` (`Doa`) | None | Removes the server-side Mendel `customFlag: "windows-titlebar-redesign"` gate on `titlebarComponent`, `desktopWindow`, and `sidebarComponent` inside `FeatureManager` and `FeatureProvider` (`jwa`), evicts cached evaluations, and bumps `jwa` once so the top-left Antigravity logo dropdown, 46 px header, and native 138 px window-controls overlay stay active on Windows Electron even if Google disables the Mendel rollout remotely. |
| Swapped top-header New Conversation and logo-menu Search | `[data-testid="header-new-conversation-button"]`, `[data-testid="app-logo-menu-search"]` | `Ctrl+N`, `Ctrl+K` | Hides the native top-left `sidebar-search-button` via CSS and mounts a one-click `ChatAddOnIcon` New Conversation button in its exact top-left slot, while moving `Search` (`Ctrl+K`) into the top-left Antigravity logo dropdown directly above `File` (and at the top of the legacy `Antigravity` menu bar dropdown as a fallback). |
| Top-header Settings button | `[data-testid="header-settings-button"]` | None | Places a native `SettingsIcon` button beside the visibility toggle in the top-left header bar and hides the bottom Settings footer bar so the `Conversations` list extends to the bottom of the window. |
| View in File Explorer / Show in GitHub | `[data-testid="conversation-open-folder-menu-item"]`, `[data-testid="conversation-open-github-menu-item"]` | None | Injects `View in File Explorer` inside the 3-dot conversation menu (`[data-testid="conversation-kebab"]`) for attached local project folders and local `No Project` threads with an existing `~/.gemini/antigravity/brain/<cascadeId>` folder, or `Show in GitHub` for Cloud threads connected to a GitHub repository. |
| Always-on Usage Limit pill | `[data-testid="header-usage-limit-pill"]` | Left-click / Hover | Mounts a compact `h-7` usage indicator pill directly to the left of the top-right 3-dot button and `Open IDE` toolbar (or on `[data-testid="title-menu-bar"]` when visible), displaying both the 5-hour and weekly remaining quota percentages, reset countdowns, a hover breakdown popover, and instant left-click or hover force-refresh with a ring spin animation. |
| Keep finished threads at top of Idle list | `trajectorySummaries/applyOptimisticLastUserInputTime` | None | Automatically syncs `lastUserInputTime` to the latest completion/modification timestamp when a conversation finishes working (or for cloud threads where `lastUserInputTime` is omitted) and prepends to `projectsConversationOrder` under custom sort so finished conversations stay at the top of the `Idle` list instead of dropping down. |
| One-click Voice Agent switch | `[data-testid="agy-voice-switch-here-button"]` | None | Keeps the Voice Agent button mounted inside the current conversation's composer bar when a Voice Agent session is active in another thread, ending the previous session and activating Voice Agent mode in the current thread in one click while lifting the floating voice dock cleanly above the composer box so they never overlap. |
| Full Zoom and Live Hot-Reload shortcuts | `window:zoom-*` / `agy-sidebar-toggle:reload-window` / `agy-sidebar-toggle:get-live-preload-sync` | `Ctrl++`, `Ctrl+-`, `Ctrl+0`, `Ctrl+R` | Restores `Ctrl++` / `Ctrl+=` (`Zoom In`), `Ctrl+-` (`Zoom Out`), `Ctrl+0` (`Reset Zoom`), and `Ctrl+R` / `Ctrl+Shift+R` / `F5` (`Reload`), adds `Reload` inside the `View` menu, invalidates main-process `app.asar` disk caches via `process.noAsar`, and sync-loads fresh preload/main payloads on `Ctrl+R` without quitting Antigravity. |
| Side-panel layout fix | `[data-side-panel-focus-scope="true"] > div[data-active-tab-id]` | None | Scopes window-control right padding strictly to the outer side-panel tab header so inner tab content wrappers (`VHc`) never render a blank 222px right column. |
| Automations column header alignment | `[data-testid="sidecar-list"] [data-testid="automation-group"]` | None | Restores `display: grid` inside `@container automation-list (width >= 640px)` (omitted from Antigravity's `compiled_tailwind.css`) so `Next run` and `Last run` headers align directly above their `150px` data columns instead of bunching beside `Scheduled`. |
| Custom Run Now for `exact_schedule.py` sidecars | `[data-testid="agy-sidecar-detail-run-now"]`, `[data-testid="agy-automation-run-now"]`, `[data-testid="agy-sidecar-action-run-now"]` | None | Adds native-matched `Run Now` controls across the Automations detail header, list rows, and 3-dot action menus for any user sidecar backed by `exact_schedule.py`, spawning `<python> -u exact_schedule.py --trigger-now` via main-process IPC (`agy-sidebar-toggle:run-exact-schedule-now`) and appending all output directly to `~/.gemini/antigravity/sidecar_data/<sidecarId>/logs/sidecar.log`. |
| Changelog and Search logo menu items | `[data-testid="app-logo-menu"]`, `[data-testid="app-logo-menu-search"]`, `[data-testid="title-menu-bar-option"]` | None | Injects a native-matched `Search` (`Ctrl+K`) item directly above `File` (or `New Conversation` when `swapSearchAndNewConversation` is disabled and `logoMenuNewConversation` is enabled) and a `Changelog` item directly below `Version X.Y.Z` inside the redesigned top-left Antigravity logo dropdown (`[data-testid="app-logo-menu"]`), while keeping `Changelog` support on the legacy `Antigravity` top-bar dropdown. |
| Day-1 updater rollout & auto-repatch | `x-user-staging-id` / `before-quit-for-update` / `will-quit` | None | Pins `%APPDATA%\Antigravity\.updaterId` and `autoUpdater.requestHeaders` to Cohort #1 (`0.000000023%` rollout bucket) so staged updates (such as 10% rollouts) arrive immediately on day 1, and spawns a background re-patcher when installing updates so customizations persist across app upgrades. |
| Native `/compact` slash command | `enable-compact-slash-command` / `[data-testid="context-usage-compact-button"]` | `/compact` | Injects `enable-compact-slash-command` into `CascadeConfig` while leaving Antigravity's native default context window untouched and keeping `enable-context-usage-indicator` turned off by default. |
| Onyx sidebar attention & inline code polish | `.agy-sidebar-row`, `code:not(pre code)` | None | Elevates unread and pending-approval thread titles in the Onyx sidebar without breaking `--row-bg` hover action gradients, tints pending user approvals in native `--warning` amber, and styles inline markdown code tokens as soft borderless pills without affecting `<pre>` code blocks. |
| Horizontal bottom terminal drawer | `enable-bottom-terminal-panel` / `terminalPlacement: "bottomPanel"` | `Ctrl+J`, `` Ctrl+` `` | Unlocks the horizontal `#bottom-terminal-panel` drawer beneath the chat column (`enable-aux-pane-redesign`, `enable-jetbox-terminal-v2`, `enable-bottom-terminal-panel`) and seeds `terminalPlacement` to `bottomPanel` (`UserSettings.terminalPlacement = 2` via `jetboxWriteState`) once on first run while keeping `Settings -> Appearance -> Terminal -> Terminal Placement` editable and keeping `[data-testid="voice-dock"]` tracking drawer resizes. |
| Conversation forking & `/btw` side tabs | `enable-conversation-forking` / `enable-side-question-rework` | `/btw` | Enables branching conversations from the latest or any historical step (`enable-fork-at-historical-step`), forking directly into an isolated git worktree (`enable-fork-in-new-worktree`), and opening `/btw` side questions in dedicated `sidePanelV2` tabs (`enable-side-question-rework`). |
| Curated feature flags & Developer tab | `jetski.developer.customFlagOverrides` | None | Enables the `/compact` slash command (`enable-compact-slash-command`), the `Running` resource manager tab in Settings (`enable-resource-manager`), the floating conversation step timeline navigator (`enable-conversation-navigator` + `enable-conversation-navigator-chapter-titles`), inline ghost-text prompt autocomplete (`enable-input-autocomplete`), upgraded markdown tables (`markdown-table-v2`), and the `Developer` settings tab (`enable-developer-mode`), while keeping `enable-context-usage-indicator` disabled (`false`) by default. |

---

## Architecture

```mermaid
flowchart LR
    CLI["manage-mod.cjs"] --> Codec["src/asar-codec.cjs"]
    Codec --> Backup["app.asar.sidebar-toggle.backup"]
    Codec --> Unpack["Unpack Chromium Pickle Header"]
    Unpack --> MainPatch["Inject src/payload-main.js -> dist/main.js"]
    Unpack --> PreloadPatch["Inject src/payload-preload.js -> dist/preload.js"]
    MainPatch --> Hash["Recompute 4 MB Block & File SHA-256 Hashes"]
    PreloadPatch --> Hash
    Hash --> Repack["Write Patched resources/app.asar"]
    MainPatch -. "IPC: agy-sidebar-toggle:*" .-> Config["%APPDATA%/Antigravity/sidebar-toggle-config.json"]
    PreloadPatch -. "storage:update-items" .-> AppStorage["%APPDATA%/Antigravity/app_storage.json"]
```

---

## Project structure

| Path | Purpose |
| :--- | :--- |
| `manage-mod.cjs` | CLI entry point supporting `status`, `install`, `verify`, and `restore` operations with automatic path discovery and lock detection. |
| `config.json` | Patch metadata, default collapse state, keyboard shortcut binding, and persistent config filename. |
| `src/asar-codec.cjs` | Pure Node.js Chromium Pickle binary parser and writer that unpacks `app.asar`, validates injected JS syntax with `vm.Script`, updates file offsets, and recalculates SHA-256 integrity hashes. |
| `src/payload-main.js` | Main-process Electron IPC module appended to `dist/main.js` that handles `agy-sidebar-toggle:get-config` and `agy-sidebar-toggle:save-config`. |
| `src/payload-preload.js` | Preload DOM controller appended to `dist/preload.js` that injects layout CSS, mounts header buttons via `MutationObserver`, wires `Reset Zoom` and `Changelog`, and synchronizes state. |

---

## Installation and usage

### Option 1. Install from a GitHub release archive

Download `antigravity-customization-patch.zip` from the [Releases](https://github.com/Yeamin-Sheikh/Antigravity-customization/releases) page, extract it, and run:

```powershell
node manage-mod.cjs install
```

### Option 2. Clone and run from source

```powershell
git clone https://github.com/Yeamin-Sheikh/Antigravity-customization.git
cd Antigravity-customization
node manage-mod.cjs install
```

### CLI commands

Check installation status, Antigravity bundle version, and Electron ASAR fuse state:

```powershell
node manage-mod.cjs status
```

Apply or update the patch (close Antigravity Desktop first if `app.asar` is locked by the running process):

```powershell
node manage-mod.cjs install
```

Verify ASAR header offsets, SHA-256 block hashes, and payload JavaScript syntax:

```powershell
node manage-mod.cjs verify
```

Restore the original unpatched `app.asar` from `resources/app.asar.sidebar-toggle.backup`:

```powershell
node manage-mod.cjs restore
```

---

## Configuration reference

Edit `config.json` before running `node manage-mod.cjs install` to customize default behavior:

| Key | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `modName` | `string` | `"antigravity-sidebar-toggle"` | Identifier written to patch metadata. |
| `version` | `string` | `"1.10.27"` | Semantic version of the patch payload. |
| `features` | `object` | `{ usageLimitPill, voiceLiveButton, changelogMenuItem, windowsTitlebarRedesign, swapSearchAndNewConversation, sidebarNavCollapse, headerSettings, viewInFileExplorer, contextUsageIndicator, exactScheduleRunNow, conversationForking }` | Per-feature boolean toggles controlling which UI hooks, styles, and flag overrides are active (`automationsLayoutFix` is disabled by default on Antigravity `2.37.0+`). |
| `collapsedByDefault` | `boolean` | `true` | Starts the top menu bar and 3-item sidebar navigation section collapsed on first launch. |
| `shortcutKey` | `string` | `"m"` | Key combined with `Ctrl+Alt` (`Ctrl+Alt+M`) to toggle the menu bar and sidebar navigation section. |
| `preferencesFileName` | `string` | `"sidebar-toggle-config.json"` | JSON file saved under `%APPDATA%\Antigravity\` to persist collapse state across restarts and updates. |
| `marker` | `string` | `"AGY_SIDEBAR_NAV_TOGGLE_MOD"` | Delimiter comment used to make repeated `install` runs idempotent. |

---

## Technical internals

### 1. Chromium Pickle ASAR repacking and SHA-256 integrity recalculation

Electron stores `resources/app.asar` using an 8-byte outer size prefix (`[4, headerPickle.length]`), an inner 4-byte string-length prefix, a 4-byte aligned JSON directory tree, and concatenated file payloads. When `src/asar-codec.cjs` modifies `dist/main.js` and `dist/preload.js`, it recomputes:

- The full-file SHA-256 digest (`integrity.hash`) for each modified entry.
- Every 4 MB chunk digest inside `integrity.blocks`.
- All byte `offset` and `size` fields across the entire ASAR directory tree.

Before writing to disk, `src/asar-codec.cjs` compiles both patched files in memory using `new vm.Script()` so syntax errors can never corrupt `app.asar`.

### 2. Window drag regions and native title-bar overlay clearance

When the 35px `[data-testid="title-menu-bar"]` row is collapsed, the 40px workspace header row moves to `top: 0`, overlapping Windows' native `titleBarOverlay` caption buttons (`Minimize`, `Maximize`, `Close`). `src/payload-preload.js` applies `-webkit-app-region: drag` to the exposed header bar, keeps interactive buttons set to `-webkit-app-region: no-drag`, and dynamically reserves `padding-right: calc(100vw - var(--window-controls-left, calc(100vw - 138px)) + 8px)` on whichever panel sits at the top-right edge of the window.

### 3. Reapplying after Antigravity updates

When Antigravity Desktop installs an update, the installer replaces `resources/app.asar` with a fresh archive. Your saved state in `%APPDATA%\Antigravity\sidebar-toggle-config.json` and `localStorage` is preserved automatically. Run `node manage-mod.cjs install` once after updating to re-patch the new build.

---

## Release history

| Version | Highlights |
| :--- | :--- |
| `1.10.27` | Updated for Antigravity Desktop `2.38.0` (`f_0008b1`): enhanced Antigravity `2.38.0`'s new native icon-only `[data-testid="context-usage-indicator"]` ring with a live `tabular-nums` percentage label (`42%` / `~42%` after compaction) synced from its native `aria-label` via a lightweight attribute `MutationObserver`, widened the native button into a clean `24px` pill via `:has([data-agy-cw-native-label="true"])` while keeping our `Compact context` button inside the native `[data-testid="context-usage-panel"]` popover, and stripped the removed `enable-context-usage-indicator` flag from `jetski.developer.customFlagOverrides`. |
| `1.10.26` | Added `windowsTitlebarRedesign` (`config.json` + `src/payload-preload.js`) so the top-left Antigravity logo dropdown stays active locally even when Google disables the server-side `windows-titlebar-redesign` Mendel experiment: strips `runtimeGating.customFlag === "windows-titlebar-redesign"` from `titlebarComponent`, `desktopWindow`, and `sidebarComponent` across `FeatureProvider` (`jwa`) and live `FeatureManager` (`Doa`) instances while preserving `Electron` + `windows`/`linux` host/OS gating, evicts cached evaluations, bumps `jwa`'s refresh state hook so `[data-testid="app-logo-menu-trigger"]` and `umb()`'s 46 px `titleBarOverlay` height activate immediately across 5-minute Mendel polls, syncs `windows-titlebar-redesign` in `jetski.developer.customFlagOverrides`, and adds a `Search` (`Ctrl+K`) fallback at the top of the legacy `Antigravity` menu bar dropdown when `[data-testid="title-menu-bar"]` is rendered. |
| `1.10.25` | Added `swapSearchAndNewConversation` (`config.json` + `src/payload-preload.js`) and replaced the 3-line sidebar collapse icon: hid native `[data-testid="sidebar-search-button"]` via CSS while keeping it mounted for click delegation, mounted a native `ChatAddOnIcon` one-click New Conversation button (`[data-testid="header-new-conversation-button"]`, `Ctrl+N` fallback) in its exact top-left slot, moved `Search` (`Ctrl+K` hint, `[data-testid="app-logo-menu-search"]`) directly above `File` inside `[data-testid="app-logo-menu"]` with 20ms post-dismissal focus-safe triggering, and replaced the static 3-line `MenuIcon` on `[data-testid="sidebar-nav-collapse-toggle"]` with Antigravity's native Material Symbols `VisibilityOffIcon` (slashed eye when hidden) and `VisibilityIcon` (open eye when visible) that flip live on every toggle. |
| `1.10.24` | Added `logoMenuNewConversation` (`config.json` + `src/payload-preload.js`): injects a native-matched Base UI `New Conversation` `menuitem` (`[data-testid="app-logo-menu-new-conversation"]`) directly above `File` inside the redesigned top-left Antigravity logo dropdown (`[data-testid="app-logo-menu"]`), activating `[data-testid="new-conversation-button"]` directly (or falling back to `Ctrl+N` when the sidebar is closed) with hover `data-highlighted` state and capture-phase click deduplication. |
| `1.10.23` | Updated for Antigravity Desktop `2.37.0` and the `windows-titlebar-redesign` rollout: disabled `automationsLayoutFix` in `config.json` (and `DEFAULT_FEATURES`) because `2.37.0` natively fixed `@min-[640px]/automation-list:grid` in `compiled_tailwind.css`; tagged `html[data-agy-logo-menu="true"]` when `[data-testid="app-logo-menu-trigger"]` is present so `sidebarNavCollapse` skips legacy 30px/35px top-bar hiding, manual 138px `- [] X` right-padding overrides, and drag-region overrides without clashing with native `windowControlsReservePx: 138` and `heightPx: 46`; updated `mountUsageLimitPill()` to use the `pane-titlebar-toolbar` fast path under `windows-titlebar-redesign`; and updated `changelogMenuItem` (`injectChangelogMenuItem()` plus `pointerdown`/`click`/`keydown` fast-path triggers) to inject a native-matched Base UI `Changelog` `menuitem` below `Version X.Y.Z` inside the portaled `[data-testid="app-logo-menu"]` dropdown while preserving legacy `[data-testid="title-menu-bar"]` support. |
| `1.10.22` | Updated for Antigravity Desktop `2.36.0` compatibility: added `isPrimaryConversationComposerFooter()` / `queryPrimaryComposerFooters()` in `src/payload-preload.js` so `voiceLiveButton` and `contextUsageIndicator` ignore the secondary `.agy-composer-footer` introduced in `2.36.0` for Feeds, Teammate chat (`[data-testid="chat-composer-send-wrapper"]`), and the aux-pane floating composer (`[data-testid="aux-pane-floating-composer"]`), and verified all 10 active features against `2.36.0` (`f_0001a3` and `compiled_tailwind.css` `f_0001a1`). |
| `1.10.21` | Hardened `exactScheduleRunNow` and Automations section headers: fired `[data-testid="agy-sidecar-action-run-now"]` on capture-phase `pointerdown`/`mousedown` (with 600ms deduplication) so Base UI dropdown dismissal never swallows 3-dot menu clicks, restored the `Scheduled` / `Next run` / `Last run` section headline plus live next/last run timestamps on `exact_schedule.py` rows in `[data-testid="sidecar-list"]`, expanded `DEFAULT_MAIN_SLOT_SIZE` to `96 KB` and `DEFAULT_PRELOAD_SLOT_SIZE` to `320 KB` in `src/asar-codec.cjs`, and paired `exact_schedule.py` with single-instance `daemon.pid` + parent-PID liveness guards and `--trigger-now` launch confirmation. |
| `1.10.20` | Added `exactScheduleRunNow` (`config.json`, `src/payload-main.js`, `src/payload-preload.js`) for Antigravity Desktop `2.35.2`: mounts native-matched `Run Now` controls in the Automations detail header (`[data-testid="agy-sidecar-detail-run-now"]`), list rows (`[data-testid="agy-automation-run-now"]`), and 3-dot kebab menus (`[data-testid="agy-sidecar-action-run-now"]`) for any user sidecar backed by `exact_schedule.py`, executing `exact_schedule.py --trigger-now` via `agy-sidebar-toggle:run-exact-schedule-now` and writing command stdout/stderr straight into `~/.gemini/antigravity/sidecar_data/<sidecarId>/logs/sidecar.log` alongside the active sidecar daemon's output. |
| `1.10.19` | Fixed `ReferenceError: fiber is not defined` inside `getFooterConversationInfo()` in `src/payload-preload.js` (introduced in `v1.10.17` when capturing `cachedFeatureProviderFiber` during fiber traversal where the loop variable is `curr`), which aborted `syncCustomContextUsageIndicators()` whenever a composer footer walked up through `FeatureProvider` (`sqa`) and hid the composer context window ring. |
| `1.10.18` | Updated for Antigravity Desktop `2.35.0` compatibility: fixed `sidebarNavCollapse` hiding of the new 30px top menu bar wrapper (where `[data-testid="title-menu-bar"]` is now nested inside `div.flex-1.min-w-0` under `.agy-shell > div.shrink-0`), updated `headerSettings` CSS and `tagStructuralTargets()` to walk past `2.35.0`'s optional inner flex wrapper around `[data-testid="settings-button"]`, and avoided double right margin in `mountUsageLimitPill()` when `[data-testid="legacy-window-controls-reserve"]` is present. |
| `1.10.17` | Unlocked Antigravity's native conversation forking UI on external release builds (`2.34.0`): added `enableNativeConversationForking()` in `src/payload-preload.js` to patch `conversationView.feature` (`conversationForkingEnabled`, `conversationForkingHistoricalStep`, `conversationForkingNewWorktree`) directly on `FeatureManager` (`tna`) and `FeatureProvider` (`sqa`), evict cached `conversationView` evaluations, and trigger a one-time `sqa` context refresh so the native `Fork >` submenu (`Fork in Current Workspace` and `Fork in Shared Workspace` for git repos) renders in sidebar 3-dot conversation menus, pane header menus, and per-message fork toolbars even when `canApplyDeveloperOverrides` is `false`. |
| `1.10.16` | Added standalone `conversationForking` toggle in `config.json` (`true`), enabling `enable-conversation-forking`, `enable-fork-at-historical-step`, and `enable-fork-in-new-worktree` in `jetski.developer.customFlagOverrides` independently without turning on `curatedFeatureFlags`, and cleanly removing those 3 flags if toggled back off. |
| `1.10.15` | Disabled `performanceMode` in `config.json` (`false`), restoring Antigravity Desktop's native animations, smooth scrolling, glass `backdrop-filter` surfaces, and default Chromium motion behavior without `--force-prefers-reduced-motion`, and verified on Antigravity Desktop `2.34.0`. |
| `1.10.14` | Enabled `performanceMode` in `config.json`: adds `app.commandLine.appendSwitch('force-prefers-reduced-motion')` in `src/payload-main.js` before `app.whenReady()` so Chromium enforces reduced motion strictly inside Antigravity Desktop without altering Windows Animation Effects, and upgrades `src/payload-preload.js` to strip 20px-40px `surface-glass` `backdrop-filter` blur while applying Antigravity's native solid `var(--card)` fallback. |
| `1.10.13` | Cut patch CPU overhead across `src/payload-preload.js`: throttled both `MutationObserver` loops (`180ms` main world and `200ms` preload) while keeping instant `pointerdown` fast paths on `conversation-kebab` and `title-menu-bar`, cached fiber walks and `localStorage` flag JSON parsing, added state-reference memoization for `computeContextWindowSummaryForConvo`, gated redundant Usage Limit pill re-renders, throttled voice dock reflow checks, tightened sidebar `:has(> [data-testid="settings-button"])`, and added an opt-in `performanceMode` toggle in `config.json`. |
| `1.10.12` | Re-enabled `automationsLayoutFix` in `config.json` after confirming Antigravity `2.33.0` still leaves `Next run` and `Last run` headers unaligned beside `Scheduled`. |
| `1.10.11` | Disabled `automationsLayoutFix` in `config.json` so Antigravity `2.33.0`'s native Automations column layout can be inspected directly without CSS grid injection. |
| `1.10.10` | Re-enabled `sidebarNavCollapse` and `headerSettings` in `config.json` (restoring the top-left hamburger toggle that collapses/expands the top menu bar plus `New Conversation`, `Automations`, and `Customizations`, `Ctrl+Alt+M`, and moving `Settings` to the top-left header while hiding the bottom sidebar footer), verified all six target selectors in Antigravity `2.33.0`, and set the initial collapse state to collapsed. |
| `1.10.9` | Audited the Usage Limit component and all active patches against Antigravity `2.33.0`: fixed `fetchQuotaGroups()` calling `cloudCodeService.retrieveUserQuotaSummary(undefined, forceRefresh)` against `2.33.0`'s single-arg `retrieveUserQuotaSummary(forceRefresh)` signature (which previously kept `forceRefresh` stuck at `false` on `Refresh`, click, hover, and reset expiry), added monotonic request ordering and in-flight forced-refresh deduplication, added `Hydrogen`, `Neon`, `Helium`, `Lithium`, and `Orchestrator` model/sub-tier detection, aligned Gemini exhaustion swap precision (`basisPoints <= 0`) with `formatQuotaPct` so `0.40%` left no longer swaps prematurely to Claude/GPT, preserved multi-group row pairing (`5h` above `Weekly` per group), fixed `ensureCoreContexts()` loop early-return before finding `cachedTrajectoriesContext`, and raised fiber traversal depth to `120` plus `[data-testid="voice-pill"]` detection for `voiceLiveButton`. |
| `1.10.8` | Fixed the context usage ring not appearing when `inlineAutocomplete` is `false`: `inspectFiberAncestors()` (`ensureCoreContexts`) now collects `cachedTrajectoriesContext` (`AA.Provider`), `cachedOptimisticTrajectory`, `agentService`, and `buildBindings.contextUsageIndicator = { enabled: true }` regardless of `inlineAutocomplete`, `getFooterConversationInfo()` raises its React fiber traversal cap from `50` to `250` with `ensureCoreContexts()` fallback so `AA.Provider` is reached cleanly, `syncCustomContextUsageIndicators()` calls `observeTrajectoryStateUpdates()` and places the ring before `[data-tooltip-id="input-send-button-record-tooltip"]` / voice controls / Send, and `isContextUsageIndicatorEnabled()` reads `storageService` as fallback alongside synchronous first-load storage sync. |
| `1.10.7` | Enabled `contextUsageIndicator` in `config.json`, added preload syncing in `initSidebarToggleMod()` (`src/payload-preload.js`) so `'enable-context-usage-indicator': true` is set in `jetski.developer.customFlagOverrides` even when `curatedFeatureFlags` is `false` and `agy.contextIndicatorEnabled.v1` clears the prior `v1.9.9` `contextUsageIndicatorEnabled: false` migration, and updated `syncCustomContextUsageIndicators()` to mount `[data-testid="context-usage-indicator"]` via `findComposerRightActionTarget()` so it stays in the right-hand action cluster next to Voice/Send and never falls into `[data-testid="model-selector-trigger"]`. |
| `1.10.6` | Added `automationsLayoutFix` (`config.json` + `ensureStylesInjected` in `src/payload-preload.js`) to fix the `Automations` column header alignment bug in Antigravity `2.32.2`, where `compiled_tailwind.css` omitted `@min-[640px]/automation-list:grid` and caused `Next run` and `Last run` headers to bunch beside `Scheduled 1` instead of aligning over their `150px` columns. |
| `1.10.5` | Extended `viewInFileExplorer` (`resolveConversationOpenTarget`) so local `No Project` threads with an existing `~/.gemini/antigravity/brain/<cascadeId>` folder show `View in File Explorer` pointing directly to that thread folder (checked synchronously via `agy-sidebar-toggle:resolve-thread-folder` in `src/payload-main.js`), while explicitly attached local project folders behave identically, Cloud threads connected to a GitHub repository show `Show in GitHub` (`[data-testid="conversation-open-github-menu-item"]` opening via `shell:open-external`), and Cloud threads without a local folder or GitHub repository show neither option. |
| `1.10.4` | Fixed the `#agy-usage-limit-popover` `Refresh` button not responding to clicks: added `-webkit-app-region: no-drag !important` so clicks above the top header/toolbar band are not intercepted as window drags, kept the popover header and `Refresh` button persistent while only updating `.agy-up-body` so background/hover refreshes never tear out the button mid-click, and routed `Refresh` through `triggerPillQuotaRefresh` with `Refreshing...` / `Updated` state feedback. |
| `1.10.3` | Enabled `viewInFileExplorer` (`[data-testid="conversation-open-folder-menu-item"]`) in `config.json` so clicking the 3-dot conversation menu restores the `View in File Explorer` item for threads linked to local project folders. |
| `1.10.2` | Fixed duplicate/misplaced `[data-testid="agy-voice-switch-here-button"]` inside `[data-testid="model-selector-trigger"]` during active streaming in Antigravity `2.32.0`: `findNativeVoiceControlInFooter()` now detects native Voice Agent buttons regardless of `[data-testid="voice-live-pill"]` wrapper, and `findComposerRightActionTarget()` targets the right-hand Send/Stop action cluster and never inserts into the left model selector. |
| `1.10.1` | Added `formatQuotaPct` so `[data-testid="header-usage-limit-pill"]` and `#agy-usage-limit-popover` display quota percentages with up to two fractional decimal places (such as `97.53%`) whenever `remainingFraction` carries sub-percent precision, while clamping 32-bit float noise and keeping exact integers (`100%`, `0%`) free of `.00`. |
| `1.10.0` | Updated for Antigravity Desktop `2.32.0` with per-feature `features` toggles in `config.json`. Currently enables only three items: `[data-testid="header-usage-limit-pill"]` (now force-refreshes with ring spin on **left-click** and on **mouse hover** with a 1s cooldown), the bottom composer Antigravity Live / Voice Agent button (`syncVoiceAgentSwitchButtons` + `voice-dock` lift), and the top-left `Antigravity -> Changelog` menu item. All other sidebar collapse, settings move, shortcuts, and curated feature-flag overrides are turned off (with one-time cleanup of legacy `jetski.developer.customFlagOverrides` entries). |
| `1.9.11` | `[data-testid="header-usage-limit-pill"]` now swaps to the third-party `Claude and GPT models` 5h and weekly buckets when Gemini's 5-hour or weekly quota reaches 0%, marked with a violet `Claude/GPT` tag, a violet border, `data-provider="third-party"`, and a hover tooltip. It switches back to Gemini automatically on the first quota refresh after Gemini resets. |
| `1.9.10` | Fixed duplicate weekly quota values in `[data-testid="header-usage-limit-pill"]` when `Gemini 4 Carbon` or `Gemini 4 Argon` is selected (`selectedModel.quotaInfo` no longer overwrites the 5-hour bucket resolved from `quotaGroupsCache`), sorted `#agy-usage-limit-popover` rows so `5h limit` appears above `Weekly limit` within each model group to match the pill's `5h | Weekly` layout, widened `#agy-usage-limit-popover` to `364px` so `Claude and GPT models (Weekly limit)` renders without ellipsis truncation, and added throttled `forceRefresh` quota polling whenever an active bucket's reset countdown reaches `<1m`. |
| `1.9.9` | Turned off `enable-context-usage-indicator` (`false` default with one-time migration from older installs), removed the custom `256K / 500K / 1M` compaction threshold override UI and `CheckpointConfig.maxTokenLimit` overrides so all threads use Antigravity's native default context window, purged legacy `agy.contextWindowLimit*.v1` keys from `localStorage` and `app_storage.json`, and prevented open footer menus from stacking behind popovers. |
| `1.9.8` | Unlocked the horizontal bottom terminal drawer (`enable-bottom-terminal-panel`, `enable-aux-pane-redesign`, `enable-jetbox-terminal-v2`, and one-time `terminalPlacement: "bottomPanel"` protobuf seeding via `settingsProvider.setPrefValue` for `Ctrl+J` / `` Ctrl+` ``) with live `[data-testid="voice-dock"]` height tracking, and enabled conversation forking (`enable-conversation-forking`, `enable-fork-at-historical-step`, `enable-fork-in-new-worktree`) plus `/btw` side-question tabs (`enable-side-question-rework`). |
| `1.9.7` | Added full `Ctrl+R` live hot-reload and main-process `app.asar` disk cache invalidation (`process.noAsar` raw NTFS ASAR reader, `agy-sidebar-toggle:get-live-preload-sync` sandboxed preload bridge, idempotent `payload-main.js` live re-evaluation, and expanded `64 KB` / `256 KB` ASAR slots) so edits to `payload-preload.js`, `payload-main.js`, `config.json`, or `app.asar` take effect immediately on `Ctrl+R` without quitting Antigravity. |
| `1.9.6` | Scoped `256K / 500K / 1M` context window limits per conversation (`256K` default, persisted via `app_storage.json` across ephemeral loopback ports), matched Onyx sidebar attention rows cleanly without `--row-bg` hover washout, added Gemini 4 Carbon & Argon quota bucket matching, hardened lexer-safe ASAR slot locking so live `Ctrl+R` reloads and cold boots never shift byte offsets, and resolved 15 Carbon audit items across preload hooks and CSS selectors. |
| `1.9.5` | Adapted top-right header cluster and window-control selectors for Antigravity Desktop `2.31.0` (restoring the `[data-testid="toggle-aux-sidebar"]` Side Panel button and preventing `- [] X` overlap after `.top-0` was removed from the floating header cluster), mounted the `[data-testid="header-usage-limit-pill"]` Usage Limit pill beside `- [] X` on `[data-testid="title-menu-bar"]` when the 35px top menu bar is open, and deduplicated the Usage Limit pill across split panes so only a single pill renders in the top-rightmost pane. |
| `1.9.4` | Adapted for Antigravity Desktop `2.30.0` (`f_0000ca`): restored `[data-testid="context-usage-indicator"]`, `[data-testid="context-usage-panel"]`, and the `Context and Quota Indicator` setting after `buildBindings.contextUsageIndicator` was omitted from `2.30.0`'s external bundle, synced custom flag writes with `2.30.0`'s `installCustomFlagOverridesSync()` (`agy-flag-overrides-write`) in `dist/preload.js`, and forced `enable-voice-remote-control: false` alongside `enable-voice-remote: false`. |
| `1.9.3` | Added a segmented `256K / 500K / 1M` compaction threshold selector pill inside the Context Window popover, fixed `Ctrl+R` live hot-reloading of `src/payload-preload.js`, and hid the Gemini Live voice button on Cloud conversations. |
| `1.8.8` | Fixed `enable-input-autocomplete` on external desktop builds by bypassing the `applyFirst` (`userCohort: "external"`) rule that overwrote `applyAll`'s `disableInlineCompletion: false` in `oka()`, and wrapped `agentService.getAgentInputCompletion` with a local context-aware ghost-text completion fallback when `language_server.exe`'s `GetInputCompletion` returns `{}` due to `IsGoogleEnvironment === false`. |
| `1.8.7` | Verified compatibility with Antigravity Desktop `2.29.1`, enabled curated feature flags by default (`enable-voice-remote` for Antigravity Live on cloud projects, `enable-context-usage-indicator` with `contextUsageIndicatorEnabled`, `enable-resource-manager`, `enable-conversation-navigator`, `enable-conversation-navigator-chapter-titles`, `enable-input-autocomplete`, `markdown-table-v2`, and `enable-developer-mode`), and hardened the post-update auto-repatcher hook on `will-quit` when a staged update is pending. |
| `1.8.6` | Pinned `%APPDATA%\Antigravity\.updaterId` and `autoUpdater.requestHeaders['x-user-staging-id']` to Cohort #1 (`00000000-0000-5000-8000-000000000001`, `0.000000023%` rollout bucket) for immediate day-1 update delivery and added detached post-update auto-repatching. |
| `1.8.5` | Added middle-click and `Alt+Click` force-refresh with a ring spin animation on the top-right `[data-testid="header-usage-limit-pill"]` Usage Limit pill, and fixed sidebar sorting so newly finished conversations (and cloud conversations missing `lastUserInputTime`) stay at the top of the `Idle` list instead of dropping to the bottom. |
| `1.8.4` | Removed the duplicate Voice Agent switch button from `[data-testid="voice-dock"]` when the composer footer is present, and automatically lifted `[data-testid="voice-dock"]` above the composer box (`ResizeObserver` + React state sync) so it never covers `Turbo` or the composer controls. |
| `1.8.3` | Restored the other 2 model quota buckets (Claude / other non-Gemini 5-hour and weekly limits) inside the `#agy-usage-limit-popover` hover/click breakdown popover while keeping the top-right `[data-testid="header-usage-limit-pill"]` strictly locked to Gemini's 5-hour and 7-day limits, and widened `#agy-usage-limit-popover` to `300px` so row titles fit without ellipsis truncation. |
| `1.8.2` | Fixed `View in File Explorer` click activation across Electron's `contextIsolation: true` boundary (using DOM attributes, `postMessage`, and capture-phase click listeners instead of `CustomEvent.detail`) and added native Base UI `data-highlighted` / focus hover transitions. |
| `1.8.1` | Filtered the top-right `[data-testid="header-usage-limit-pill"]` indicator strictly to Gemini's 5-hour and 7-day (weekly) quota buckets, excluding Claude and other non-Gemini model buckets. |
| `1.8.0` | Added the weekly usage limit alongside the 5-hour usage limit inside the top-right `[data-testid="header-usage-limit-pill"]` indicator, and fixed the top-right `[data-testid="pane-titlebar-toolbar"]` padding when the 35px top menu bar is collapsed on the New Conversation / Home screen so Windows' native `- [] X` overlay buttons never overlap the Usage Limit pill or `Open IDE` button. |
| `1.7.0` | Added a one-click Voice Agent switch button (`data-testid="agy-voice-switch-here-button"`) inside the composer bar (and `data-testid="agy-voice-dock-switch-here"` inside the floating voice dock) when a Voice Agent session is active in another conversation thread, automatically ending the previous thread's voice session and starting Voice Agent mode in the current conversation. |
| `1.6.0` | Added `View in File Explorer` to conversation 3-dot hover menus for local project threads, added an always-on `Usage Limit` pill to the left of the top-right `...` and `Open IDE` toolbar, and mapped `Ctrl++` / `Ctrl+=`, `Ctrl+-`, `Ctrl+0`, and `Ctrl+R` / `View -> Reload`. |
| `1.5.0` | Added a flush `Changelog` item below `Version 2.29.0` in the `Antigravity` dropdown menu (`https://antigravity.google/docs/changelog`). |
| `1.4.0` | Fixed Antigravity's broken `View -> Reset Zoom` menu item and bound `Ctrl+0` / `Ctrl+Numpad0` to `window:reset-zoom`. |
| `1.3.1` | Fixed a side-panel layout bug where inner tab containers (`VHc`) received right padding meant only for the outer 40px tab bar (`jIc`). |
| `1.3.0` | Added a top-header Settings icon button (`data-testid="header-settings-button"`) and hid the bottom sidebar Settings footer bar. |
| `1.2.0` | Unified the sidebar navigation collapse toggle and the 35px top menu bar toggle into a single flush `MenuIcon` button (`Ctrl+Alt+M`). |
| `1.0.0` | Initial release with ASAR codec, backup/restore pipeline, and persistent sidebar navigation collapse toggle. |
