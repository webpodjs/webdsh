# WebDSH

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH) in a browser tab, on [WebPod](https://github.com/webpodjs/webpod).

The page loads DSH's web Client (its released web frontend, unchanged) at once, and boots a pod in parallel: DSH's Host (sessions, the agent loop, tools, storage) runs in the pod as a WebPod host process, a real Node with the pod's file system, and the Client reaches it through the pod. Linux (the pod's guest) boots only when a command needs it.

> Early development. Pinned to DSH 0.2.1-rc.1 (`dsh.json`), the last release that runs on Node 22, WebPod's host processes' Node for now.

## Layout

| Path | What |
|---|---|
| `dsh.json` | the DSH release (its npm packages and version), where the Host tree is in the pod, the Host's port |
| `pack/` | `pack.mjs`: installs the release and packs it with `host/` into a read-only tree for host processes (chunked, gzipped) |
| `host/` | what runs in the pod: `webdsh-host.mjs`, the Host launcher |
| `packages/` | WebDSH's own DSH plugins (npm packages, `@webdsh/dsh-<name>`), packed into the Host tree's `node_modules` |
| `web/` | the page (a Vite app): the web frontend's files, the pod's boot, the Host's start and the Client's carrier to it |
| `docs/` | [architecture](docs/architecture.md) |

## Quick start

```sh
node pack/pack.mjs                       # dist/dsh-pack (npm install of the release, once per version)
cd web && npm install && npm run dev     # http://localhost:8090
```

`?pod=<id>` picks the pod (default `webdsh`), `?profile=<name>` the DSH profile the Host boots (default `webdsh`).

### With a WebPod built from source

To try WebPod changes before they are released, copy its builds over the released ones: `packages/sdk/dist` to `web/node_modules/@webpodjs/sdk/dist`, `packages/host-exec/dist` to `web/.webpod/host-exec`. Then restart `npm run dev` with `web/node_modules/.vite` removed.

An SDK built from source says it is version 0.0.0 and has no default preview origin (`Pod.defaultPreviewRelay`), so `bootPod` registers WebPod's preview service worker (`webpod-sw.js`) at the page's scope. That worker replaces WebDSH's own (`webdsh-sw.js`), and the Client's requests to the Host then fail with 404. Released SDKs use their preview origins and do not register it. To work around this, set the copy's version to the released one it replaces: `export const VERSION = "0.6.1";` in `web/node_modules/@webpodjs/sdk/dist/version.js`.

## License

[Apache License 2.0](LICENSE). DeepSeek Harness is licensed by its authors under the MIT License.
