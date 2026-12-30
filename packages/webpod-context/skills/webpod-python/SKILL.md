---
name: webpod-python
description: "Run Python in the WebDSH pod: choose between Pyodide (python, pip) and CPython for WASI (python3.15), install packages, run servers, and know what neither can do."
whenToUse: "A task runs Python code, pip-installs packages, or starts a Python web server in the pod."
---

# Python in the pod

The pod has no Python until it is installed. Two packages, both on the host (no Linux):

| | Pyodide (`wpm install pyodide`) | CPython for WASI (`wpm install cpython`) |
|---|---|---|
| Commands | `python`, `python3`, `pip` | `python3.15`, `cpython`, `pip3.15` |
| Version | CPython 3.14 for emscripten | CPython 3.15 |
| Packages | pure-Python wheels and Pyodide's builds of binary ones: numpy, pandas, scipy, matplotlib, pydantic, ... | pure-Python only |
| Threads | none (`threading.Thread.start` raises) | yes |
| Servers | asyncio (uvicorn, FastAPI, aiohttp), WSGI (`flask run`, Django's `runserver`, `python -m http.server`) | `http.server`, socketserver, threads |
| Browser | needs JSPI: Chrome 137+, Firefox 153+, Safari 27+ (else exit 126) | any |

Use Pyodide by default (`python`, numpy and friends); CPython when the code needs threads, or the browser lacks JSPI.

## Pyodide

```sh
wpm install pyodide
python -m venv .venv && . .venv/bin/activate   # optional; pip installs into ~/.local otherwise
pip install requests numpy
python app.py
```

- `pip` resolves with Pyodide's micropip: PyPI's pure-Python wheels, Pyodide's own builds of binary packages, and pure-Python sdists or projects (`pip install .`, `-e .`). Not C extensions that Pyodide has not built, nor other platforms' wheels. Downloads are cached in `~/.cache/webpod-python`.
- `sys.platform` is `"emscripten"`; errno numbers are emscripten's (ENOENT is 44).
- `subprocess`, `os.system` and `os.popen` run the pod's programs; no `preexec_fn`, `pass_fds`, `multiprocessing` or threads.
- Servers: bind `127.0.0.1` or `0.0.0.0` and a port, start them in the background, then `open_preview` the port. Reloaders (`flask run --debug`, `uvicorn --reload`) work. No TLS servers, UDP or unix sockets.
- HTTP clients (`requests`, `urllib`, `httpx`) reach servers that allow cross-origin requests.
- matplotlib: save figures to files (`plt.savefig("out.png")`) and show the file; there is no display.

## CPython for WASI

```sh
wpm install cpython
python3.15 -m pip install rich      # pure-Python packages
python3.15 script.py
```

- `subprocess`, `os.posix_spawn`, `os.kill`, sockets, `ssl`, `threading` and `concurrent.futures`' thread pools work; no `fork` or `multiprocessing`.
- `python3.15` is a light interpreter for scripts (0.2 s to start).

## When neither will do

Packages with C extensions that Pyodide has not built, or a specific Python of the distribution: Linux's Python, `apk add python3 py3-pip` (webpod-linux). It runs on an emulated CPU, many times slower: say so to the user first.
