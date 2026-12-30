# Architecture

WebDSH is DeepSeek Harness's two halves, split as DSH's desktop app splits them, with a pod where the desktop app has a Node process:

```
WebDSH page (the app's origin)
 ├─ DSH Client: the released web frontend (@deepseek-ai/dsh-web-frontend's dist/), unchanged
 │     └─ carrier: HTTP through the page's service worker → pod.fetch; WebSockets → pod.net.webSocket
 └─ WebPod pod (the execution origin's frame)
      └─ host process: node /opt/dsh/webdsh-host.mjs → DSH's Host plugin tree, its web application on 127.0.0.1:7860
```

## The Host tree

`pack/pack.mjs` installs the DSH release `dsh.json` names (`npm install --omit=dev --ignore-scripts`, Linux packages) into `.dsh-stage/` and packs it, with `host/`'s files at its root, into a read-only tree in host-exec's format (WebCode's `server/pack.mjs` writes the same): `dist/dsh-pack/dsh-tree.json`, its gzipped chunks of whole entries and an index. Left out: native code (`.node` files, prebuilt programs: WebPod's Node loads none; the addons it has bindings or stand-ins for are found by their paths), koffi (whose FFI library is native), source maps, type declarations, tests, LibreOffice (its Kit and its builds), the plugins a web deployment does not load (product analytics, tmux's context, computer use on Windows, the account screens the webdsh bundle turns off), the experimental Live Share and forge bundles, and the web frontend's files but its `index.html` (the page serves them). DSH's own `package.json` loses the dependencies left out, so its plugin manager does not offer them. Nested copies of a package identical to an earlier one become links to it.

The Host's start set comes first in the tree, in chunks of its own (`dsh-tree.json`'s `start`), the rest after it. It is the files the Host opens until it listens (`pack/start-set.txt`; `node pack/start-set.mjs` records it again, on Linux, running the Host under `strace` from an install of the release for the machine, on the Node the release asks for) and WebDSH's own packages.

The page serves the tree under `/dsh/`. From its start it gets the tree's index and its start set's chunks (from the Cache API, where it keeps them by their hashes, or downloaded), and adds the tree to the pod's host processes as soon as the pod is up and the index is in, before its data (`pod.hostExec.addTree` of a deferred tree): host processes see every file at `/opt/dsh` at once, the Host starts, and a read of a file whose chunk is not in yet waits for it. The other chunks load in the background, after the start set.

