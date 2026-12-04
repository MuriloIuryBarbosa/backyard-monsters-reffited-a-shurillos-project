import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

// Some legacy definitions name art that is absent from the asset pack.
// Use the corresponding building, resource, or creature art from the game.
const legacyArtwork = {
  "building-cannon.v2.png": "popups/building-cannon.png",
  "building-tesla.png": "popups/front_page/fp_tesla.jpg",
  "building-twig-l3.png": "buildings/twigsnapper.v2/top.3.png",
  "building-pebbles-l3.v2.png": "buildings/pebbleshiner.v2/top.3.png",
  "building-putty-l3.v2.png": "buildings/puttysquisher.v2/top.3.png",
  "building-putty-l3.png": "buildings/puttysquisher.v2/top.3.png",
  "building-goo-l3.v2.png": "buildings/goofactory.v2/top.3.png",
  "building-goo-l3.png": "buildings/goofactory.v2/top.3.png",
  "building-townhall-l3.v4.png": "popups/building-townhall-L3.v2.png",
  "mushroombooty.png": "popups/goldmushroom.png",
  "mushroompizza.png": "popups/mushroomsoup.png",
  "building-under_hall1.png": "buildings/itownhall/top.1.v2.png",
  "building-under_hall2.png": "buildings/itownhall/top.2.v2.png",
  "building-under_hall3.png": "buildings/itownhall/top.3.v2.png",
  "building_inferno_academy.png": "buildingbuttons/inferno_monster_academy.jpg",
  "building-magma_tower.png": "buildingbuttons/magma_tower.v2.jpg",
  "building-quake_tower.png": "buildingbuttons/quake_tower.v2.jpg",
  "inferno_monster2.png": "monsters/zagnoid.png",
  "inferno_monster3.png": "monsters/malphus.png",
  "inferno_monster4.png": "monsters/valgos.png",
  "inferno_monster5.png": "monsters/balthazar.png",
  "inferno_monster6.png": "monsters/grokus.v2.png",
  "inferno_monster7.png": "monsters/sabnox.png",
  "inferno_monster8.png": "monsters/wormzer.png",
};

function literalField(definition, field) {
  const expression = definition.match(new RegExp(`"${field}"\\s*:\\s*([^,\\r\\n]+)`))?.[1]?.trim();
  if (!expression || !/^(?:"[^"]*"|\d+)(?:\s*\+\s*(?:"[^"]*"|\d+))*$/.test(expression)) return "";
  return expression.match(/"[^"]*"|\d+/g)
    .map(token => token.startsWith('"') ? JSON.parse(token) : token)
    .join("");
}

function missionTitle(definition, strings, key, id) {
  const substitutions = new Map();
  for (const [, variable, text, number, translation] of definition.matchAll(
    /"(v\d+)"\s*:\s*(?:"([^"]*)"|(\d+)|KEYS\.Get\("#([^"]+)#"\))/g
  )) {
    substitutions.set(variable, translation ? strings[`#${translation}#`] ?? strings[translation] : text ?? number);
  }
  const title = strings[key] || "";
  const formatted = title.replace(/#(v\d+)#/g, (_, variable) => substitutions.get(variable) || "…")
    .replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
  if (!formatted) return "Missão " + id;
  return formatted.includes("…") ? formatted + " · " + id : formatted;
}

/** Package the symbols and illustrations from the same quest definitions as the SWF. */
export async function prepareQuestCatalog(root, destination, { web = false } = {}) {
  const assets = join(root, "server", "public", "assets");
  const strings = await Bun.file(join(root, "server", "public", "gamestage", "assets", "portuguese.json")).json();
  const files = Array.from(new Bun.Glob("**/*").scanSync({ cwd: assets }))
    .map(path => path.replaceAll("\\", "/"));
  const assetPaths = new Map(files.map(path => [path.toLowerCase(), path]));
  const generic = assetPaths.get("popups/completequest.png");
  if (!generic) throw new Error("Ilustração padrão das missões ausente.");
  if (!web) await mkdir(join(destination, "images"), { recursive: true });

  const catalog = [];
  const packaged = new Map();
  for (const [region, path] of [["surface", "QUESTS.as"], ["inferno", "INFERNO_QUESTS.as"]]) {
    const gameQuests = await Bun.file(join(root, "client", "scripts", path)).text();
    const entries = new Map();
    for (const definition of gameQuests.split(/(?="id"\s*:)/g).slice(1)) {
      const id = literalField(definition, "id");
      const name = literalField(definition, "name");
      const symbol = literalField(definition, "questicon");
      const illustration = literalField(definition, "questimage");
      if (!id || !name || (!symbol && !illustration)) continue;

      const image = assetPaths.get(("missionicon/" + symbol).toLowerCase())
        ?? assetPaths.get(("popups/" + symbol).toLowerCase())
        ?? assetPaths.get(("popups/" + illustration).toLowerCase())
        ?? assetPaths.get(legacyArtwork[illustration.toLowerCase()]?.toLowerCase())
        ?? generic;
      if (!web && !packaged.has(image)) {
        const file = (packaged.size + 1) + "-" + basename(image);
        await copyFile(join(assets, image), join(destination, "images", file));
        packaged.set(image, "images/" + file);
      }
      entries.set(id, { id, region, title: missionTitle(definition, strings, name, id), image: web ? image : packaged.get(image) });
    }
    if (!entries.size) throw new Error("Nenhuma missão encontrada em " + path);
    catalog.push(...entries.values());
  }
  const fallbackImage = packaged.get(generic);
  if (!web && !fallbackImage) await copyFile(join(assets, generic), join(destination, "images", "mission.png"));
  await writeFile(join(destination, web ? "quest-catalog.json" : "catalog.json"), JSON.stringify({
    missions: catalog,
    fallbackImage: web ? generic : fallbackImage ?? "images/mission.png",
  }, null, web ? 2 : undefined) + (web ? "\n" : ""));
}

if (import.meta.main) {
  const root = fileURLToPath(new URL("../../..", import.meta.url));
  await prepareQuestCatalog(root, join(root, "server", "public"), { web: true });
}
