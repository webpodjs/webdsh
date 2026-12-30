# @webdsh/dsh-editor

A text editor in the right Sidebar for the pod's files, and an `xdg-open` for the pod that opens files in it.

| Half | What it does |
|---|---|
| Host (`src/host`) | Writes `~/.webdsh/bin/xdg-open` (a node script, and the module beside it) and puts that directory first on the Host's `PATH`, so DeepSeek Harness's own opening of a file "in the system's text editor" (Settings, **Open settings file**: the profile's `cordis.patch.yml`) and the agent's commands find it. The command sends its argument and working directory over a unix socket (`~/.webdsh/editor.sock`) to the plugin, which resolves it to a regular file of the pod (a path, or a `file:` URL; other URLs and folders are refused, with xdg-open's exit codes) and sends the page an open message over the Host process's IPC channel (`src/shared.ts`). |
| Client (`src/client`) | A tab type of the right Sidebar (kind `webdsh-editor`, opened with `openContent` only, so DeepSeek Harness's previews keep the files they open). The page turns each open message into a `webdsh-editor:open` event on `window` (`web/src/editor.ts`); the plugin then leaves a global panel such as Settings for the Session on screen and opens the file there, one tab per file. The tab is CodeMirror with YAML and JSON highlighting, search, Save (and Mod-S) and Reload: it reads and writes the file with the page's `pod.fs`, asks before saving YAML or JSON that does not parse, takes in a change made elsewhere while nothing is unsaved and says so otherwise, and marks its chip while it has unsaved changes. |

The Client half reaches the pod through the page's `globalThis.__WEBDSH__.pod` (`src/client/page-pod.ts`).

## Limits

- A file opens in the Session on screen; with none (no Session selected), the page says to open one first.
- Content tabs do not survive a reload, as DeepSeek Harness's own do not; nothing asks before a tab with unsaved changes is closed.
- The Client bundle carries CodeMirror (about 120 kB gzipped), minified.

## Build and test

```sh
npm install
npm run build       # lib/index.js (Host), lib/client.js (Client bundle)
npm test
npm run typecheck
```
