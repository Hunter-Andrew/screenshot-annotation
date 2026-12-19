// Packs the Microsoft Store build (ADR 0014, Microsoft Store ticket 04): the release exe that `tauri build`
// already made, the MSIX images and a manifest filled from src-tauri/windows/msix/identity.json and the
// version in tauri.conf.json. Windows only past the staging step: it needs makepri, makeappx and (for the
// test-signed copy) signtool from the Windows SDK that GitHub's windows-latest runner has.
//
//   node scripts/msix.mjs [--exe <path>] [--out <dir>] [--stage-only]
//
// Writes to <out> (default src-tauri/target/msix):
//   Sigil_<X.Y.Z.0>_x64.msix              unsigned; the Store signs what it publishes
//   Sigil_<X.Y.Z.0>_x64.msixupload        what Partner Center takes (a zip holding the .msix)
//   Sigil_<X.Y.Z.0>_x64_test-signed.msix  only when MSIX_TEST_CERT_PFX (base64) and MSIX_TEST_CERT_PASSWORD
//                                         are set: for sideloading on the test PC

import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const MSIX_DIR = join(root, "src-tauri", "windows", "msix");
/** The exe `tauri build` writes (Cargo package name `screenshot-annotation`). */
export const EXECUTABLE = "screenshot-annotation.exe";

/** Bytes only the Owner build carries (`OWNER_MARKER` in src-tauri/src/build_kind.rs; Microsoft Store ticket 21). */
export const OWNER_MARKER = "SIGIL-OWNER-BUILD-7f3a";

/** Whether an exe's bytes are the Owner build's, which must never be packed for the Store. */
export function isOwnerBuild(bytes) {
  return Buffer.from(bytes).includes(OWNER_MARKER);
}

/** MSIX versions have four numeric parts, each 0 to 65535; the Store requires the last to be 0. */
export function msixVersion(appVersion) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(appVersion);
  if (!match || match.slice(1).some((part) => Number(part) > 65535)) {
    throw new Error(`App version "${appVersion}" cannot be an MSIX version (need X.Y.Z, each 0 to 65535).`);
  }
  return `${match[1]}.${match[2]}.${match[3]}.0`;
}

