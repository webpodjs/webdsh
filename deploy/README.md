# Deploying WebDSH

WebDSH is one site of its own, `dsh.webpod.top`: a Cloudflare Worker with static assets (this directory). Its pods run
in WebPod's execution origins and its previews on WebPod's preview origin, shared with every WebPod app.

| Origin | What | Where |
|---|---|---|
| Site | The page (`web/`'s build), the web frontend's files, the packed Host tree under `/dsh/` (`pack/pack.mjs`); the pod's CORS proxy for git (`/_proxy`) and GitHub's device code flow (`/_auth/github`) | `https://dsh.webpod.top` (Worker `webdsh`, a Custom Domain); this directory |
| Execution | The pod's frame (engine, FS, net and host-exec Workers) | `https://webpodexec.top/webpod/v<version>/` (webpodjs/webpod-exec); in Safari and on iPhone and iPad `https://exec.webpod.top/webpod/v<version>/` (webpod.top's site, the same Worker) |
| Previews | Forwarded ports (`pod.net.expose`, the open_preview tool) | `https://<id>.webpodsandbox.top`, the SDK's default (webpodjs/webpod-sandbox) |
| WebCode | "Open a copy in WebCode" (`packages/open-in-webcode`) | `https://code.webpod.top` |
| Sites' partitions | WebDSH in an embedding site's iframe or tab (`embed`, `openOnPod`, [docs/embedding.md](../docs/embedding.md)): the same Worker | `https://<the site's partition key>-dsh.webpodapps.top` (a route of the Worker in the `webpodapps.top` zone, below) |

`<version>` is the page's WebPod version (`web/webpod.json`, `@webpodjs/sdk`): both execution origins must serve it
before the site is deployed with it, or the pod's boot fails with `ENGINE_UNAVAILABLE` (webpod-exec's README,
"Versions served").

## Headers

The page's own headers are the Worker's (`src/worker.js`): they depend on the browser. The static files' are in
`_headers`.