A download that fails (the network, a server error, or a 404 just after a deploy, while the site's new files have not reached every edge yet) is tried again after 1, 2, 4, 8 and 16 seconds, within the minute WebPod gives a part of a deferred tree to load. A chunk that is still not there after that fails the Host's read of it with EIO. When it is a 404, the page asks to be reloaded, because a deploy has replaced the build. A chunk whose download failed is downloaded again at the next read that needs it.

## The page's boot

`web/index.html` is the web frontend's `index.html` with two things ahead of its own head (`vite.config.ts`, `dshFrontend`), as the desktop app's web document has it:

1. the Client's boot gate, `globalThis.__DSH_BOOT_READY__`: the frontend's entry waits for it before it boots the Client;
2. `src/main.ts`, which at once
   - boots the pod (`guest: "on-demand"`, `hostExec: { node: true }`, `waitFor: "host"`; in the execution origin `src/execOrigin.ts` chooses, as WebCode does),
   - registers the service worker (`public/webdsh-sw.js`),
   - and, once the pod is up, adds the Host tree, starts the Host (`src/host.ts`), signs in with its launch URL, sets the Client's transport global (`__DSH_TRANSPORT__`) and applies the Host's index injections. Then the gate opens and the Client boots.

The Host (`host/webdsh-host.mjs`) boots a DSH profile (`webdsh` by default, whose manifest the page writes to `/root/.dsh/profiles/webdsh` the first time: [packages/bundle](../packages/bundle/README.md); `?profile=`) as the desktop app's Host process does, its web application listening on `127.0.0.1:7860` in the pod. Once it listens it writes `\x1eWEBDSH-READY {port, url, injections}` to its stdout: its launch URL and the webserver's index injections (the rows the served `index.html` would carry: the module loader's queue, the Host's plugin bundles, the theme). DSH 0.4 renders them for the Peer a request speaks for (the signed-in browser): there the line has `injectionsPath` instead, a route of the Host's that answers the signed-in page with its rows (JSON), which the page asks for once it has signed in.

A pod is open in one tab at a time. A second tab of the same pod shares its workspace with the first one, but WebPod runs the pod's host processes only in the tab that holds it, and the second tab's `$HOME` is in memory. So the second tab starts no Host (`pod.hostExec.status`: node `unavailable`, held by another tab). Instead it says that WebDSH is already open in another tab. Once that tab closes and this one takes the pod over, it reloads, so that it boots with the pod's own `$HOME`.

## Tools

Host processes run WebPod's tool packages (wpm, `~/.webpod/bin`): WebPod's default tools of a pod without Linux (uutils coreutils, busybox's applets such as grep, sed and find, ripgrep, jq) and those the page adds (`src/tools.ts`, `TOOLS`): git (`@webpodjs/tool-git`) and curl (`@webpodjs/tool-curl`), each pinned by version and integrity. They are registered with their launchers only, WebPod's at boot and the page's once the pod is up, and each package is downloaded from npm the first time one of its commands runs. (The page's are not the boot's `tools` option: in a tab where another tab holds the pod, their registration fails, and that would fail the boot.)

Every Session runs at full access, without DSH's sandbox (`landlock-run`) or approval prompts: the webdsh bundle sets that default, turns off the permission picker, and its `webdsh-full-access` row switches a Session recorded under another preset ([packages/bundle](../packages/bundle/README.md), [packages/full-access](../packages/full-access/README.md)). The pod is a computer inside the tab, with nothing of the user's machine in it. (A command run in the sandbox anyway, as the e2e tests do, still gets its tool: WebPod, 0.8.1 and later, makes the first download on the pod's account, outside the sandbox.) So that a command does not wait for its download, and works offline later, 10 seconds after the Client has its connection to the Host and the Host tree is all in (on a slow network, downloads during the Client's start held up that connection past its 15 s), the page installs every package that is still not downloaded (`pod.tools.list()`, then `pod.tools.install()` with the package's integrity), one at a time. A failed download (no network) is logged at debug level only and tried again when the browser is back online, or on the next load. A command run meanwhile downloads its own package, as before.

git is WebAssembly that runs on the host, as in WebCode: a git command needs no Linux. WebPod's git package hands a few subcommands to the guest's git (`git submodule`, for example). While Linux has not booted yet, such a command fails (exit 127) and the page boots Linux for it, as for any command that host processes cannot run (`needsguest`). Once Linux is up, it runs there.

## The agent's context

The model learns where it is from `packages/webpod-context`, a row of the webdsh bundle: a system-prompt section (its commands run in the tab's pod; what runs on the host and what needs Linux, which boots on demand; wpm for more tools; the network through the browser), the same text in every pod, and three skills (`webpod-tools`, `webpod-python`, `webpod-linux`). The skills are copied into the pod's workspace, `/workspace/.webdsh/skills`, at each start, where a skill-filesystem provider of the plugin's own finds them; a copy the user changed is left as it is ([its README](../packages/webpod-context/README.md)). The rows of DeepSeek Harness that cannot work for a Host in a tab are off: scheduled tasks, remote connection, the harness development context, computer use, the DeepSeek account and opening files in the system's applications ([packages/bundle](../packages/bundle/README.md)).

## Credentials

The Host's API keys and sign-in records stay in the page (`packages/credentials-browser`): the app origin's IndexedDB, each value encrypted with AES-GCM under a non-extractable key. The webdsh profile replaces DSH's file-backed credentials provider with one that asks the page for each value over the Host process's IPC channel (`pod.spawn(..., { ipc: true })`; `src/host.ts` serves it from the vault, `src/credentials.ts`). Nothing is written to the pod's storage, where the model's shell commands could read it.

The keys are set in DeepSeek Harness's own screens, which reach the vault through that provider: its first-run dialog ("Add an API key to get started", shown while no model provider has a key; "Configure later" closes it) and Settings, Models. The DeepSeek API key is the reference `DEEPSEEK_API_KEY`. Up to the move to these screens, the page had a sign-in panel of its own, shown before the Client, which stored the key under the same reference in the same vault. A key stored that way is used as it is, and the first-run dialog does not show. The panel checked a key against `api.deepseek.com/models` before it stored it. The first-run dialog only checks the key's format, so a wrong key fails at its first request. The Host does not read `DEEPSEEK_API_KEY` from its environment: with a credentials provider, DeepSeek Harness reads keys only from it, and the page sets no such variable. So the Models page's "no environment variable" note is expected.

What this keeps, and what it does not: a key is in the page's origin only (`dsh.webpod.top`'s IndexedDB, encrypted under a key that cannot be exported), never in the pod's file system (OPFS) or in a process's environment. So the agent's commands do not see it, and neither does a WebCode attached to the pod or a copy of a folder opened in WebCode. The Host itself reads it for each request, as on a desktop. Clearing the site's data deletes it.

## GitHub sign-in and git's remotes

`packages/github` signs the user in to GitHub and gives git in the pod that account ([its README](../packages/github/README.md)). The Host half registers the account with DeepSeek Harness's connector account registry, which shows it on the Plugins page, and the Client half adds a Settings page, GitHub, with the same section. Signing in is GitHub's device code flow: the Host asks the site's `/_auth/github/` (`deploy/src/auth.js`, a copy of WebCode's, with the site's OAuth app, `GITHUB_CLIENT_ID`) for a code, the user enters it at `github.com/login/device`, and the token goes into the page's vault as a credentials record (`webdsh-github/account`), never into the pod's files. The page tells the Host where that is (`WEBDSH_GITHUB_AUTH`, `src/host.ts`): its own origin's when served over HTTPS, else the deployed site's (the Host runs in the pod, whose loopback is not the dev server's); `VITE_WEBDSH_GITHUB_AUTH` names another.

git gets the account through a credential helper for `https://github.com`, a node script in `~/.webdsh` that git's global config names: it asks the Host over a unix socket, and the Host reads the token from the vault for that request. Signing in also sets git's `user.name` and `user.email` where the user has not set them. A WebCode opened on the pod runs git in the pod with the same config, so its Source Control pushes with the account too.

github.com's, gitlab.com's and bitbucket.org's git endpoints send no CORS headers, and the pod's git makes its requests with the browser's `fetch()`. So the page routes those hosts through the site's CORS proxy (`network` boot option, `src/network.ts`; `/_proxy`, `deploy/src/proxy/`, a copy of WebCode's: git's smart HTTP only, for the execution origins, `EXEC_ORIGINS`). `VITE_WEBDSH_PROXY` names another proxy, or `off`; `VITE_WEBDSH_PROXY_GIT_HOSTS` other hosts (the Worker's `PROXY_GIT_HOSTS`). The dev server serves `/_proxy` too (`vite.config.ts`, `gitProxy`), for the dev execution origins.

## The carrier

The Host's web application authenticates the Client with a cookie: its launch URL (`/?token=`) answers with a session cookie, which every request and WebSocket of the Client then carries.

- **HTTP**: the Client's requests for the Host's paths (`src/routes.ts`: `/api/`, `/plugins/`, `/connect`, `/open-in-app/`, `/inspector/`), from `fetch`, `EventSource`, `<script>` and `<img>` alike, go to the service worker, which hands each to the page (`src/carrier.ts`). The page sends it to the Host with `pod.fetch` (without the browser's `Origin`, `Referer`, `Cookie` and `Sec-*` headers) and streams the answer back. This is the desktop app's protocol handler, in a service worker. The Client boots once the worker controls the page. The worker claims the page when it activates. A page loaded past a worker that is already active (a hard reload, or in Firefox at times a new tab) is not controlled by it. Such a page asks the worker to claim it (`webdsh-claim`); otherwise its Client would wait for ever at "Loading plugins…". If the worker has not claimed it 10 s later (a worker of an earlier build, which does not know that request), the start fails. A start that fails shows a notice over the page with a Reload button (`src/stale.ts`), and so does one that has not opened the Client's gate after 90 s ("taking longer than usual", which goes away if the start then completes). The same notice appears, with `[webdsh] the Host exited` in the console, when the Host stops once it listened; otherwise the Client would stay at "Reconnecting".
- **WebSockets** (the Remote stream, `/api/remote.mux`): the Client's WebSocket factory (`__DSH_TRANSPORT__.createWebSocket`), `pod.net.webSocket`, with `streamBaseUrl` the Host's origin in the pod.
- **Cookies**: WebPod's pod cookie jar, which `pod.fetch` and `pod.net.webSocket` share: `signIn` gets the session cookie into it.

`__DSH_TRANSPORT__.ownsHost` is true: the Host runs in the pod this page booted.

## Files in and out

The user's files reach the pod, and leave it, through the page, not the Host: [packages/transfer](../packages/transfer/README.md) reads and writes the pod's files (`pod.fs`) from the Client. The files page uploads files and folders into the folder it shows and downloads that folder as a ZIP file, and its tree's menus do the same for a folder; the workspace list imports a workspace from a ZIP file or a folder into a new folder of `/workspace` and adds it; the Session header exports the Session's folder as a ZIP file. Every file goes as a stream, one at a time: a picked file into `pod.fs.writeFile`, a ZIP entry from its slice of the picked file through `DecompressionStream`, a file of the pod from `pod.fs.createReadStream` through `CompressionStream` into the archive. Chromium's save dialog takes the archive as it is made; other browsers download it as a Blob once it is whole. DSH's own Download of a file (its Remote's `readBytes`, up to 32 MiB) stays as it is; a larger file's menu streams it from the pod instead.

## The editor

DeepSeek Harness opens a file "in the system's text editor" with `xdg-open` on Linux: Settings' **Open settings file** (the profile's `cordis.patch.yml`) does. A pod has no desktop, so [packages/editor](../packages/editor/README.md) gives it an `xdg-open` of its own, in `~/.webdsh/bin`, first on the Host's `PATH`. The command asks the Host over a unix socket; the Host sends the page the file's path over its IPC channel, beside the credential requests (`src/host.ts`, `src/editor.ts`), and the page hands it to the editor's Client half as a `webdsh-editor:open` event. That half leaves Settings for the Session on screen and opens the file in an editor tab of its right Sidebar, which reads and writes it with `pod.fs`. A save of the settings document reaches the Host as any change of the file does. The agent's own `xdg-open <file>` opens a file there too.

## The page's globals

`globalThis.__WEBDSH__ = { pod, githubSession }`: the pod (a promise of it), for WebDSH's own Client plugins (previews, ports, Open in WebCode, uploads and downloads), and `githubSession()`, the GitHub plugin's account as a session (`src/github.ts`, read from the vault when called), which Open in WebCode hands to WebCode's tab on the pod. Scripts of the page's origin can use the vault anyway; nothing of the pod's can reach either.
