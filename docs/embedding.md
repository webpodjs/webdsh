# Embedding WebDSH

Another site can show WebDSH on its pages: in an iframe, on a pod of the site's page or one of WebDSH's own, or in a tab of its own on the site's pod. The site gives WebDSH what it has: its pod, a GitHub account, a DSH profile and plugins, the credentials it provides. Sites are kept apart: what WebDSH keeps for one site (its pods, its credentials, its settings) is never another's, nor the user's own WebDSH's.

`@webdsh/sdk` (`sdk/`) does it in a few lines:

```js
import { bootPod } from "virtual:webpod";                         // WebPod's Vite plugin (or Pod.boot with its engine)
import { embed, openOnPod, podOptions } from "@webdsh/sdk";

// podOptions(): what WebDSH needs of the pod (node-fast's image, host processes); guest "on-demand": Linux, which
// WebDSH boots when a command needs it
const pod = await bootPod({ id: "my-app", guest: "on-demand", ...podOptions() });
const dsh = await embed("dsh", {
  pod,                                                            // or a name: a pod of WebDSH's own
  github: () => mySession(),                                      // { accessToken, scopes, account: { id, label } }, or null
  credentials: { DEEPSEEK_API_KEY: () => fetchKeyFromMyServer() },
  profile: { name: "acme", bundles: ["@acme/dsh-tools"], patch: "- id: schedule\n  disabled: true\n" },
  plugins: [{ name: "@acme/dsh-tools", version: "1.2.0" }],
});
dsh.on("ready", () => console.log("the Client is up"));
await dsh.setGitHub(rotated);                                     // a new token, or null
button.onclick = () => openOnPod(pod, { github: mySession });     // WebDSH in a tab of its own, on the same pod
```

## Three ways

| | WebDSH runs | Its pod | Cross-origin isolation |
|---|---|---|---|
| `embed(element, { pod })` | in an iframe of the site's partition (`<key>-dsh.webpodapps.top/?embed=1&attach=1`) | the page's: a share of it (`pod.share()`, WebPod 0.8), the Host a host process there | none needed in the iframe: the pod runs in the page |
| `embed(element)` (`pod`: a name, or none) | in an iframe of the site's partition (`/?embed=1&provision=1`) | WebDSH's own, `embed-<the site's partition key>-<name>`, in the site's partition | Chromium: none needed (Document-Isolation-Policy); elsewhere the page sends COOP and COEP, as for WebCode's embed |
| `openOnPod(pod)` | in a tab of the site's partition, `https://<key>-dsh.webpodapps.top` | the page's, shared | Chromium only: the page keeps its opener (no `Cross-Origin-Opener-Policy: same-origin`). Previews, no execution origin |

Each site has its partition of WebDSH, a host of its own on a domain of the partitions' (`webpodapps.top`, another site than WebDSH's `webpod.top`): `<key>-dsh.webpodapps.top`, where `key` is the site's partition key (below). Where the partitions are is the deployment's to say: the SDK asks its `/_partitions` (`{ "partitions": "https://{key}-dsh.webpodapps.top" }`, for any page) and puts the site's key in (`partitions()`, `partitionOrigin()`; `embedUrl()` gives the iframe's URL). A plain `<iframe src="https://<key>-dsh.webpodapps.top/?embed=1" referrerpolicy="origin">` of the site's own key, without the SDK, starts at once on a pod of its own (in Firefox, which has no `ancestorOrigins`, it knows its embedding page by the referrer only: the iframe needs `referrerpolicy="origin"` there, or the page's own policy must send one); in a page of another site it waits for a connection, which only the site can make. WebDSH's own host (`dsh.webpod.top`) is never framed: its storage is the user's own WebDSH.

## What the page gives

