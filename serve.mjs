import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 8080);
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".bmp": "image/bmp",
  ".tga": "application/octet-stream",
  ".dae": "application/xml",
  ".xml": "application/xml",
  ".cfg": "text/plain; charset=utf-8",
  ".mat": "application/xml",
  ".ent": "application/xml",
  ".ogg": "audio/ogg",
  ".hps": "text/plain; charset=utf-8",
  ".snt": "application/xml",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
  ".vert": "text/plain; charset=utf-8",
  ".frag": "text/plain; charset=utf-8"
};

function loadGameRoot() {
  const cfgPath = path.join(root, "local-game.json");
  if (!fs.existsSync(cfgPath)) return null;
  const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
  if (!cfg.root || !fs.existsSync(cfg.root)) return null;
  return cfg.root;
}

const gameRoot = loadGameRoot();

function send(res, code, body, type) {
  res.writeHead(code, {
    "Content-Type": type || "text/plain; charset=utf-8",
    "Cache-Control": "no-cache"
  });
  res.end(body);
}

function safeJoin(base, reqPath) {
  const decoded = decodeURIComponent(reqPath.split("?")[0]);
  const cleaned = decoded.replace(/^\/+/, "").replace(/\\/g, "/");
  const full = path.normalize(path.join(base, cleaned));
  const rel = path.relative(base, full);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return null;
  return full;
}

const server = http.createServer((req, res) => {
  const url = req.url || "/";
  if (url.startsWith("/game-index")) {
    if (!gameRoot) {
      send(res, 404, "local-game.json missing");
      return;
    }
    const files = [];
    const walk = (dir, base) => {
      for (const name of fs.readdirSync(dir)) {
        const full = path.join(dir, name);
        const rel = base ? base + "/" + name : name;
        if (fs.statSync(full).isDirectory()) walk(full, rel);
        else files.push(rel.replace(/\\/g, "/"));
      }
    };
    walk(gameRoot, "");
    send(res, 200, JSON.stringify(files), "application/json; charset=utf-8");
    return;
  }

  if (url.startsWith("/game/")) {
    if (!gameRoot) {
      send(res, 404, "local-game.json missing");
      return;
    }
    const filePath = safeJoin(gameRoot, url.slice("/game/".length));
    if (!filePath || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      send(res, 404, "not found");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { "Content-Type": mime[ext] || "application/octet-stream" });
    fs.createReadStream(filePath).pipe(res);
    return;
  }

  let rel = url.split("?")[0];
  if (rel === "/") rel = "/index.html";
  const filePath = safeJoin(root, rel);
  if (!filePath || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    send(res, 404, "not found");
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { "Content-Type": mime[ext] || "application/octet-stream" });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(port, "0.0.0.0", () => {
  process.stdout.write("http://localhost:" + port + "\n");
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    if (!list) continue;
    for (const info of list) {
      if (info.family === "IPv4" && !info.internal) {
        process.stdout.write("http://" + info.address + ":" + port + "\n");
      }
    }
  }
});
