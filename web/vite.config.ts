import { cpSync, existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, extname, join, resolve, sep } from "node:path";
import type { Connect, Plugin } from "vite";
import { defineConfig } from "vite";
import webpod from "@webpodjs/vite-plugin";
import { handleCorsProxy } from "../deploy/src/proxy/cors-proxy.js";
import { gitRequests, hostsOf } from "../deploy/src/proxy/git.js";

const ROOT = resolve(import.meta.dirname, "..");
const WEBPOD = resolve(import.meta.dirname, ".webpod");
const DSH = JSON.parse(readFileSync(join(ROOT, "dsh.json"), "utf8")) as { version: string; prefix: string; port: number };
// The released web frontend (@deepseek-ai/dsh-web-frontend's dist/), served as it is at the page's root.
const FRONTEND = join(dirname(createRequire(import.meta.url).resolve("@deepseek-ai/dsh-web-frontend/package.json")), "dist");
// The packed Host tree (pack/pack.mjs), served under /dsh/.
const TREE = resolve(process.env.WEBDSH_DSH_PACK ?? join(ROOT, "dist", "dsh-pack"));

const MIME: Record<string, string> = {
  ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".woff2": "font/woff2", ".ttf": "font/ttf",
  ".wasm": "application/wasm", ".webmanifest": "application/manifest+json", ".gz": "application/octet-stream",
};

function serveDir(prefix: string, dir: string, skip?: (path: string) => boolean): Connect.NextHandleFunction {
  return (req, res, next) => {
    const url = (req.url ?? "").split("?")[0];
    if (!url.startsWith(prefix)) return next();
    const rel = decodeURIComponent(url.slice(prefix.length));
    if (skip?.(rel)) return next();
    const file = join(dir, rel);
    if (!(file + sep).startsWith(dir + sep) || !existsSync(file) || !statSync(file).isFile()) return next();
    res.setHeader("Content-Type", MIME[extname(file)] ?? "application/octet-stream");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("Cache-Control", "no-cache");
    res.end(readFileSync(file));
  };
}

/**
 * The web frontend: its files at the page's root (but its index.html, whose head index.html takes after its own:
 * the boot gate and src/main.ts first), served by vite dev and vite preview, copied into the build.
 */
function dshFrontend(): Plugin {
  const installed = JSON.parse(readFileSync(join(FRONTEND, "..", "package.json"), "utf8")).version;
  if (installed !== DSH.version) throw new Error("@deepseek-ai/dsh-web-frontend " + installed + " is installed, dsh.json names " + DSH.version + ": npm install");
  const head = /<head>([\s\S]*)<\/head>/.exec(readFileSync(join(FRONTEND, "index.html"), "utf8"))![1]
    .replace(/^\s*<meta charset[^>]*>\s*$|^\s*<meta name="viewport"[^>]*>\s*$/gm, "")
    .replace(/(src|href)="\.\//g, '$1="/');
  let outDir = "dist";
  const notIndex = (rel: string) => rel === "" || rel === "index.html";
  return {
    name: "webdsh:frontend",
    configResolved(config) { outDir = resolve(config.root, config.build.outDir); },
    // After Vite's own transforms: these are the frontend's built files, not modules of this page.
    // (index.html's only: the tests' pages, e2e/*.html, are pages of their own)
    transformIndexHtml: { order: "post", handler: (html, ctx) => (ctx.path === "/index.html" ? html.replace("</head>", head.trim() + "\n  </head>") : html) },
    configureServer(server) { server.middlewares.use(serveDir("/", FRONTEND, notIndex)); },
    configurePreviewServer(server) { server.middlewares.use(serveDir("/", FRONTEND, notIndex)); },
    closeBundle() { cpSync(FRONTEND, outDir, { recursive: true, filter: (src) => src !== join(FRONTEND, "index.html") }); },
  };
}

/** The packed Host tree under /dsh/ (src/hostTree.ts): served by vite dev and vite preview, copied into the build. */
function dshTree(): Plugin {
  let outDir = "dist";
  return {
    name: "webdsh:tree",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
      if (!existsSync(join(TREE, "dsh-tree.json"))) config.logger.warn("webdsh: no packed Host tree in " + TREE + ": run node pack/pack.mjs");
    },
    configureServer(server) { server.middlewares.use(serveDir("/dsh/", TREE)); },
    configurePreviewServer(server) { server.middlewares.use(serveDir("/dsh/", join(outDir, "dsh"))); },
    closeBundle() { if (existsSync(join(TREE, "dsh-tree.json"))) cpSync(TREE, join(outDir, "dsh"), { recursive: true }); },
  };
}

/**
 * The pod's CORS proxy under /_proxy (git's smart HTTP), as the site's Worker serves it (deploy/src/proxy/): for the
 * dev execution origin (port + 2 of the other loopback name; WEBDSH_PROXY_ORIGINS replaces it, WEBDSH_PROXY_GIT_HOSTS
 * the git hosts). Not /_auth/github: the Host, which uses it, is in the pod, whose loopback is its own, not this
 * server's (src/host.ts, githubAuthEndpoint).
 */
