# @webdsh/dsh-webpod-context

What the agent should know of the pod it runs in, as a Host plugin of the webdsh bundle (its row `webdsh-webpod-context`).

- **A system-prompt section** (`webdsh:webpod`, `src/guidance.ts`): the Session's commands run in the tab's pod, not on a machine of the user's; what runs on the host (node, npm, the shell, WebAssembly tool packages: coreutils, busybox's applets, rg, jq, git, curl) and what needs Linux, which boots on demand the first time a command needs it (that command fails, the next one runs there); `wpm install` for more tools (Python, SQLite, PostgreSQL, PHP, DuckDB, pandoc); native addons; the network, which goes through the browser. It holds no value of the pod or the installation, so it is the same text in every pod and the prompt's cached prefix stays. It takes the position DeepSeek Harness gives the Web GUI's own notes (`WEB_SURFACE`), whose row the bundle turns off.
- **Skills** (`skills/`): `webpod-tools` (wpm, the commands there are, pinning a project's tools), `webpod-python` (Pyodide and CPython for WASI: which, pip, servers, limits) and `webpod-linux` (what needs Linux and how it boots). At each start the plugin copies them into `skillsDirectory` (`/workspace/.webdsh/skills` in the bundle's row), where the user can read and change them, and mounts a `@deepseek-ai/dsh-skill-filesystem` provider of its own (`webdsh`) that finds them there: the Host's skill registry, so every preset with the skill tool lists them.

## The skills in the workspace

A start refreshes the copies from the package: it writes a file that is missing or that is as the last start wrote it, and removes one that the package no longer has, unless it was changed. A file the user changed stays as it is, also after an upgrade of the package. `.webdsh-skills.json` beside them records the hash of each file as it was written. Deleting a skill's directory brings the package's copy back at the next start; to drop one for good, empty its `SKILL.md` (a file without frontmatter is not a skill).

## Config

| Field | Default | |
|---|---|---|
| `skillsDirectory` | `/workspace/.webdsh/skills` | where the skills are copied and found |

## Build and test

```sh
npm install
npm run build
npm test
npm run typecheck
```