- **Isolation.** The pod's frame must be cross-origin isolated (`SharedArrayBuffer`). Chromium isolates it under any
  page (the frame's `Document-Isolation-Policy`), Firefox and Safari only under a cross-origin isolated page. And the
  page must not send `Cross-Origin-Opener-Policy: same-origin` where "Open a copy in WebCode" hands files over: WebCode's
  handoff page reaches its opener, which COOP would cut it off from (Chromium only; other browsers clone the folder's
  remote instead). So the page has `Document-Isolation-Policy: isolate-and-require-corp` in Chromium 137 and later
  on desktop (by its client hints, `Sec-CH-UA`'s `"Chromium"` version and `Sec-CH-UA-Mobile`, or else its user agent;
  not on Android, which has no Document-Isolation-Policy yet) and `Cross-Origin-Opener-Policy: same-origin` elsewhere;
  both with `Cross-Origin-Embedder-Policy: require-corp`, as every file has. The page hands files to WebCode under the
  same condition (packages/open-in-webcode), and clones the folder's remote elsewhere. Everything the page loads is its
  own (`Cross-Origin-Resource-Policy: same-origin`). `Vary: Sec-CH-UA, Sec-CH-UA-Mobile, User-Agent`.
- **Content Security Policy** (the page's): scripts and styles of the site only, and inline ones (the Client's boot
  gate in `index.html`, and the Host's index injections, which the page applies as it boots); `'unsafe-eval'` (the web
  frontend compiles code) and `'wasm-unsafe-eval'`; requests to the site (`connect-src 'self'`: the Host is
  reached through the pod, its HTTP through the service worker; the Host's own requests, to the model's API too, go
  through the pod, in its execution origin), and to GitHub's REST API (`https://api.github.com`: the GitHub plugin's
  repository list, which the page reads with the account's token); frames of the execution origins (`EXEC_ORIGINS` in
  `wrangler.toml`, the build's) and of the previews; no site frames the page (`frame-ancestors 'none'`). The zone's Web Analytics must not inject its beacon into the page's HTML (`static.cloudflareinsights.com`, refused by this policy; webpod.top's zone does it for `exec.webpod.top`'s frame today).
- **Embedded** ([docs/embedding.md](../docs/embedding.md)): on a site's partition (`<key>-<HOST's first label>.<PARTITION_DOMAIN>`), the page with `?embed=1`, asked for as an iframe (`Sec-Fetch-Dest: iframe`), is any site's iframe (`frame-ancestors *`: the page checks which site connects to it), without COOP (a frame has none) and with `Cross-Origin-Resource-Policy: cross-origin`, as a page that is cross-origin isolated itself may frame it; Document-Isolation-Policy in Chromium as before. Without `?embed=1` it is a tab, which sends no COOP either (it must reach its opener), is never framed and frames previews only (`frame-src https://*.webpodsandbox.top`, a second line: all sites' tabs are pages of the partitions' one site, where a frame of the execution origin would be in one storage partition for all of them). Both send `Permissions-Policy: storage-access=()`. On a partition's host, every response of the Worker but that embed's page gets that `frame-src` too (a top-level `?embed=1`, `/_auth`, `/_proxy`, errors), and so does every response of the page's service worker there; the static files frame nothing (`frame-src 'none'`) everywhere, and the Worker's errors `default-src 'none'`. WebDSH's own host is never framed, `?embed=1` or not.
- **Not stored**: the page has `Cache-Control: no-store`, so WebKit keeps it in no back-forward cache, frozen with its
  pod open.

## git's proxy and GitHub sign-in

The Worker answers two more routes (`run_worker_first`), both runtime-neutral copies of WebCode's (`src/auth.js`, `src/proxy/`), which the dev server serves too:

- **`/_proxy/v1/fetch`**: the pod's CORS proxy (WebPod's CORS proxy protocol), for git's smart HTTP only (`GET <repo>/info/refs?service=git-upload-pack|git-receive-pack`, `POST <repo>/git-upload-pack|git-receive-pack`) over https to the hosts of `PROXY_GIT_HOSTS` (empty: github.com, gitlab.com, bitbucket.org); anything else is 403. It answers the Origins of `EXEC_ORIGINS` only, where the pods' net Workers make their requests. git's `Authorization` for a remote (the GitHub sign-in's token, through git's credential helper) goes through it to that remote and only there; cookies do not. The Worker keeps and logs nothing: a deployment should not turn on request header logging (Workers Logs or Logpush with headers), or the credentials would be in those logs. A GET without credentials that GitHub refuses for its rate (429, from the Worker's shared addresses) is asked again, twice at most, and then answered as GitHub's 401 challenge, so that git asks for credentials.
- **`/_auth/github/login/device/code`** and **`/_auth/github/login/oauth/access_token`**: GitHub's device code flow (`POST`, with CORS for any origin: the Host calls it from the execution origin), with the client id of `GITHUB_CLIENT_ID` in place of the request's. The device code flow needs no client secret. Empty, the routes answer 503 and the GitHub sign-in says it is not configured. `wrangler.toml` names WebCode's OAuth app for now; a deployment can register its own (a GitHub OAuth app with the device flow enabled) and set its client id.

## The Host tree and caching

