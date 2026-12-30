import { copyFile, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { prepareQuestCatalog } from "./quest-catalog.mjs";

const [flexPath, javaPath, playerGlobalPath] = process.argv.slice(2);
if (process.platform !== "win32" || !flexPath || !javaPath || !playerGlobalPath) {
  console.error("Uso no Windows: bun client/launcher/windows/build-windows.mjs CAMINHO_FLEX JAVA_EXE PLAYERGLOBAL_HOME");
  process.exit(1);
}

const source = fileURLToPath(new URL(".", import.meta.url));
const root = fileURLToPath(new URL("../../..", import.meta.url));
const flex = resolve(flexPath);
const server = URL.parse(process.env.BYMR_PUBLIC_ORIGIN ?? "");
if (!server || server.protocol !== "https:" || server.username || server.password ||
    server.pathname !== "/" || server.search || server.hash) {
  throw new Error("Configure BYMR_PUBLIC_ORIGIN com a origem HTTPS pública do jogo.");
}
const origin = server.origin + "/";
const version = (await Bun.file(join(source, "version.txt")).text()).trim();
if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version) ||
    version.split(".").some(part => Number(part) > 65534)) {
  throw new Error("Use MAJOR.MINOR.PATCH em version.txt, com cada componente até 65534.");
}
const buildRoot = join(root, "dist", "windows-flash-launcher");
await mkdir(buildRoot, { recursive: true });
const work = await mkdtemp(join(buildRoot, "build-"));
const output = join(root, "bin", "launcher");
await mkdir(output, { recursive: true });

const buildInfo = join(work, "LauncherBuild.cs");
await writeFile(buildInfo, `using System.Reflection;

[assembly: AssemblyVersion("${version}.0")]
[assembly: AssemblyFileVersion("${version}.0")]
[assembly: AssemblyInformationalVersion("${version}")]

internal static class LauncherBuild
{
    internal const string PublicOrigin = "${origin}";
}
`);

async function run(command, env = process.env) {
  const process = Bun.spawn(command, { cwd: root, env, stdout: "inherit", stderr: "inherit" });
  const exitCode = await process.exited;
  if (exitCode !== 0) throw new Error("Falha na compilação (código " + exitCode + "): " + command[0]);
}

const profile = (await Bun.file(join(root, "asconfig.local.json")).json()).compilerOptions;
const movie = "QuintalDosMonstros.swf";
await run([
  resolve(javaPath), "-Xmx1536m", "-Dsun.io.useCanonCaches=false",
  "-Djava.util.Arrays.useLegacyMergeSort=true", "-jar", join(flex, "lib", "mxmlc.jar"),
  "+flexlib=" + join(flex, "frameworks"), "-debug=false", "-output=" + join(work, movie),
  "-target-player=" + profile["target-player"], "-swf-version=" + profile["swf-version"],
  "-default-frame-rate=" + profile["default-frame-rate"], "-default-background-color=" + profile["default-background-color"],
  "-default-size=" + profile["default-size"].width + "," + profile["default-size"].height,
  "-optimize=true", "-strict=true", "-warnings=false", "-use-network=true",
  "-advanced-telemetry=true", "-static-link-runtime-shared-libraries=true",
  "-source-path+=client/scripts", "-library-path=playerglobal.swc," + join(flex, "frameworks", "libs", "framework.swc"),
  "-define=CONFIG::SERVER_URL,'" + origin + "'", "-define=CONFIG::CDN_URL,'" + origin + "'",
  "client/scripts/GAME.as",
], { ...process.env, PLAYERGLOBAL_HOME: resolve(playerGlobalPath) });

const missionAssets = join(work, "mission-assets");
await prepareQuestCatalog(root, missionAssets);
const missionArchive = join(work, "mission-assets.zip");
await run(["tar.exe", "-a", "-cf", missionArchive, "-C", missionAssets, "catalog.json", "images"]);

const csc = join(process.env.WINDIR ?? "C:\\Windows", "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");
const brand = join(root, "server", "public", "brand");
const windowsFlags = [csc, "/nologo", "/target:winexe", "/platform:anycpu", "/optimize+", "/codepage:65001",
  "/reference:System.Windows.Forms.dll", "/win32icon:" + join(brand, "quintal.ico")];
const launcher = "Quintal dos Monstros.exe";
await run([
  ...windowsFlags, "/reference:System.Drawing.dll", "/reference:System.Net.Http.dll", "/reference:System.Web.Extensions.dll",
  "/reference:System.IO.Compression.dll", "/reference:System.Security.dll",
  "/resource:" + join(brand, "fortaleza-qdm.jpg") + ",fortaleza-qdm.jpg",
  "/resource:" + missionArchive + ",mission-assets.zip",
  "/out:" + join(work, launcher), buildInfo,
  ...["AbrirJogo.cs", "AccountApi.cs", "FlashHandoff.cs", "FlashChatRelay.cs", "LauncherForm.cs", "LauncherShell.cs", "LauncherTheme.cs",
      "LauncherCommunity.cs", "LauncherChat.cs", "LauncherAccount.cs", "LauncherModerationData.cs", "LauncherFriendNotifications.cs",
      "LauncherProfiles.cs", "LauncherModerationEvents.cs", "LauncherModerationShiny.cs", "LauncherNewsManagement.cs", "LauncherCarousel.cs",
      "LauncherAttackHistory.cs", "LauncherFanQuest.cs", "LauncherUpdater.cs", "LauncherSavedAccounts.cs", "SavedLauncherAccounts.cs",
      "LauncherInfrastructure.cs"]
    .map(file => join(source, file)),
]);

await copyFile(join(root, "client", "archived", "flashplayers", "flashplayer.exe"), join(work, "FlashPlayer.exe"));
await copyFile(join(root, "LICENSE"), join(work, "LICENSE.txt"));
await copyFile(join(root, "NOTICE.txt"), join(work, "NOTICE.txt"));
const payload = join(work, "payload.zip");
await run(["tar.exe", "-a", "-cf", payload, "-C", work, launcher, movie, "FlashPlayer.exe", "LICENSE.txt", "NOTICE.txt"]);

const installer = join(output, `Quintal-dos-Monstros-Setup-v${version}.exe`);
await run([
  ...windowsFlags, "/reference:Microsoft.CSharp.dll", "/reference:System.IO.Compression.dll",
  "/reference:System.IO.Compression.FileSystem.dll", "/resource:" + payload + ",payload.zip",
  "/out:" + installer, buildInfo, join(source, "Setup.cs"),
]);
const checksum = await Bun.CryptoHasher.hash("sha256", await Bun.file(installer).arrayBuffer(), "hex");
await writeFile(installer + ".sha256", checksum + "  " + `Quintal-dos-Monstros-Setup-v${version}.exe\n`);
const releaseTag = `launcher-v${version}`;
const releaseManifest = {
  tag_name: releaseTag,
  draft: false,
  prerelease: false,
  assets: [{
    name: "Quintal-dos-Monstros-Setup.exe",
    state: "uploaded",
    size: Bun.file(installer).size,
    digest: `sha256:${checksum}`,
    browser_download_url: `https://github.com/MuriloIuryBarbosa/backyard-monsters-reffited-a-shurillos-project/releases/download/${releaseTag}/Quintal-dos-Monstros-Setup.exe`,
  }],
};
await writeFile(join(output, `launcher-release-v${version}.json`), JSON.stringify(releaseManifest, null, 2) + "\n");
console.log("Instalador: " + installer);
