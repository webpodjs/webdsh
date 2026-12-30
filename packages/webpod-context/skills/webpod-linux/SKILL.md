---
name: webpod-linux
description: "When a command needs the pod's Linux guest (native programs, apk, some git subcommands), how it boots on demand in WebDSH, and how to keep work on the faster host."
whenToUse: "A command fails with \"not found\", exit 127 or ENOENT, or a task needs a native program, apk, or an npm package with a native executable."
---

# Linux in the pod

The pod has two places to run a command. Host processes (node, the shell, tool packages) run in the page's JavaScript engine and are fast. Linux is an Alpine x86-64 guest on an emulated CPU: every native program runs, several to many times slower. WebDSH starts without Linux and boots it the first time a command needs it.

## What needs Linux

- A native executable: anything that is not `node`, `npm`, `npx`, a shell builtin or a tool package's command (webpod-tools). For example `make`, `gcc`, `go`, `java`, a downloaded binary.
- `apk`, Alpine's package manager: `apk add make g++ python3`.
- git's `submodule`, `rebase -i`, `credential`, `lfs`, signing (`commit -S`) and `--help`: these run in Linux's own git, which `apk add git` installs.
- npm packages whose work is a native executable without a WebAssembly build (most have one: esbuild, rollup, SWC and lightningcss work on the host).
- A node program forced into Linux with `WEBPOD_NODE=guest` (for one that host mode runs wrongly).

## The first command

While Linux is not running, a command that needs it fails at once (`sh: make: not found`, exit 127, or `ENOENT` from node's `spawn`), and the page starts booting Linux. The boot takes a few seconds to a minute (it downloads the system the first time). Wait, then run the command again. Once Linux is up:

- a native program and `apk` run there, with the same `/workspace`, `/root` and `/tmp`;
- `sh` is Linux's shell for new commands (a shell that was already running stays the host's);
- node, npm and tool commands still run on the host.

`uname -m` on the host prints node's idea of the machine; `cat /etc/alpine-release` only works in Linux.

## Keeping work on the host

- Look for a tool package first (`wpm install <name>`), or an npm package that does the job in JavaScript or WebAssembly.
- Prefer node scripts to shell pipelines of native programs.
- Run long native builds only when they are needed, in the background, and tell the user they will be slow.
- Packages installed with `apk` live in Linux's own disk, not in the workspace: they stay with the pod, but the host's processes do not see them.
