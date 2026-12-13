import { describe, expect, it } from "vitest";
// A plain .mjs script (not type-checked: scripts/ is outside tsconfig.json's include).
import { isAllowed, render } from "./third-party-notices.mjs";

describe("third-party notices: licence allow-list", () => {
  it("allows permissive licences and choices that include one", () => {
    expect(isAllowed("MIT")).toBe(true);
    expect(isAllowed("MIT OR Apache-2.0")).toBe(true);
    expect(isAllowed("MIT/Apache-2.0")).toBe(true);
    expect(isAllowed("Apache-2.0 / MIT")).toBe(true);
    expect(isAllowed("(MIT OR Apache-2.0) AND Unicode-3.0")).toBe(true);
    expect(isAllowed("Apache-2.0 WITH LLVM-exception")).toBe(true);
    expect(isAllowed("GPL-3.0 OR MIT")).toBe(true);
  });

  it("refuses copyleft, unknown and missing licences", () => {
    expect(isAllowed("GPL-3.0")).toBe(false);
    expect(isAllowed("AGPL-3.0 AND MIT")).toBe(false);
    expect(isAllowed("LGPL-2.1-or-later")).toBe(false);
    expect(isAllowed(undefined)).toBe(false);
    expect(isAllowed("")).toBe(false);
  });

  it("lists packages with the same licence text once, under one copy", () => {
    const out: string = render([
      { name: "b", version: "1.0.0", license: "MIT", texts: ["MIT text"] },
      { name: "a", version: "2.0.0", license: "MIT", texts: ["MIT  text"] },
      { name: "c", version: "1.0.0", license: "Zlib", texts: ["Zlib text"] },
    ]);
    expect(out.match(/MIT\s+text/g)).toHaveLength(1);
    expect(out).toMatch(/a 2\.0\.0 \(MIT\)\nb 1\.0\.0 \(MIT\)/);
    expect(out).toContain("Zlib text");
  });
});
