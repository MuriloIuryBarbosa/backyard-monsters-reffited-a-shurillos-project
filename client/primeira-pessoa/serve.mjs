import { fileURLToPath } from "node:url";

const root = new URL("./", import.meta.url);
const assetRoot = new URL("../../server/public/assets/", import.meta.url);
const files = {
  "/": new URL("index.html", root),
  "/style.css": new URL("style.css", root),
  "/game.js": new URL("game.js", root),
  "/model.js": new URL("model.js", root),
  "/assets/grass.png": new URL("yardbg/grass/2174_isograss1_isograss1.png", assetRoot),
  "/assets/townhall.png": new URL("buildings/townhall/top.3.png", assetRoot),
  "/assets/silo.png": new URL("buildings/storagesilo/top.3.png", assetRoot),
  "/assets/goo.png": new URL("buildings/goofactory.v2/top.1.png", assetRoot),
  "/assets/hatchery.png": new URL("buildings/hatchery/top.3.png", assetRoot),
  "/assets/monster.png": new URL("monsters/C1-150.png", assetRoot),
};

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 4177,
  async fetch(request) {
    const url = files[new URL(request.url).pathname];
    if (!url) return new Response("Não encontrado", { status: 404 });
    const file = Bun.file(fileURLToPath(url));
    if (!(await file.exists())) return new Response("Arquivo ausente", { status: 500 });
    return new Response(file, { headers: { "Cache-Control": "no-store" } });
  },
});

console.log(`Protótipo disponível em ${server.url}`);