function gitProxy(): Plugin {
  let origins: string[] = [];
  const originsOf = (port: number | undefined) => process.env.WEBDSH_PROXY_ORIGINS
    ? process.env.WEBDSH_PROXY_ORIGINS.split(/[\s,]+/).filter(Boolean)
    : ["localhost", "127.0.0.1"].map((h) => "http://" + h + ":" + ((port ?? 8090) + 2));
  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    const url = req.url ?? "";
    if (!url.startsWith("/_proxy/")) return next();
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", async () => {
      try {
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
        const method = req.method ?? "GET";
        const request = new Request("http://" + (req.headers.host ?? "localhost") + url, { method, headers, body: method === "POST" ? Buffer.concat(chunks) : undefined });
        const response = await handleCorsProxy(request, { kinds: [gitRequests(hostsOf(process.env.WEBDSH_PROXY_GIT_HOSTS))], origins }) ?? new Response("not found\n", { status: 404 });
        // (read whole before the status goes out: an upstream that drops the connection midway is a 502)
        let data: Buffer;
        try {
          data = Buffer.from(await response.arrayBuffer());
        } catch {
          res.statusCode = 502;
          res.end("upstream failed\n");
          return;
        }
        res.statusCode = response.status;
        response.headers.forEach((v, k) => res.setHeader(k, v));
        res.end(data);
      } catch (e) {
        next(e);
      }
    });
  };
  return {
    name: "webdsh:git-proxy",
    configureServer(server) { origins = originsOf(server.config.server.port); server.middlewares.use(middleware); },
    configurePreviewServer(server) { origins = originsOf(server.config.preview.port); server.middlewares.use(middleware); },
  };
}

/**
 * Where the sites' partitions are (/_partitions, for the SDK), as the site's Worker says (deploy/src/worker.js): locally
 * <key>.localhost on the server's port.
 */
function partitionsRoute(): Plugin {
  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    if ((req.url ?? "").split("?")[0] !== "/_partitions") return next();
    const port = (req.headers.host ?? "").split(":")[1];
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.end(JSON.stringify({ version: 1, partitions: "http://{key}.localhost" + (port ? ":" + port : "") }) + "\n");
  };
  return {
    name: "webdsh:partitions",
    configureServer(server) { server.middlewares.use(middleware); },
    configurePreviewServer(server) { server.middlewares.use(middleware); },
  };
}

export default defineConfig({
  server: { port: 8090 },
  preview: { port: 8090 },
  // assets/ is the web frontend's.
  build: { target: "es2022", assetsDir: "webdsh" },
  define: {
    __WEBDSH_DSH__: JSON.stringify(DSH),
    // The hosts of WebDSH (WEBDSH_SITE_HOSTS, comma-separated: the deployments', as deploy/wrangler.toml's HOST) and the
    // domain of their sites' partitions (WEBDSH_PARTITION_DOMAIN: its PARTITION_DOMAIN): the partitions are
    // <key>-<a host's first label>.<the domain> (src/embedMode.ts); <key>.localhost locally, whatever they say.
    __WEBDSH_SITE_HOSTS__: JSON.stringify((process.env.WEBDSH_SITE_HOSTS ?? "dsh.webpod.top,dsh-staging.webpod.top").split(/[\s,]+/).filter(Boolean)),
    __WEBDSH_PARTITION_DOMAIN__: JSON.stringify(process.env.WEBDSH_PARTITION_DOMAIN ?? "webpodapps.top"),
    // A deployment's execution origin on WebDSH's own site (src/execOrigin.ts): WEBDSH_EXEC_SAME_SITE_URL, and where it
    // is used, WEBDSH_EXEC_SAME_SITE (webkit, the default; ios; all; none).
    __WEBDSH_EXEC_SAME_SITE__: JSON.stringify({ url: process.env.WEBDSH_EXEC_SAME_SITE_URL ?? "", where: process.env.WEBDSH_EXEC_SAME_SITE ?? "webkit" }),
  },
  plugins: [
    webpod({
      engine: join(WEBPOD, "engine"),
      images: { "node-fast": join(WEBPOD, "images", "node-fast") },
      hostExec: { dir: join(WEBPOD, "host-exec"), tree: join(WEBPOD, "npm-tree.bin") },
      // WEBDSH_EXEC_URL: the deployed execution origin a build boots its pods in; unset, the one vite preview serves.
      executionOrigin: { outDir: process.env.WEBDSH_EXEC_OUT_DIR ?? "dist-exec", ...(process.env.WEBDSH_EXEC_URL ? { url: process.env.WEBDSH_EXEC_URL } : {}) },
    }),
    dshFrontend(),
    dshTree(),
    gitProxy(),
    partitionsRoute(),
  ],
});
