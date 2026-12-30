# @webdsh/dsh-hidden-plugins

Official DeepSeek Harness bundles that cannot work in WebDSH stay off its Plugins page. DeepSeek Harness offers some official bundles for installation on request (its on-demand catalog): today the Codex and Claude Code subagents (`@deepseek-ai/dsh-subagent-codex`, `@deepseek-ai/dsh-subagent-claude-code`), which delegate a task to those programs installed on the Host's machine, with their own sign-in and settings there. A browser pod has neither the programs (native ones, which WebPod's host processes do not run) nor their sign-in, so the Plugins page would offer what cannot work.

This Host plugin wraps the plugin manager service (`pluginManager`): its listing (`listBundles`), which the Plugins page and the plugin recommendations read, leaves those packages out, and an installation of one (`installBundle`) is refused. DeepSeek Harness compiles its on-demand list into the installation, so neither a profile nor a patch can take them off it.

## Configuration

```yaml
- id: webdsh-hidden-plugins
  name: '@webdsh/dsh-hidden-plugins'
  config:
    hidden: ['@deepseek-ai/dsh-subagent-codex', '@deepseek-ai/dsh-subagent-claude-code']   # the default
```

## Build and test

```sh
npm install
npm run build       # lib/index.js
npm test
npm run typecheck
```