function xmlEscape(text) {
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Package/Identity/Name: 3 to 50 letters, digits, dots and dashes. */
export function checkIdentity(identity) {
  const problems = [];
  if (!/^[A-Za-z0-9.-]{3,50}$/.test(identity.name ?? "")) problems.push(`name "${identity.name}" must be 3-50 letters, digits, dots or dashes`);
  if (!/^CN=/.test(identity.publisher ?? "")) problems.push(`publisher "${identity.publisher}" must be a distinguished name starting CN=`);
  for (const key of ["publisherDisplayName", "displayName", "description"]) {
    if (!identity[key]) problems.push(`${key} is missing`);
  }
  if (problems.length) throw new Error(`src-tauri/windows/msix/identity.json: ${problems.join("; ")}`);
}

/** The manifest with every {{...}} filled; fails on an unknown or unfilled placeholder. */
export function renderManifest(template, identity, version) {
  checkIdentity(identity);
  const values = {
    NAME: identity.name,
    PUBLISHER: identity.publisher,
    PUBLISHER_DISPLAY_NAME: identity.publisherDisplayName,
    DISPLAY_NAME: identity.displayName,
    DESCRIPTION: identity.description,
    VERSION: version,
    EXECUTABLE,
  };
  return template.replace(/\{\{([A-Z_]+)\}\}/g, (whole, key) => {
    if (!(key in values)) throw new Error(`AppxManifest.template.xml: unknown placeholder ${whole}`);
    return xmlEscape(values[key]);
  });
}

/** The newest Windows SDK tool folder (…\Windows Kits\10\bin\10.0.x.y\x64) holding `tool`. */
function sdkTool(tool) {
  const bin = join(process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)", "Windows Kits", "10", "bin");
  const versions = existsSync(bin)
    ? readdirSync(bin)
        .filter((v) => /^10\.\d+\.\d+\.\d+$/.test(v) && existsSync(join(bin, v, "x64", tool)))
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    : [];
  if (!versions.length) throw new Error(`${tool} not found under ${bin}: install the Windows SDK.`);
  return join(bin, versions.at(-1), "x64", tool);
}

function run(tool, args) {
  console.log(`> ${tool} ${args.join(" ")}`);
  execFileSync(tool, args, { stdio: "inherit" });
}

function option(name, fallback) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

function main() {
  const exe = option("--exe", join(root, "src-tauri", "target", "release", EXECUTABLE));
  const out = option("--out", join(root, "src-tauri", "target", "msix"));
  const stageOnly = process.argv.includes("--stage-only");

  const appVersion = JSON.parse(readFileSync(join(root, "src-tauri", "tauri.conf.json"), "utf8")).version;
  const version = msixVersion(appVersion);
  const identity = JSON.parse(readFileSync(join(MSIX_DIR, "identity.json"), "utf8"));
  const manifest = renderManifest(readFileSync(join(MSIX_DIR, "AppxManifest.template.xml"), "utf8"), identity, version);
  if (identity.placeholder) {
    const note = "MSIX identity is still a placeholder (src-tauri/windows/msix/identity.json); Partner Center will refuse this package until the real identity is filled in (ticket 01).";
    console.log(process.env.GITHUB_ACTIONS ? `::warning title=Placeholder MSIX identity::${note}` : `Warning: ${note}`);
  }
  if (!existsSync(exe)) throw new Error(`${exe} not found: run \`npx tauri build\` first.`);

  const stage = join(out, "stage");
  rmSync(out, { recursive: true, force: true });
  mkdirSync(stage, { recursive: true });
  if (isOwnerBuild(readFileSync(exe))) {
    throw new Error(`${exe} is the Owner build (compiled with the \`unlimited\` feature): build without it for the Store.`);
  }
  copyFileSync(exe, join(stage, EXECUTABLE));
  cpSync(join(MSIX_DIR, "Assets"), join(stage, "Assets"), { recursive: true });
  writeFileSync(join(stage, "AppxManifest.xml"), manifest);
  console.log(`Staged ${identity.name} ${version} in ${stage}`);
  if (stageOnly) return;

  // resources.pri indexes the scale and target-size images, so Windows can pick a sharp one.
  const makepri = sdkTool("makepri.exe");
  const priConfig = join(out, "priconfig.xml");
  run(makepri, ["createconfig", "/cf", priConfig, "/dq", "en-US", "/pv", "10.0.0", "/o"]);
  run(makepri, ["new", "/pr", stage, "/cf", priConfig, "/mn", join(stage, "AppxManifest.xml"), "/of", join(stage, "resources.pri"), "/o"]);

  const base = `Sigil_${version}_x64`;
  const msix = join(out, `${base}.msix`);
  run(sdkTool("makeappx.exe"), ["pack", "/d", stage, "/p", msix, "/o"]);

  // A .msixupload is a zip holding the .msix (Compress-Archive insists on the .zip extension).
  const zip = join(out, `${base}.zip`);
  run("powershell", ["-NoProfile", "-NonInteractive", "-Command", `Compress-Archive -Path '${msix}' -DestinationPath '${zip}' -Force`]);
  copyFileSync(zip, join(out, `${base}.msixupload`));
  rmSync(zip);

  const pfx = process.env.MSIX_TEST_CERT_PFX;
  const password = process.env.MSIX_TEST_CERT_PASSWORD;
  if (pfx && password) {
    const certFile = join(tmpdir(), `sigil-msix-test-${process.pid}.pfx`);
    writeFileSync(certFile, Buffer.from(pfx, "base64"));
    try {
      const signed = join(out, `${base}_test-signed.msix`);
      copyFileSync(msix, signed);
      // signtool refuses a certificate whose subject differs from the manifest's Publisher.
      execFileSync(sdkTool("signtool.exe"), ["sign", "/fd", "SHA256", "/f", certFile, "/p", password, signed], { stdio: "inherit" });
      console.log(`Test-signed copy: ${signed}`);
    } finally {
      rmSync(certFile, { force: true });
    }
  } else if (pfx || password) {
    throw new Error("Set both MSIX_TEST_CERT_PFX and MSIX_TEST_CERT_PASSWORD, or neither.");
  } else {
    console.log("No test certificate configured: skipped the test-signed copy.");
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
