# @webdsh/dsh-open-in-webcode

"Open a copy in WebCode" in the Session header: opens the Session's folder in [WebCode](https://github.com/webpodjs/webcode) at `https://code.webpod.top`, as a copy. Changes made in WebCode do not come back to the Session.

- **Chromium**: the folder is copied from the pod's files and handed to WebCode's handoff page (`@webpodjs/webcode-sdk` `open({ files })`), which asks the user before it imports them into a new folder of their own pod.
- **Other browsers** cannot hand files to a tab of WebCode (its isolation cuts the tab off from its opener), so the action clones the folder's `origin` remote there (`?repo=`); a folder without one cannot be opened.

The page must not send `Cross-Origin-Opener-Policy: same-origin`, or the handoff page cannot reach it.

The package is a DSH bundle: its `cordis.patch.yml` inserts the row `webdsh-open-in-webcode` (`@webdsh/dsh-open-in-webcode`), so a profile lists the package in its `bundles`; where the package is not installed, DSH skips the bundle and reports it rather than failing to start.

## Limits

- A copy leaves out `node_modules`, `.git`, symbolic links and files over 5 MB, and stops at 2000 files or 50 MB (`src/client/collect.ts`).
- Browsers open a tab only shortly after a click: a copy that takes more than 4 s waits for a second click on the same button.

The plugin reaches the pod through the page's `globalThis.__WEBDSH__.pod` (`src/client/page-pod.ts`). Its Host half does nothing.

## Build and test

```sh
npm install
npm run build
npm test
npm run typecheck
```
