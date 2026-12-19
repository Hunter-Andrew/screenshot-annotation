import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// A plain .mjs script (not type-checked: scripts/ is outside tsconfig.json's include).
import { checkIdentity, isOwnerBuild, msixVersion, OWNER_MARKER, renderManifest } from "./msix.mjs";

const template = readFileSync("src-tauri/windows/msix/AppxManifest.template.xml", "utf8");
const identity = JSON.parse(readFileSync("src-tauri/windows/msix/identity.json", "utf8"));
const tauriVersion: string = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")).version;

describe("MSIX packaging", () => {
  it("refuses the Owner build: its marker matches the one in build_kind.rs", () => {
    const rust = readFileSync("src-tauri/src/build_kind.rs", "utf8");
    expect(rust).toContain(`b"${OWNER_MARKER}`);
    expect(isOwnerBuild(Buffer.from(`MZ...${OWNER_MARKER}: compiled with the unlimited feature...`))).toBe(true);
    expect(isOwnerBuild(Buffer.from("MZ... an ordinary Store exe ..."))).toBe(false);
  });

  it("turns the app version into an MSIX version ending in .0", () => {
    expect(msixVersion("1.2.2")).toBe("1.2.2.0");
    expect(msixVersion("10.0.65535")).toBe("10.0.65535.0");
    expect(() => msixVersion("1.2")).toThrow();
    expect(() => msixVersion("1.2.3-beta")).toThrow();
    expect(() => msixVersion("1.70000.0")).toThrow();
  });

  it("fills every placeholder from identity.json and the app's version", () => {
    const manifest: string = renderManifest(template, identity, msixVersion(tauriVersion));
    expect(manifest).not.toMatch(/\{\{/);
    expect(manifest).toContain(`Version="${tauriVersion}.0"`);
    expect(manifest).toContain(`Name="${identity.name}"`);
    expect(manifest).toContain('Executable="screenshot-annotation.exe"');
    expect(manifest).toContain('MinVersion="10.0.17763.0"');
    expect(manifest).toContain('<rescap:Capability Name="runFullTrust" />');
    expect(manifest).toContain('Category="windows.startupTask"');
  });

  it("escapes XML in the identity's text", () => {
    const manifest: string = renderManifest(template, { ...identity, description: 'Capture & "annotate" <fast>' }, "1.0.0.0");
    expect(manifest).toContain("Capture &amp; &quot;annotate&quot; &lt;fast&gt;");
  });

  it("refuses an invalid identity", () => {
    expect(() => checkIdentity({ ...identity, name: "has spaces" })).toThrow(/name/);
    expect(() => checkIdentity({ ...identity, publisher: "Andrew" })).toThrow(/CN=/);
    expect(() => checkIdentity({ ...identity, displayName: "" })).toThrow(/displayName/);
  });

  it("every image the manifest names has its scale-100 file", () => {
    const assets = new Set(
      (readFileSync("src-tauri/windows/msix/AppxManifest.template.xml", "utf8").match(/Assets\\[A-Za-z0-9]+\.png/g) ?? []).map(
        (a) => a.replace("Assets\\", "").replace(".png", ".scale-100.png"),
      ),
    );
    const files = readdirSync("src-tauri/windows/msix/Assets");
    for (const asset of assets) expect(files).toContain(asset);
  });
});
