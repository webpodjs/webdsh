# WebDSH

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH) in a browser tab, on [WebPod](https://github.com/webpodjs/webpod).

The page loads DSH's web Client (its released web frontend, unchanged) at once, and boots a pod in parallel: DSH's Host (sessions, the agent loop, tools, storage) runs in the pod as a WebPod host process, a real Node with the pod's file system, and the Client reaches it through the pod. Linux (the pod's guest) boots only when a command needs it.

> Early development. Pinned to DSH 0.4.0-rc.2 (`dsh.json`), which needs Node 24: WebPod's host processes have it from WebPod 0.8.0 on.

## Layout

| Path | What |
|---|---|
| `dsh.json` | the DSH release (its npm packages and version), where the Host tree is in the pod, the Host's port |
| `pack/` | `pack.mjs`: installs the release and packs it with `host/` into a read-only tree for host processes (chunked, gzipped) |
| `host/` | what runs in the pod: `webdsh-host.mjs`, the Host launcher |
| `packages/` | WebDSH's own DSH plugins (npm packages, `@webdsh/dsh-<name>`), packed into the Host tree's `node_modules` |
| `sdk/` | `@webdsh/sdk`: for sites that embed WebDSH ([docs/embedding.md](docs/embedding.md)) |
| `web/` | the page (a Vite app): the web frontend's files, the pod's boot, the Host's start and the Client's carrier to it |
| `deploy/` | the site, dsh.webpod.top: a Cloudflare Worker with static assets ([deploy/README.md](deploy/README.md)) |
| `docs/` | [architecture](docs/architecture.md), [embedding WebDSH](docs/embedding.md) |

## Quick start

```sh
node pack/pack.mjs                       # dist/dsh-pack (npm install of the release, once per version)
cd web && npm install && npm run dev     # http://localhost:8090
```

Another site can embed WebDSH, on its own pod or one of WebDSH's: [docs/embedding.md](docs/embedding.md).

`?pod=<id>` picks the pod (default `webdsh`; on a deployment other than `dsh.webpod.top`, `webdsh-<its host's first label>`: deploy/README.md, "Storage"), `?profile=<name>` the DSH profile the Host boots (default `webdsh`).

### With a WebPod built from source

To try WebPod changes before they are released (its `develop` branch, a pull request), point the page at a checkout of webpodjs/webpod:

```sh
cd web
npm run link-webpod -- ../../webpod   # builds its SDK, Vite plugin and host exec; copies them over the release's
npm run dev
npm run link-webpod -- --restore      # back to the release web/webpod.json pins
```

`--no-build` copies what the checkout already built. A checkout built without clang's wasm32 target (Apple's clang has no `wasm-ld`) has no `brotli.wasm` or `zstd.wasm` in host exec, and a process that needs either fails, DeepSeek Harness's first turn included. `link-webpod` then copies those two codecs from the release, which builds them from the same sources. The copy says it is the pinned release. A build from source says 0.0.0, and an SDK of 0.0.0 has no default preview origin (`Pod.defaultPreviewRelay`), so `bootPod` would register WebPod's preview service worker (`webpod-sw.js`) at the page's scope. That worker would replace WebDSH's own (`webdsh-sw.js`), and the Client's requests to the Host would then fail with 404. Released SDKs use their own preview origins and do not register it.

## End-to-end tests

`web/e2e/` has Playwright tests of the page in Chromium, Firefox and WebKit (projects `chromium`, `firefox`, `webkit`). They run against the dev server, on whichever WebPod the page has: the release, or a checkout linked as above. With `WEBDSH_URL` set they test that deployment instead.

```sh
cd web
npx playwright install chromium firefox webkit   # once
npm run e2e                                      # all three; -- --project chromium for one
WEBDSH_URL=https://dsh-staging.webpod.top/ npm run e2e
```

The `chromium` project runs Chromium itself (`channel: "chromium"`), not its headless shell, as desktop users have it: a deployment isolates the page with Document-Isolation-Policy on desktop Chromium.

