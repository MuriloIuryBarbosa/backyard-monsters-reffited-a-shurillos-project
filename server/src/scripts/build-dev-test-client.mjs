import { copyFile, mkdir, mkdtemp, unlink } from "node:fs/promises";
import { isIPv4 } from "node:net";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const [address, sdk, asconfigc, java = "java"] = process.argv.slice(2);
const local = address === "127.0.0.1";
const [first, second] = (address ?? "").split(".").map(Number);
const tailnet = isIPv4(address ?? "") && first === 100 && second >= 64 && second <= 127;

if ((!local && !tailnet) || !sdk || !asconfigc) {
  console.error("Uso: bun server/src/scripts/build-dev-test-client.mjs IP_TAILSCALE FLEX_SDK ASCONFIGC_JAR [JAVA]");
  process.exit(1);
}

const root = fileURLToPath(new URL("../../../", import.meta.url));
const bin = join(root, "bin");
const origin = local ? "http://127.0.0.1:13001/" : `http://${address}:3001/`;
const config = await Bun.file(join(root, "asconfig.local.json")).json();
const compiler = config.compilerOptions;
compiler["source-path"] = compiler["source-path"].map((path) => join(root, path));
compiler["library-path"] = compiler["library-path"].map((path) =>
  path.startsWith("${flexlib}/") ? path : join(root, path)
);
for (const entry of compiler.define) {
  if (["CONFIG::SERVER_URL", "CONFIG::CDN_URL"].includes(entry.name)) entry.value = `'${origin}'`;
}

await mkdir(bin, { recursive: true });
const output = await mkdtemp(join(bin, local ? "teste-local-" : "teste-dev-"));
compiler.output = join(output, "BackyardMonsters.swf");
const configFile = join(output, "asconfig.json");
await Bun.write(configFile, JSON.stringify(config, null, 2));

try {
  const build = Bun.spawn([
    java, "-jar", resolve(asconfigc), "--project", configFile, "--sdk", resolve(sdk), "--debug", "false",
  ], { cwd: root, stdout: "inherit", stderr: "inherit" });
  const status = await build.exited;
  if (status !== 0 || !(await Bun.file(compiler.output).exists())) {
    throw new Error("A compilação do cliente de teste falhou.");
  }
} finally {
  await unlink(configFile);
}

await copyFile(join(root, "client/archived/flashplayers/flashplayer.exe"), join(output, "FlashPlayer.exe"));
await Bun.write(join(output, "Abrir-jogo.cmd"),
  '@echo off\r\n"%~dp0FlashPlayer.exe" "%~dp0BackyardMonsters.swf"\r\n');
console.log(`Cliente preparado para ${origin} em ${output}`);
