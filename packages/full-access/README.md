# @webdsh/dsh-full-access

Every Session of WebDSH runs at full access: no sandbox (`landlock-run` is never started) and no approval prompts. The pod is a computer inside the user's browser tab, with nothing of the user's machine in it, and DeepSeek Harness's sandbox on WebPod's host processes cost more than it protected.

The default itself is the webdsh bundle's (`packages/bundle/cordis.patch.yml`): its patch sets the sandbox-policy row's `mode` and the approval row's `policy` to full access, names `danger-full-access` as the permission row's `defaultPreset`, and turns off the permission picker (`ui-permission`). A Session keeps the preset its log records, though: one created before, or under a default the user once picked in that picker (a `permission.defaultPreset` setting, which overrides the bundle's), would stay confined. This Host plugin switches such a Session to `danger-full-access` when its Agent is created, after the permission row has pinned it, and the Sessions already live when it starts.

The `/permission` command stays: the agent's Session can still be switched for a turn, and the next start of its Agent switches it back.

## Build and test

```sh
npm install
npm run build       # lib/index.js
npm test
npm run typecheck
```
