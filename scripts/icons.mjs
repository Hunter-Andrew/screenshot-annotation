// `npm run icons`: regenerate src-tauri/icons and the MSIX package's images
// (src-tauri/windows/msix/Assets) from assets/icon-source.png.
//
// Runs `tauri icon` into a temp folder (it writes ~50 files for every platform), copies only the
// files the app uses, and removes the temp folder. Replace the source file, run this, commit.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const USED = ["32x32.png", "128x128.png", "128x128@2x.png", "icon.png", "icon.ico"];
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "assets", "icon-source.png");
const target = join(root, "src-tauri", "icons");
const msixAssets = join(root, "src-tauri", "windows", "msix", "Assets");

/**
 * The MSIX package's images (Microsoft Store ticket 04): file name -> size in pixels. The scale and
 * target-size qualifiers let Windows pick a sharp image for the Start menu, taskbar and Store; the
 * package's resources.pri (made by `makepri` in scripts/msix.mjs) indexes them. The source has a
 * transparent background, so the "unplated" taskbar images are the same pictures.
 */
const MSIX_ASSETS = {
  "Square44x44Logo.scale-100.png": 44,
  "Square44x44Logo.scale-200.png": 88,
  ...Object.fromEntries(
    [16, 24, 32, 48, 256].flatMap((size) => [
      [`Square44x44Logo.targetsize-${size}.png`, size],
      [`Square44x44Logo.targetsize-${size}_altform-unplated.png`, size],
    ]),
  ),
  "Square150x150Logo.scale-100.png": 150,
  "Square150x150Logo.scale-200.png": 300,
  "StoreLogo.scale-100.png": 50,
  "StoreLogo.scale-200.png": 100,
};

if (!existsSync(source)) {
  console.error(`Missing ${source}. Put the square 1024 px transparent PNG there.`);
  process.exit(1);
}

const temp = mkdtempSync(join(tmpdir(), "app-icons-"));
try {
  const tauriCli = join(root, "node_modules", "@tauri-apps", "cli", "tauri.js");
  const run = spawnSync(process.execPath, [tauriCli, "icon", source, "-o", temp], { stdio: "inherit", cwd: root });
  if (run.status !== 0) {
    console.error("`tauri icon` failed; src-tauri/icons was left unchanged.");
    process.exit(run.status ?? 1);
  }
  const missing = USED.filter((file) => !readdirSync(temp).includes(file));
  if (missing.length > 0) {
    console.error(`\`tauri icon\` did not produce: ${missing.join(", ")}. src-tauri/icons was left unchanged.`);
    process.exit(1);
  }
  mkdirSync(target, { recursive: true });
  for (const file of USED) copyFileSync(join(temp, file), join(target, file));
  console.log(`Updated ${USED.join(", ")} in src-tauri/icons.`);

  const sizes = [...new Set(Object.values(MSIX_ASSETS))];
  const sized = join(temp, "msix");
  const runSized = spawnSync(process.execPath, [tauriCli, "icon", source, "-o", sized, "--png", sizes.join(",")], {
    stdio: "inherit",
    cwd: root,
  });
  if (runSized.status !== 0) {
    console.error("`tauri icon --png` failed; the MSIX images were left unchanged.");
    process.exit(runSized.status ?? 1);
  }
  mkdirSync(msixAssets, { recursive: true });
  for (const [file, size] of Object.entries(MSIX_ASSETS)) copyFileSync(join(sized, `${size}x${size}.png`), join(msixAssets, file));
  console.log(`Updated ${Object.keys(MSIX_ASSETS).length} images in src-tauri/windows/msix/Assets. Review and commit.`);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
