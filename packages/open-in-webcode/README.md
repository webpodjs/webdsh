# @webdsh/dsh-open-in-webcode

"Open in WebCode" in the Session header: opens the Session's folder in [WebCode](https://github.com/webpodjs/webcode) at `https://code.webpod.top`, on the page's own pod where it can, as a copy otherwise.

- **On the page's pod** (Chromium, with WebPod 0.8.0 in the page): WebCode opens in a tab of its own and attaches to a share of the page's pod (`@webpodjs/webcode-sdk` 0.5 `openOnPod({ folder }, pod, { partition: "shared" })`, WebPod's `pod.share()`). It works on the same files as the Session, so changes on either side show on the other. WebCode starts its own server and terminals in the pod, and they end when the tab or the page goes. The tab is WebCode's own origin (`partition: "shared"`), with the user's own settings and extensions, not a site's partition of WebCode: WebCode takes pods there only from the origins its deployment lists (`https://dsh.webpod.top` by default).
- **When it cannot attach**, the action says why, by the SDK's error code:

  | Code | Why | Next click |
  |---|---|---|
  | `ECANCELED` | WebCode's tab was closed before it attached | WebCode on the pod again |
  | `EPERM` | the user chose Cancel in WebCode | WebCode on the pod again |
  | `EACCES` | WebCode's deployment does not take this site's pods | a copy |
  | `ETIMEDOUT` | WebCode's tab did not answer | a copy |
  | `ENOSYS`, others | an older WebCode, or another failure (its message) | a copy |
- **A copy, in Chromium** (a WebPod that cannot share its pod, or after a failed attach): the folder is copied from the pod's files and handed to WebCode's handoff page (`@webpodjs/webcode-sdk` `open({ files })`), which asks the user before it imports them into a new folder of their own pod.
- **Other browsers** cannot hand files or the pod to a tab of WebCode (the page's isolation, `Cross-Origin-Opener-Policy: same-origin`, cuts it off from the tabs it opens), so the action clones the folder's `origin` remote there (`?repo=`); a folder without one cannot be opened.

The page must not send `Cross-Origin-Opener-Policy: same-origin`, or neither WebCode's attach page nor its handoff page can reach it.

The package is a DSH bundle: its `cordis.patch.yml` inserts the row `webdsh-open-in-webcode` (`@webdsh/dsh-open-in-webcode`), so a profile lists the package in its `bundles`; where the package is not installed, DSH skips the bundle and reports it rather than failing to start.

## Limits

- On the pod, WebCode can use the pod's files, processes, network and host processes (the share's `WEBCODE_ALLOW`), as the Session's agent can. If the GitHub plugin has an account signed in, it goes with the share as WebCode's GitHub session (`openOnPod`'s `github`, read from the page's vault through `globalThis.__WEBDSH__.githubSession` each time WebCode's tab loads), to WebCode's origin only, which keeps it in that tab's memory: the Accounts menu and VS Code's GitHub extension have it. Signing out in WebCode leaves the page's account signed in.
- A copy leaves out `node_modules`, `.git`, symbolic links and files over 5 MB, and stops at 2000 files or 50 MB (`src/client/collect.ts`).
- Browsers open a tab only shortly after a click: a copy that takes more than 4 s waits for a second click on the same button.

The plugin reaches the pod, its files and its `share`, through the page's `globalThis.__WEBDSH__.pod`, and the GitHub account through `globalThis.__WEBDSH__.githubSession` (`src/client/page-pod.ts`). Its Host half does nothing.

## Build and test

```sh
npm install
npm run build
npm test
npm run typecheck
```