- **Booting it**: `podOptions()` names the image WebDSH's own pods have, `node-fast`, by its name: WebPod's Vite plugin's `bootPod` resolves the name to its own copy of the image; a bare `Pod.boot` resolves it in its execution origin from WebPod 0.8.2 on, and before that takes it as a label only (give `engine`, with the image's URLs, as `bootPod` does). The Host itself needs no image: it is WebPod's host node.
- **Its pod** (`pod`): shared with `WEBDSH_ALLOW` (files, processes, the network, host processes' trees, Linux). WebDSH adds its Host tree at `/opt/dsh`, starts the Host (`$HOME` `/root`, its port 7860 or the next free one) and boots Linux when a command needs it, where the pod has one to boot (`guest: "on-demand"`; a host-only pod, `guest: false`, runs what host processes can). The pod stays the page's: `destroy({ deleteStorage: true })` is `EINVAL` there. When the iframe goes, or the page revokes the share, the Host ends.
- **A GitHub account** (`github`): a session (`GitHubSession`), a function asked each time WebDSH loads, or `null` (no GitHub sign-in in WebDSH at all). WebDSH keeps it in memory only, as the GitHub plugin's account (`packages/github`): Settings, GitHub shows it, and git in the pod pushes with it through the credential helper. Signing out drops it and tells the page (`github.signout`); `setGitHub` gives another one (a rotated token). Undefined: WebDSH's own sign-in, in the site's partition.
- **Credentials** (`credentials`): references by name (`DEEPSEEK_API_KEY`, ...), each a value or a function. WebDSH asks the page each time the Host needs one and keeps none; its screens show it as set and cannot change it.
- **A profile** (`profile`): the DSH profile the Host boots (`name`, default `webdsh`), bundles stacked after WebDSH's own (`bundles`), and a patch layer (`patch`, cordis.patch.yml's YAML). The profile's manifest gets WebDSH's bundles first, the page's after them, and the patch as a bundle of its own, `webdsh-embed-config`, rewritten at each start; the user's own `cordis.patch.yml` in the profile still comes last, and bundles the user installed stay.
- **Plugins** (`plugins`): packages installed into the profile's `node_modules` before the Host starts: from npm (`{ name, version, integrity? }`, its tarball checked against the registry's integrity), from a URL (`{ url, integrity? }`, https; its server answers CORS requests, as npm's registry does: the pod downloads it, with the browser's `fetch()`), or of files (`{ name, files }`). A plugin carries what it needs: dependencies besides DSH's own are not installed. One that is there already (the same version, URL or files) is left as it is.

The page's start waits for what it gives: the iframe takes `config.apply` and `github.set`, then `pod.attach` or `start`.

## Sites apart

