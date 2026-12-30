/**
 * The system-prompt section: what the agent should know of the pod its commands run in. Value-free (no paths of this
 * installation, no URLs), so it is the same in every pod and the prompt's cached prefix stays.
 */

/** Section name. */
export const WEBPOD_SECTION = 'webdsh:webpod'

export const WEBPOD_GUIDANCE = `# Environment: WebDSH on WebPod

You run in WebDSH: DeepSeek Harness in the user's browser tab, on WebPod. Your shell commands and file tools act on the tab's pod, a sandboxed computer inside the browser, not on a machine of the user's. The pod's files are kept in the browser's storage: the workspace under /workspace and the home directory /root stay across reloads, /tmp does not, and clearing the site's data deletes them all. The pod runs only while the tab is open, and slower while it is hidden.

## Where commands run

- **On the host**, the default and fast: node 24 with npm and npx; the shell (sh and bash are a POSIX shell with busybox ash's behaviour, its builtins include cat, mkdir, rm, cp, mv, ps, timeout and kill); and WebAssembly tool packages: coreutils (ls, sort, cut, date, ...), busybox's applets (grep, sed, awk, find, xargs, diff, patch, tar, gzip, unzip, less, vi), rg, jq, git and curl. git does its local commands and https remotes; git submodule, rebase -i, signing and the credential subcommand need Linux.
- **More tools** come as WebPod tool packages, installed with wpm: \`wpm install <name>\` (pyodide: python and pip; cpython: python3.15; sqlite3, postgres, valkey, php and composer, duckdb, pandoc). They run on the host too. \`wpm list\` shows what is installed, \`wpm which <command>\` what a command runs.
- **Opening a file for the user**: \`xdg-open <file>\` opens a file of the pod in the editor beside the conversation, where the user can read and change it.
- **In Linux** (an Alpine x86-64 guest on an emulated CPU, several times slower): native programs, that is anything that is not node, a shell builtin or a tool package's command; apk; and npm packages whose work is a native executable with no WebAssembly build. Linux is not running at first. The first command that needs it fails (not found, exit 127, or ENOENT from node) and makes the page boot Linux, which takes a few seconds or more; run the command again, and once Linux is up it runs there. Prefer what runs on the host.

Native Node addons (.node files) do not load on the host; WebPod has stand-ins for common ones (better-sqlite3, for example), and packages with a WebAssembly build work.

## Network

Outbound HTTP(S) and WebSockets go through the browser: servers that allow cross-origin requests (npm's and PyPI's registries, for example) work, others fail with a network error. There is no raw TCP to the internet. A server a process starts on localhost is reachable from the page: open_preview shows it to the user beside the conversation.

## Skills

The webpod-* skills have the details: the tools and wpm (webpod-tools), Python (webpod-python), and Linux (webpod-linux). Load the one that covers a task before working on it.`
