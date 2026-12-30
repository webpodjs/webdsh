---
name: webpod-tools
description: "Install and use command-line tools in the WebDSH pod with wpm (WebPod's tool packages), pin them for a project, and find out where a command runs."
whenToUse: "A command is not found, a task needs a tool the pod may not have (python, sqlite3, postgres, php, duckdb, pandoc, ...), or a project should pin its tools."
---

# WebPod tools and wpm

The pod's commands are node 24 (npm, npx), the shell, and tool packages: programs built for WebAssembly, each an npm package `@webpodjs/tool-<name>`. wpm installs them into `~/.webpod` and puts their commands on `PATH` (`~/.webpod/bin`). They run on the host, in the page's JavaScript engine: no Linux, fast to start.

## What is there from the start

| Commands | From |
|---|---|
| `cd`, `echo`, `printf`, `test`, `env`, `which`, `kill`, `cat`, `head`, `tail`, `wc`, `mkdir`, `rm`, `cp`, `mv`, `touch`, `ln`, `chmod`, `sleep`, `seq`, `uname`, `ps`, `timeout`, `du`, `df`, `stat`, `file`, `tree` | the shell's builtins |
| `ls`, `sort`, `uniq`, `cut`, `tr`, `date`, `mktemp`, `realpath`, `tee`, `base64`, `sha256sum`, ... | coreutils |
| `grep`, `sed`, `awk`, `find`, `xargs`, `diff`, `patch`, `cmp`, `tar`, `gzip`, `gunzip`, `bzip2`, `unzip`, `xxd`, `strings`, `less`, `vi` | busybox |
| `rg`, `jq`, `git`, `curl` | their packages |

Each package downloads the first time one of its commands runs (and the page fetches them in the background after it starts). Not there: `zip`, `bc`, `top`, `lsof`, `make`, compilers, `python` (below).

## Installing more

```sh
wpm install pyodide        # python, python3, pip (see the webpod-python skill)
wpm install sqlite3 duckdb # a command's name works for its package
wpm list                   # installed packages and their commands
wpm which python           # what a command runs, and which version
wpm remove duckdb
```

| Package | Commands | Download |
|---|---|---|
| `pyodide` | `python`, `python3`, `pip` | 6.9 MB |
| `cpython` | `python3.15`, `pip3.15` | 18 MB |
| `sqlite` | `sqlite3` | 1.0 MB |
| `postgres` | `postgres`, `initdb`, `psql`, `pg_isready`, `pg_dump` | 7.9 MB |
| `valkey` | `valkey-server`, `redis-server`, `valkey-cli`, `redis-cli` | 1.0 MB |
| `php` | `php`, `composer` | 10.7 MB |
| `duckdb` | `duckdb` | 11.3 MB |
| `pandoc` | `pandoc` | 17.5 MB |

- wpm downloads from npm's registry through the pod's network and checks each tarball's sha512. An install needs to write `~/.webpod`: when the sandbox refuses it, run the install outside the sandbox.
- `wpm install --json <name>` prints the package's version and integrity.
- `node`, `npm`, `npx`, `sh`, `bash` and `env` are never a tool's commands.

## Pinning a project's tools

```sh
cd /workspace/my-app
wpm install --save jq sqlite3   # pins version and integrity in .webpod/tools.json: commit it
wpm install                     # in another pod: installs what .webpod/tools.json pins
```

A pin holds for commands run in that directory and below it. Commit `.webpod/tools.json`; leave `.webpod/cache/` out.

## Limits worth knowing

- **sqlite3**: no WAL mode; no `.system` or `.shell`.
- **coreutils**: no `chown`, `id` or file modes (`cp -p` keeps none). Local time is UTC.
- **git**: local commands and `https://` remotes work. `submodule`, `rebase -i`, `credential`, signing, `lfs` and `--help` run in Linux's own git (webpod-linux). A checkout does not set the executable bit: `chmod +x` scripts after cloning.
- **curl**: HTTP/1.1 only, no SSH protocols.
- A remote without cross-origin headers fails from both git and curl (the browser's rules: see the network notes in the system prompt).
