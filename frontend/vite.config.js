import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { createReadStream } from "node:fs";
import { cp, lstat, readFile, realpath, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const mediaTypes = {
  ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".bmp": "image/bmp",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
};

async function buildLocationIndex(root) {
  const dir = path.join(root, "locations");
  const index = JSON.parse(await readFile(path.join(dir, "index.json"), "utf8"));
  const locations = await Promise.all(index.locations.map(async (entry) => {
    // 目录由运营端维护，历史数据可能暂缺详情。保留索引记录供客户端回退。
    if (!entry?.slug || path.basename(entry.slug) !== entry.slug || entry.slug.startsWith(".")) return entry;
    try {
      const detail = JSON.parse(await readFile(path.join(dir, entry.slug, "info.json"), "utf8"));
      return { ...detail, ...entry };
    } catch {
      return entry;
    }
  }));
  return JSON.stringify({ ...index, locations });
}

function knowledgeBaseStaticPlugin() {
  let root;
  return {
    name: "knowledge-base-static",
    configResolved(config) {
      root = path.resolve(config.root, "../knowledge-base");
    },
    configureServer(server) {
      server.middlewares.use("/knowledge-base", async (req, res) => {
        if (req.method !== "GET" && req.method !== "HEAD") {
          res.writeHead(405, { Allow: "GET, HEAD" }).end();
          return;
        }
        try {
          const url = decodeURIComponent((req.url || "/").split("?")[0]);
          let target = await realpath(path.resolve(root, "." + url));
          let info = await stat(target);
          if (info.isDirectory()) {
            target = await realpath(path.join(target, "index.json"));
            info = await stat(target);
          }
          const relative = path.relative(root, target);
          const type = mediaTypes[path.extname(target).toLowerCase()];
          if (relative.startsWith(".." + path.sep) || path.isAbsolute(relative) || !type || !info.isFile()) {
            res.writeHead(404).end();
            return;
          }
          res.setHeader("Content-Type", type);
          res.setHeader("Cache-Control", "no-cache");
          if (relative === path.join("locations", "index.json")) {
            res.end(req.method === "HEAD" ? undefined : await buildLocationIndex(root));
            return;
          }
          const etag = 'W/"' + info.size + "-" + Math.trunc(info.mtimeMs) + '"';
          res.setHeader("ETag", etag);
          if (req.headers["if-none-match"] === etag) {
            res.writeHead(304).end();
            return;
          }
          res.setHeader("Content-Length", info.size);
          if (req.method === "HEAD") {
            res.end();
            return;
          }
          const stream = createReadStream(target);
          res.on("close", () => stream.destroy());
          stream.on("error", () => res.destroy()).pipe(res);
        } catch (error) {
          const status = error instanceof URIError ? 400 : 404;
          res.writeHead(status).end();
        }
      });
    },
    async writeBundle({ dir }) {
      const dest = path.join(dir, "knowledge-base");
      await cp(root, dest, {
        recursive: true,
        filter: async (src) => {
          const info = await lstat(src);
          return info.isDirectory() || (info.isFile() && Boolean(mediaTypes[path.extname(src).toLowerCase()]));
        },
      });
      await writeFile(path.join(dest, "locations", "index.json"), await buildLocationIndex(root));
    },
  };
}

export default defineConfig({
  plugins: [react(), knowledgeBaseStaticPlugin()],
  server: {
    host: '0.0.0.0', // 显式设置为 0.0.0.0 确保 Docker 外可访问
    port: 5173,
    allowedHosts: [
      'your-lugu-lake.online',
      'www.your-lugu-lake.online',
      'your-lugu-lake.duckdns.org',
      '.duckdns.org',
      'localhost',
      '127.0.0.1'
    ],
    strictPort: false,
    proxy: {
      '/api': {
        // 重要：如果你后端在宿主机，请尝试使用 'http://host.docker.internal:8000'
        target: process.env.VITE_PROXY_TARGET || 'http://127.0.0.1:8000',
        changeOrigin: true
      },
      '/uploads': {
        target: process.env.VITE_PROXY_TARGET || 'http://127.0.0.1:8000',
        changeOrigin: true
      }
    },
  },
  preview: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: ['your-lugu-lake.duckdns.org', '.duckdns.org', 'localhost', '127.0.0.1'],
  },
});
