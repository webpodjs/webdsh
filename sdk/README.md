# @webdsh/sdk

Shows [WebDSH](https://dsh.webpod.top) (DeepSeek Harness in a browser tab) on a page: in an iframe, on a pod of the page's ([WebPod](https://github.com/webpodjs/webpod) 0.8's `pod.share()`) or one of WebDSH's own, or in a tab of its own on the page's pod. The page can give it a GitHub account, credentials, a DSH profile and plugins. One ES module, no dependencies, with its types.

```js
import { bootPod } from "virtual:webpod";   // WebPod's Vite plugin
import { embed, podOptions } from "@webdsh/sdk";

const pod = await bootPod({ id: "my-app", guest: "on-demand", ...podOptions() });
const dsh = await embed("dsh", { pod, github: () => mySession(), credentials: { DEEPSEEK_API_KEY: () => myKey() } });
dsh.on("ready", () => console.log("ready"));
```

- `embed(element, options)`: an iframe of this site's partition of WebDSH (`<key>-dsh.webpodapps.top`, as the deployment's `/_partitions` says; `embedUrl()` is its URL) in the element's place; resolves once WebDSH is connected and has what it was given (`dsh.ready`: the Client is up). `options`: `pod` (a pod of the page's, or a name of one of WebDSH's own in this site's partition), `github`, `credentials`, `profile`, `plugins`, `origin` (default `https://dsh.webpod.top`), `width`, `height`.
- `openOnPod(pod, options)`: WebDSH in a tab of its own, this site's partition (`<key>-dsh.webpodapps.top`, as the deployment's `/_partitions` says), which asks the user once. Call it on a click, from a page that keeps its opener (Chromium).
- `podOptions()`, `WEBDSH_ALLOW`: what WebDSH needs of a pod (WebDSH's own pods' image, `node-fast`; host processes; git's remotes through its proxy) and of its share.
- `partitionKey(origin)`, `parseGitHubSession(value)`, `EmbedError` (`code`: `EINVAL`, `ENOSYS`, `EACCES`, `EPERM`, ...).

What each option does, how sites are kept apart, and what a site can reach: [docs/embedding.md](../docs/embedding.md).

## Build and test

```sh
npm install
npm run build       # lib/
npm test
npm run typecheck
```
