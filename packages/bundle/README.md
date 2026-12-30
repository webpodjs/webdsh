# @webdsh/dsh-bundle

The DeepSeek Harness bundle that adapts the `web` profile to a Host running inside a browser pod. The webdsh profile stacks it after `dsh-base` and `dsh-web-app`. It also mounts WebDSH's own plugins (`@webdsh/dsh-preview`, `@webdsh/dsh-open-in-webcode`, `@webdsh/dsh-webpod-context`, `@webdsh/dsh-github`, `@webdsh/dsh-transfer`, `@webdsh/dsh-workspace-sources`, `@webdsh/dsh-editor`, `@webdsh/dsh-full-access`) as rows of its own, which it depends on: DSH leaves a profile's bundle packages out of what its rows can import, so a plugin listed as a bundle of the profile would not load.

[`profile.json`](profile.json) is that manifest; the page writes it to `$DSH_HOME/profiles/webdsh/package.json` the first time, before it starts the Host with `--profile webdsh`. From then on the profile directory is the Host's own: a later change of `profile.json` reaches only new pods. The bundle and `@webdsh/dsh-credentials-browser` must resolve from the DeepSeek Harness installation (its `node_modules`), as the shipped bundles do.

## What the patch changes

| Row | Change | Why |
|---|---|---|
| `credentials` | disabled; `credentials-browser` inserted | Keys and records live in the page's encrypted vault, not in `$DSH_HOME/.credentials.yaml`, which the model's shell commands could read ([credentials-browser](../credentials-browser/README.md)) |
| `open-in-app`, `ui-open-in-app` | disabled | They open files in applications of the Host's operating system; a pod has none the user can see |
| `deepseek-account`, `llm-deepseek-account`, `ui-settings-account`, `ui-account-notifications` | disabled | Signing in with a DeepSeek account needs the system browser and a callback to the Host. WebDSH uses an API key only: the Client's first-run dialog or its Models page. Without these rows the Client has no account settings or account menu, and its first-run dialog asks for an API key only |
| `cua-runtime`, `ui-cua` | disabled | Computer use drives the user's desktop (screenshots, mouse, keyboard); a pod has none. `cua-runtime` is the group of its providers and MCP server, `ui-cua` its Client half |
| `schedule`, `ui-schedule` | disabled | Scheduled tasks are delivered only while the Host runs, and this Host runs in a browser tab: a closed tab runs nothing and a hidden one's timers are throttled, so tasks would be late or missed without a word. The Automation tasks page and the right Sidebar's task tab go with them, and so do the agent's `schedule_*` tools (a preset's `tool-schedule` registers them only once the Schedule service is there) |
| `remote-connection` | disabled | QR login, login links and pairing let another browser sign in to the same Host at its address. This Host listens on the pod's loopback, which only the page reaches, so what it would hand out leads nowhere |
| `harness-dev-context` | disabled | It tells the model where the DeepSeek Harness checkout is and how to rebuild and refresh the Web GUI. Here the installation is the read-only Host tree and the GUI is the page, which only a deploy changes |
| `skill-office` | disabled | The Office skill has the model make and edit Word, Excel and PowerPoint files with the user's Python and LibreOffice. The pod has no Python of the user's (wpm installs one on demand) and the Host tree leaves LibreOffice out, so its steps would fail |
| `workspace-controller` | `documentsDirectory: /workspace` | The first start's default workspace is `<Documents>/deepseek-harness/default-workspace`. On Linux the Host asks `xdg-user-dir` for `<Documents>`, which in a pod answers `$HOME`, and the Host refuses that: the Client said "Unable to create default workspace". It is now `/workspace/deepseek-harness/default-workspace`, in the pod's persistent workspace |
| `directory-picker` | disabled; `directory-picker-browse` inserted | The chooser picks the native or the in-app folder dialog at boot and fills the workspace surfaces' directory flows; in a pod (no display) it always picked the in-app one. Its in-app backend (`@deepseek-ai/dsh-host-directory-picker-browse`, the `ctx.directoryPicker` the folder dialog lists through) is now a row of its own, and `webdsh-workspace-sources` fills the flows ([workspace-sources](../workspace-sources)) |
| `typert-gateway` | `websocketHeartbeatIntervalMs: 10000` | The gateway drops a WebSocket peer that is silent for two heartbeat intervals. The page's WebSocket to the pod answers pings in JavaScript on its main thread, through the pod's Workers, so a stall of more than about 4 s at the default 2 s (a long task, the Host busy as the Client starts) dropped the connection and the Client showed Reconnecting. With 10 s, a peer is dropped after 20 s of silence |
| `webdsh-preview`, `webdsh-open-in-webcode`, `webdsh-transfer` | inserted | WebDSH's previews, "Open in WebCode", and uploads, downloads, a workspace's import and export ([preview](../preview), [open-in-webcode](../open-in-webcode), [transfer](../transfer)) |
| `webdsh-webpod-context` | inserted | What the agent should know of the pod it runs in, and the WebPod skills in `/workspace/.webdsh/skills` ([webpod-context](../webpod-context)) |
| `sandbox-policy`, `approval`, `permission` | `mode: danger-full-access`; `policy: never`; `defaultPreset: danger-full-access` | Every Session runs at full access: no sandbox and no approval prompts. The pod is a computer inside the browser tab, with nothing of the user's machine in it, and DeepSeek Harness's sandbox on WebPod's host processes refused more of what the agent's commands need than it protected. A patch replaces a row's whole config, so each restates the fields it keeps (`workspaceRoot`, the preset table) |
| `ui-permission` | disabled | The permission picker (the composer's, `/permission`'s and the default in General settings): there is one mode |
| `webdsh-full-access` | inserted | Switches a Session created before, or under a default once picked in that picker, to full access when its Agent is created ([full-access](../full-access)) |
| `webdsh-editor` | inserted | A text editor in the right Sidebar and an `xdg-open` for the pod: Settings' "Open settings file" edits the profile's patch there ([editor](../editor)) |
| `webdsh-github` | inserted | GitHub sign-in: the account in Settings and on the Plugins page, its token in the page's vault, git's credentials for github.com and its identity in the pod; Open a GitHub repository in the workspace list and Clone from GitHub in the new Session's Add workspace ([github](../github)) |
| `webdsh-workspace-sources` | inserted | The new Session's Add workspace lists Choose a folder of the pod, Clone from GitHub and the imports; the other surfaces open the in-app folder dialog ([workspace-sources](../workspace-sources)) |

Rate-limit retries need no change: the DeepSeek API sends no `Access-Control-Expose-Headers`, so a browser cannot read `Retry-After`, and the DeepSeek route then falls back to its own `retryPolicy` (bounded exponential backoff with jitter; `llm-deepseek` settings `retryPolicy.backoff` changes it).

Row ids are those of the pinned DeepSeek Harness release. A patch naming a missing id only warns, so compare this file with `dsh --profile webdsh --dump-config` after an upgrade. Reviewed for 0.4.0-rc.2: the computer-use, scheduled-task, remote-connection, harness-development and Office skill rows are off (above); `workspace-dependencies` is off outside the desktop profile already; `deepseek-chat-import` stays, as its import of an uploaded `deepseek_data` ZIP needs no account.

## Boot smoke test

```sh
node test/boot-smoke.mjs <dir with node_modules/@deepseek-ai/dsh and these packages> <harness home> [seconds]
```

It forks the Host with an IPC channel, serves its credential requests from an in-memory vault, and passes when the Host listens and used the vault.
