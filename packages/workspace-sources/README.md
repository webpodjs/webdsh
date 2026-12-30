# @webdsh/dsh-workspace-sources

The new Session's Add workspace in WebDSH: a list of the ways to add a workspace, instead of the folder dialog alone.

- **The new Session** (its workspace picker's Add workspace): a dialog lists Choose a folder of the pod (the in-app folder dialog, as before), then each source another package adds: Clone from GitHub ([github](../github/README.md)), Import a ZIP file and Import a folder ([transfer](../transfer/README.md)). The source chosen runs its own interaction and hands the folder it made to the picker, which adds it as a workspace as it adds a picked folder.
- **The other surfaces** (the workspace list's Add workspace, the workspace picker of a Session, the workspace dialogs): the in-app folder dialog at once, as before.

## Why it replaces the directory picker chooser

The Harness' directory picker chooser (row `directory-picker`, `@deepseek-ai/dsh-host-directory-picker-auto`) picks the native or the in-app dialog at boot and fills the four workspace surfaces' directory flows (`*.directoryFlow`, single slots) with it. In a pod it always picks the in-app one. The webdsh bundle turns the chooser off, inserts its in-app backend (`directory-picker-browse`, `@deepseek-ai/dsh-host-directory-picker-browse`, the `ctx.directoryPicker` the folder dialog lists through) directly, and this package fills the flows instead.

## The sources' slot

A source registers on `webdsh.workspace.source` (a list slot, `scope: 'root'`), declared in `src/client/workspace-source.ts`; a package that adds one keeps a copy of that file, so that it needs no import of this one. Its owner props:

- `listing`: the list shows; the source renders its rows with `row({ source, icon, label, onChoose })`. `onChoose` runs in the row's click (a file picker needs the click's user activation).
- `chosen`: the source chosen. The list closes and the source runs its own dialogs until it calls `onPicked(path)` (an absolute folder of the pod), `onCancel()` or `onError(message)`.
- `busy`: the picker is adding a folder; a source starts nothing meanwhile.

The built-in row's source id is `browse`.

The package is a DSH bundle: its `cordis.patch.yml` inserts the row `webdsh-workspace-sources` (`@webdsh/dsh-workspace-sources`), which the webdsh bundle mounts ([bundle](../bundle/README.md)). Its Host half does nothing.

## Build and test

```sh
npm install
npm run build
npm test
npm run typecheck
```
