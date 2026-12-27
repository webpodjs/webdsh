import { defineConfig } from "vite";
import webpod from "@webpodjs/vite-plugin";

export default defineConfig({
  server: { port: 5180, strictPort: true, host: "localhost", cors: true },
  plugins: [
    webpod({
      // Host-only pods: no engine, no image; the execution origin is served on port + 2 of 127.0.0.1.
      hostExec: { tree: "./.webpod/npm-tree-0.6.1.bin" },
    }),
    {
      // The DSH tree's chunks are fetched by the execution origin (another site): CORS and CORP.
      name: "dsh-tree-headers",
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.url?.startsWith("/dsh/")) {
            res.setHeader("Access-Control-Allow-Origin", "*");
            res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
          }
          next();
        });
      },
    },
  ],
});