- What a path with a content hash names never changes, and is cached for good (`Cache-Control: public,
  max-age=31536000, immutable`): the page's build (`/webdsh/`), the web frontend's (`/assets/`), both Vite's
  `<name>-<8 characters>.<ext>`, the Host tree's chunks (`/dsh/dsh-tree.<hash>.gz`) and its index
  (`/dsh/dsh-tree-index.<hash>.json`). A file under `/webdsh/` or `/assets/` without a hash in its name (the web
  frontend's `assets/fonts/Montserrat-OFL.txt`) gets a rule of its own from `build.sh`, which revalidates it. The rest
  is revalidated (`no-cache`): `/dsh/dsh-tree.json`, which names the chunks of the deployed build, the service worker,
  the manifest, the icons.
- The page keeps the tree's chunks in the Cache API by their URLs (`web/src/hostTree.ts`) and drops those of other
  builds: a deploy downloads only the chunks that changed.
- The chunks are gzipped by `pack.mjs` and served as they are (`application/gzip`, no `Content-Encoding`): Cloudflare
  does not compress them again, and the page decodes them. Each is well under the static assets' 25 MiB per file;
  `build.sh` fails on a file over 22 MiB.
- A deploy replaces the site's files: a tab still open on the former build that has not got its chunks yet fails to
  get them (404). The page then asks to be reloaded (`web/src/stale.ts`), as it does when a chunk of its own build is
  gone (Vite's `vite:preloadError`).
- The site has no other paths: the web frontend has no routes of its own (no history API; a session is the page's
  state), and the Host's paths (`/api`, `/plugins`, `/connect`, ...) are the service worker's (`web/src/routes.ts`). Besides
  `/_proxy` and `/_auth/github` (above), any other path is 404.

## Storage

Browsers partition a frame's storage by the top-level site: `dsh.webpod.top`, `dsh-staging.webpod.top` and
`code.webpod.top` are all `webpod.top`'s, so their pods are in the same storage of each execution origin, under one
quota (WebCode's and WebDSH's together). They do not meet: a pod is its id's. WebDSH's default id is by its host
(`web/src/podId.ts`): `webdsh` on `dsh.webpod.top` (and locally), `webdsh-<the host's first label>` on any other, so
staging's pod is `webdsh-dsh-staging` and never production's (`?pod=` picks another). The page's own storage (the
API key vault, the Cache API's chunks, its service worker) is its origin's.

## Sites' partitions

An embedding site's iframe of WebDSH (`embed`) and its tab (`openOnPod`) are on `<key>-dsh.webpodapps.top` (`<key>-dsh-staging.webpodapps.top` for staging): a host per embedding site, so that each has an origin, and so storage, of its own, on a domain of the partitions' (`PARTITION_DOMAIN`), another site than WebDSH's `webpod.top`, so that no top-level page of a partition is of the site whose storage partition in WebPod's execution origin holds the user's own pods. They are one level below `webpodapps.top`, so its Universal SSL's `*.webpodapps.top` covers them. The Worker answers them by routes (`wrangler.toml`, `*-dsh.webpodapps.top/*` and `*-dsh-staging.webpodapps.top/*` in the `webpodapps.top` zone), which need a proxied wildcard DNS record `*` in that zone (of any address, `AAAA 100::`: the route answers). The SDK learns where they are from the deployment's `/_partitions` (`{ "version": 1, "partitions": "https://{key}-dsh.webpodapps.top" }`, with CORS for any page).

The Worker knows the deployment's host and the partitions' domain by `HOST` and `PARTITION_DOMAIN` (`wrangler.toml`): a host the routes bring that is neither it, nor `<16 hex digits>-<HOST's first label>.<PARTITION_DOMAIN>`, nor workers.dev's, is 404, all of its paths (the page, `/_proxy`, `/_auth`). The static files (the page's build, the Host tree) are served before the Worker runs, on any host the routes bring: the same public files as on `HOST`, with no page to run them. The page knows the deployments' hosts and the partitions' domain from its build (`WEBDSH_SITE_HOSTS`, default `dsh.webpod.top,dsh-staging.webpod.top`; `WEBDSH_PARTITION_DOMAIN`, default `webpodapps.top`): on another host, it is WebDSH's own page, never a partition.

Without the DNS record, the iframe and `openOnPod` fail (nothing loads). Locally (`localhost`), a partition is `<key>.localhost`, which browsers take for a loopback name.

## Build and check locally

```sh
sh deploy/deploy.sh --no-deploy          # pack, the page with the deployment's execution origins, deploy/dist/public, tests
(cd deploy && npx wrangler dev --port 8788)
```

`deploy/dist/public` has no `webpod/`: the pods boot in the execution origin, from its own files. To try the site
with an execution origin of your own (a build's `web/dist-exec` served with webpod-exec's headers, its
`sdk/webpod-exec.json` listing the site's origin), build with `WEBDSH_EXEC_URL=<its URL>`, and run `wrangler dev` with
`--var EXEC_ORIGINS:<its origin>`.

## Deploy

Logged in with `npx wrangler login` or `CLOUDFLARE_API_TOKEN` (Workers Scripts: Edit for the account, Workers Routes:
Edit and DNS: Edit for the `webpod.top` zone, for the Custom Domain):

```sh
sh deploy/deploy.sh --env staging        # dsh-staging.webpod.top (and workers.dev), to try a build first
sh deploy/deploy.sh --env production     # dsh.webpod.top
```

`deploy.sh` packs the Host tree (`pack/pack.mjs`), builds the page with the deployment's execution origins
(`WEBDSH_EXEC_URL`, by default `https://webpodexec.top/`; `WEBDSH_EXEC_SAME_SITE_URL`, by default
`https://exec.webpod.top/webpod/v<version>/`; `WEBDSH_EXEC_SAME_SITE`, by default `webkit`), stages the site
(`build.sh`), runs the Worker's tests and deploys it. Staging is a Worker of its own (`webdsh-staging`) on
`dsh-staging.webpod.top`, webpod.top's site as the same-site execution origin requires (workers.dev is another site);
the top level (`webdsh-dev`) touches neither.