- **boot**: the pod boots, the Host listens, the Client boots on it, and its connection to the Host holds. The Client's first-run dialog asks for an API key and is closed with "Configure later". The Host's start needs no Linux (the guest stays `none`).
- **stall**: the page's main thread is blocked for 7 s after the boot. The page says that it stalled (`[webdsh] the page's main thread stalled ... ms`), and the connection to the Host holds: the page's WebSocket answers the Host's pings on that thread, and the bundle's heartbeat (10 s) tolerates such a stall.
- **chunk retry**: every Host tree chunk's first request fails with 404, as a deploy's new files can on an edge they have not reached yet. The page downloads each chunk again (`[webdsh] host tree: ... trying again in 1 s`), and the Host starts.
- **default workspace**: the first start makes the default workspace, `/workspace/deepseek-harness/default-workspace` (the bundle's `documentsDirectory`), and the Client does not say that it could not create it.
- **stored key**, against the dev server only: a key put into the page's vault as WebDSH's former sign-in panel stored it is there after a reload. The first-run dialog does not show, and Settings, Models shows the DeepSeek API's key as configured.
- **hard reload**, Chromium only: a reload past the service worker (`Page.reload` with `ignoreCache`, as Shift+reload) boots the Client again. The page asks the active worker to claim it.
- **unclaimed page**, Chromium only: the same with a worker that does not answer that request. The page says it could not start, and its Reload button boots it.
- **terminal**: a Session's shell in the right sidebar (New terminal) runs a command. DSH's terminals use node-pty, which WebPod's host exec provides through its addon's path.
- **tools**: the page downloads the pod's tool packages in the background (WebPod's default tools, git and curl), and they then run in DSH's sandbox (`landlock-run`, read-only): `ls /`, `git --version`, `curl --version`.
- **host stopped**: the Host is stopped (SIGTERM from a host shell of the pod). The page says so (`[webdsh] the Host exited`, and a notice with Reload), and its Reload starts the Host again. In Firefox, the reload part is left out, because Playwright loses track of a page that reloads itself there. Skipped in WebKit: after the Host is killed, the tests that follow in the same browser fail at random there.
- **two tabs**: a second tab of the pod, opened while the first one runs, says that WebDSH is already open in another tab and starts no Host. Once the first tab closes, it reloads and boots. Skipped where the browser has no OPFS (Playwright's WebKit), since each tab's pod is then its own. In Firefox, the part after the reload is left out.
- **conversation**, only with `DEEPSEEK_API_KEY` set: stores the key with the Client's first-run dialog and picks `/workspace` as the workspace. It then asks the agent to write and read back a file, serve it on a port, and call `open_preview`. It checks that the file is in the pod's workspace and that the Browser tab shows the page. The key is read from the environment only. It is typed into the dialog, never written to a file or a log.
- **open-in-webcode**, only on a WebPod that shares its pods (0.8.0, or a checkout linked as above): the Session header's "Open in WebCode" on the page's pod. *looks*: the action is a ghost button with its icon, as the Session header's Export beside it (the same background, colour and border, in the light and the dark theme), and only its icon where the header is narrow. *refused*: WebCode's attach page (stood in for) refuses the pod, and the action then offers a copy. *closed*: the attach page says its tab went (`ECANCELED`), and the action stays on the pod, to try again. *production WebCode*, only with `WEBDSH_E2E_PRODUCTION_WEBCODE` set: WebCode's own attach page at `https://code.webpod.top` (`partition: "shared"`) refuses the dev server's origin, which its deployment does not list (`EACCES`), and the action offers a copy. *signed in to GitHub*: with an account in the page's vault, the attach page (stood in for) is given it with the share. *attached*, only with `WEBDSH_E2E_WEBCODE` set to a local WebCode's origin (its `web/` dev server, built with `VITE_WEBCODE_ATTACH_ORIGINS=http://127.0.0.1:8090`), which answers for `https://code.webpod.top`: WebCode's workbench shows the Session's folder, its terminal writes into the page's pod, and the page's writes show in its explorer. These tests serve the page with `Document-Isolation-Policy` instead of COOP, as deployed for Chromium, and run on the full Chromium build (`channel: "chromium"`).
- **embed**, Chromium only: a page of the dev server's other loopback name embeds WebDSH with the SDK (`e2e/embedder.html`). *own pod*: the iframe, on the site's partition (`<key>.localhost`), boots a pod of its own, and its vault is the partition's. *the site's pod*: the Host runs in the embedding page's pod, with the profile, plugin, patch, credentials and GitHub session the page gives, and git's credential helper answers with that session until the page takes it back. *a tab*: `openOnPod` opens the site's partition (`<key>.localhost`), which asks the user before it attaches; it frames no execution origin. *a tab's plugins and preview*: the tab takes a plugin with a Client half, and shows a web server of the site's pod, exposed from the tab (`pod.net.expose`, on WebPod's preview origin: needs the network). *another site's frame*: a frame of another origin in the site's page connects to the site's partition, which refuses it. *own site*: under a top-level page of the partition's own site, the embed does not start.
- **deployed embed**, Chromium only, with `WEBDSH_URL` (a deployment) and the SDK built (`npm --prefix sdk run build`): a made-up site's page (`https://embedder.test`, which the test serves) embeds the deployment with the SDK, on WebPod's deployed execution origin: an own pod on the site's partition (`<key>-<host>`), the site's pod with its credentials, GitHub session and a plugin from npm, another site's frame refused, a tab that asks, attaches and frames no execution origin.
- **partition**, Chromium only: no document of a site's partition frames WebPod's execution origin. The service worker's own answer (503), on the dev server; with `WEBDSH_E2E_WORKER` set to the site's Worker under `wrangler dev` (`sh deploy/build.sh` after a build, then `npx wrangler dev --port 8788 --ip 127.0.0.1` in `deploy/`), a top-level `?embed=1` opened from a tab, and the sign-in route's answer; with `WEBDSH_URL`, the same on the deployment's partitions.
- **plugins**: the Plugins page offers neither the Codex nor the Claude Code subagent (packages/hidden-plugins), and Web search and fetch's fetch provider is the DeepSeek Fetch API (the webdsh bundle's default).
- **github**: Settings, GitHub shows the account card, signed out, and git's global config in the pod names WebDSH's credential helper for `https://github.com`. Signing in shows a device code with its count-down, Copy code and open GitHub opens `github.com/login/device` (where github.com cannot be reached, the card says so), and the sign-in is cancelled. With an account put into the page's vault, the helper gives git its login and token, in DSH's sandbox (`landlock-run`) too, and nothing of the token is in the pod's files. Signing out removes it. *workspace entries*: signed out, the workspace list's Open a GitHub repository shows the account card first; the new Session's Add workspace lists Choose a folder of the pod, Clone from GitHub (the same dialog) and the imports, and Choose a folder of the pod opens the folder dialog.
- **editor**: Settings' "Open configuration file" closes Settings and opens the profile's `cordis.patch.yml` in an editor tab of the right Sidebar; a line typed there and saved is in the pod's file. `xdg-open` in the pod (`~/.webdsh/bin/xdg-open`) opens another file there, a change made to it elsewhere shows in the tab, and a missing file or a URL gets xdg-open's exit codes (2, 3).
- **full access**: a new Session's permission is `danger-full-access` (its projection cache in `/root/.dsh`), and the composer has no permission picker.
- **transfer**: files between the test and the pod (packages/transfer). The workspace list's Import takes a ZIP file of one folder: its files are in a new folder of `/workspace` (macOS's `__MACOSX` left out), which is added as a workspace. The files page's Upload writes a file whose name is taken as `name-2`, and a folder row's Download as ZIP downloads that folder (the browser's download, without a save dialog). The Session header's Export writes the workspace's archive into the save dialog's file (File System Access, stood in for), which `unzip -t` checks where unzip is installed. In Firefox the picked files go to the picker's input, as Playwright's Firefox cannot hand them to this page's file chooser.

A test that fails has the page's console attached, every line whole (`console`).

Against the dev server, the first run packs the Host tree (`node pack/pack.mjs`) if `dist/dsh-pack` is not there. Behind a TLS-inspecting egress gateway, set `PW_IGNORE_HTTPS_ERRORS=1`.

## License

[Apache License 2.0](LICENSE). DeepSeek Harness is licensed by its authors under the MIT License.