- **A partition per site, on a site of the partitions'.** The **partition key** of a site is the first 16 hex digits of the SHA-256 of its origin (`partitionKey`). Its partition of WebDSH is the host `<key>-dsh.webpodapps.top`: an origin of its own, so its own IndexedDB, Cache, service worker and local storage, whether the browser partitions a frame's storage or not, and apart from the user's WebDSH (`dsh.webpod.top`) and from every other site's. And it is on another site than WebDSH's own: browsers partition a frame's storage by the top-level site, so a tab of a partition (a top-level page of `webpodapps.top`) never reaches the storage of the user's own pods in WebPod's execution origin, which is `webpod.top`'s partition there. That is the structural boundary; the policies below are a second line. What WebDSH keeps there is named after the key too: its pods in the execution origin (`embed-<key>-<name>`) and its credential vault (`webdsh-credentials-<key>`). The partition's pages send `Permissions-Policy: storage-access=()`.
- **Only the site drives its partition.** The iframe takes its connection from `window.parent` only, and only when the parent's origin is the partition's site (its key is the host's) and, where the browser says which the parent is (`location.ancestorOrigins[0]`), the one it says. A frame of another site inside the site's page (an ad, a widget) that frames the site's partition is refused (`EACCES`): it cannot drive the site's pod, give it plugins, or reach its credentials.
- **Not under WebDSH's own sites.** An embed whose top-level page is of one of WebDSH's own sites (`webpod.top`, `webpodapps.top`, or any of their subdomains: `location.ancestorOrigins`' last origin) does not start: there a frame of the execution origin would be in the storage partition of the user's own pods (`webpod.top`), or of all sites' tabs (`webpodapps.top`). Its connection is refused (`EACCES`), and a plain iframe does not start. Nor does an embed whose top-level page it cannot tell: where the browser has no `ancestorOrigins` (Firefox), the top is known only when the frame's parent is the top (the connection's origin, or for a plain iframe its referrer's), so a frame in a frame there is refused, and so is a plain iframe whose request carried no referrer (or an opaque one). The SDK's iframe sends its page's origin as the referrer (`referrerPolicy="origin"`), whatever the page's own policy.
- **An iframe as the browser says it.** The embed's headers (which let it frame the execution origin) are an iframe's only: `?embed=1` asked for with `Sec-Fetch-Dest: iframe`. A browser that does not send the header (Safari before 16.4) gets a tab's headers, `frame-ancestors 'none'` among them: the embed does not load there, rather than load with frames allowed.
- **A tab frames only previews: the second line.** All sites' tabs are top-level pages of the partitions' one site (`webpodapps.top`), so a frame of WebPod's execution origin in one would be in one storage partition for all of them, and code of the site's runs in the tab (its plugins' Client halves, and the Host it talks to is in the site's pod, which serves the Client's plugins), and can open any URL of the partition's origin. So no document of a partition's origin frames anything but previews (`Content-Security-Policy: frame-src https://*.webpodsandbox.top`), but the embed's page asked for as an iframe (`Sec-Fetch-Dest: iframe`): the Worker adds it to every response it makes on a partition's host (the page, a top-level `?embed=1` included, sign-in, the proxy, errors), the service worker to every response it makes there (the Host's, and its own errors), and every static file frames nothing. No execution origin then. A preview in a tab is the tab's own: `pod.net.expose` on the attached pod makes its relay in the tab, on a random host whose id the tab keeps in its partition's storage, so no other site's tab knows it. A preview's page is the site's own and may frame what it likes, WebPod's execution origin too: under `webpodapps.top` that is a storage partition no page of WebDSH's uses, so it holds no one's pods (keep it so: no document of WebDSH's frames the execution origin there). A tab boots no pod of its own and opens no vault but its partition's. (An iframe's top-level site is the embedding site's: none of this applies there.)
- **A tab** of the partition is a top-level page on the same host `<key>-dsh.webpodapps.top` (`<key>-dsh-staging.webpodapps.top` on staging, `<key>.localhost` on a dev server of `localhost`). The tab takes the attach message only from the origin whose key is its host's, and asks the user, once for that site, before it attaches: `<site> wants to open WebDSH on its pod`. A no is `EPERM`.
- **The channel**: the page posts to the partition's origin only. A tab takes the GitHub session it is given once the user allowed the site. What comes from the page is checked (`EINVAL` otherwise): the GitHub session's form, package and profile names, plugin paths, sizes.

## Whom WebDSH trusts there

- On the page's pod, the page has all of it: the Host's files, its sessions, its processes, and the Host's own web application (`pod.fetch` with the pod's cookies). **What the user enters in WebDSH there is within the page's reach**, its API keys too: the iframe and the tab say so (`On <site>'s pod: keys entered here are within its reach`). A site should give its own keys with `credentials`.
- A profile and plugins are code that runs with all the Host's rights, and their Client halves in the partition's pages, its tabs too: they reach what the user entered in that site's partition, not more (not the user's own WebDSH: another origin). There they are same-origin with WebDSH's page, so they can change what it shows, the notice of whose pod it is and the title too; the address bar's host (`<key>-dsh.webpodapps.top`) is what they cannot change, and a tab asks the user before it attaches, before any plugin loads.
- A GitHub token the page gives is the page's: git in the pod can get it (`git credential fill`), as on a desktop with a credential helper.
- The agent runs with full access in the pod (no sandbox): on the page's pod, that is the page's pod.

## The protocol

WebCode's SDK speaks the same protocol, with `webcode` for `webdsh`.

- **Handshake**: the iframe posts `{ type: "webdsh-embed-ready", version: 1, features }` to its parent; the parent answers `{ type: "webdsh-embed-connect", version: 1 }` with a `MessagePort`. A tab posts `webdsh-attach-ready` to its opener, which answers `{ type: "webdsh-attach", version: 1, github?, provision? }` with two ports, the share of its pod and the connection's, and gets `{ type: "webdsh-attach-result", error?, code? }` once the tab attached (or not).
- **Features** (`features`): `pod.attach`, `github`, `config.profile`, `config.plugins`, `credentials`, `partition`. The SDK refuses what WebDSH does not list (`ENOSYS`).
- **Messages on the port**: requests `{ id, method, params }`, answers `{ id, result }` or `{ id, error: { message, code } }`, events `{ event, data }`. The page asks `config.apply({ profile?, plugins?, credentials? })`, `github.set(session | null)`, `pod.attach()` (with the share's port), `start()`, `destroy({ deleteStorage })`. WebDSH asks `credentials.get(name)`, and says `ready`, `host.exit`, `github.signout` and `error`; the SDK answers `github.request` (WebCode's) by giving the session again.
- **Error codes**: `EINVAL`, `ENOSYS`, `EACCES` (not this partition's site), `EPERM` (the user said no), `EBUSY` (started already), `ETIMEDOUT`, `ECANCELED` (the tab was closed).

## Code

- `sdk/`: `@webdsh/sdk` (`src/index.ts`), the protocol's constants and checks (`src/protocol.ts`: `partitionKey`, `parseGitHubSession`).
- `web/src/embed.ts` (the page's mode, `embedMode.ts`; the connection), `provision.ts` and `provisionConfig.ts` (the profile, the plugins), `embedUi.ts` (the consent and the notice), `credentials.ts` (the partition's vault, the overlay: `packages/credentials-browser/src/overlay.ts`), `main.ts` (the start).
- `deploy/src/worker.js`: the embed's and the tab's headers; `deploy/wrangler.toml`: the partitions' routes.
- Tests: `sdk/test`, `web/embed.test.ts`, `packages/credentials-browser/test/overlay.test.ts`, `deploy/test/worker.test.js`, `web/e2e/embed.spec.ts` (with `e2e/embedder.html`, a site's page).
