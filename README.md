# Antigravity sidebar toggle mod

## Project overview

This utility patches the local Antigravity Desktop Electron archive at `resources/app.asar` to add two flush buttons in the top-left sidebar header next to the search button:

1. A unified hamburger menu toggle button (`data-testid="sidebar-nav-collapse-toggle"`, shortcut `Ctrl+Alt+M`) that hides or restores both the three-item sidebar navigation block (`New Conversation`, `Automations`, `Customizations`) and the 35px top application menu bar (`Antigravity`, `Workspace`, `View`, `Window`) together.
2. A top-header Settings icon button (`data-testid="header-settings-button"`) right beside the hamburger menu button that opens Settings while hiding the bottom Settings footer bar in the sidebar so the Conversations list extends all the way to the bottom edge.
3. A fix for Antigravity's broken `View -> Reset Zoom` menu item (and `Ctrl+0` shortcut), wiring it to the native `window:reset-zoom` Electron IPC handler.
4. A flush `Changelog` option inside the `Antigravity` top-bar dropdown menu right below the version number (`Version 2.29.0`) that opens https://antigravity.google/docs/changelog via `shell:open-external`.

## How it works

Antigravity Desktop packages its Electron main process and preload scripts inside `resources/app.asar`. Because the preload script runs with full DOM access in the renderer window and `ipcRenderer` access to the Electron main process, this tool injects two small modules into `app.asar`:

1. A main-process IPC handler appended to `dist/main.js` that reads and writes a JSON state file at `%APPDATA%\Antigravity\sidebar-toggle-config.json`.
2. A preload DOM controller appended to `dist/preload.js` that injects CSS rules for `html[data-agy-nav-collapsed="true"]`, watches the sidebar header with a `MutationObserver`, mounts the toggle button with `data-testid="sidebar-nav-collapse-toggle"` right beside `data-testid="sidebar-search-button"`, and syncs collapse state across `localStorage`, Antigravity's native `app_storage.json` (`storage:update-items`), and the main-process JSON config file.

Before modifying `app.asar`, the installer verifies that the Electron `EnableEmbeddedAsarIntegrityValidation` fuse is disabled on the binary, creates a full backup at `resources/app.asar.sidebar-toggle.backup`, recalculates SHA-256 block hashes for every modified file entry in the ASAR header, and compiles the patched scripts with `vm.Script` to catch syntax errors before writing to disk.

## File layout

| File path | Responsibility |
| :--- | :--- |
| `config.json` | Stores default settings including the default collapse state, keyboard shortcut key, preferences filename, and patch marker string. |
| `manage-mod.cjs` | Provides the command line entry point for installing, checking status, verifying integrity, and restoring the original archive. |
| `src/asar-codec.cjs` | Reads and repacks Electron ASAR archives, recalculates SHA-256 header integrity hashes, checks PE fuses, and validates JavaScript syntax. |
| `src/payload-main.js` | Defines the main-process IPC handlers for `agy-sidebar-toggle:get-config` and `agy-sidebar-toggle:save-config`. |
| `src/payload-preload.js` | Defines the preload script that injects flush collapse CSS, mounts the header toggle button, binds the keyboard shortcut, and persists state. |

## Command line usage

Run all commands from the project root directory.

Check the current installation and archive status:

```powershell
node manage-mod.cjs status
```

Apply the patch to Antigravity Desktop. Close Antigravity before running this command if the file is locked:

```powershell
node manage-mod.cjs install
```

Verify the patched ASAR header integrity and syntax:

```powershell
node manage-mod.cjs verify
```

Restore the original unpatched `app.asar` from the `.sidebar-toggle.backup` backup:

```powershell
node manage-mod.cjs restore
```

## Persistence and configuration

You can edit `config.json` before running `node manage-mod.cjs install` to customize the default behavior:

- `collapsedByDefault` sets whether both the three-item sidebar navigation block and the 35px top application menu bar start hidden on first launch. The default value is `true`.
- `shortcutKey` sets the key combined with `Ctrl+Alt` to toggle both sections together. The default value is `"m"`.
- `preferencesFileName` sets the JSON filename stored inside `%APPDATA%\Antigravity`. The default value is `"sidebar-toggle-config.json"`.
- `marker` sets the comment delimiter used to detect and replace existing patch blocks cleanly.

## Reapplying after application updates

When Antigravity Desktop installs an application update, the updater overwrites `resources/app.asar` with a fresh build. Your saved collapse preference in `%APPDATA%\Antigravity\sidebar-toggle-config.json` and `localStorage` remains intact. After an update finishes, run `node manage-mod.cjs install` once to re-patch the new `app.asar` archive.
