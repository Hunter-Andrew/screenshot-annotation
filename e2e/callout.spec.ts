import { expect, type Page, test } from "@playwright/test";
import { legacyTextStyles } from "./legacyStyles";
import { decodePixels, hasChunk } from "../src/core/testing";
import { liveArea } from "./liveCanvas";

// The Callout in real Chromium with the real Fabric canvas and the fake bridge.

interface Callout {
  id: string;
  type: "callout";
  x: number;
  y: number;
  width: number;
  text: string;
  tip?: { x: number; y: number };
  stroke: { color: string; width: number };
  fill: { mode: string; color: string };
}
interface Bridge {
  simulateCapture(shot: { width: number; height: number; rgba: Uint8Array; capturedAt?: Date }): void;
  copiedImages: Uint8Array[];
  libraryFiles: { path: string; bytes: Uint8Array }[];
}
type InPage = { __fakeBridge: Bridge };

test.use({ viewport: { width: 1100, height: 760 } });

async function capture(page: Page, width: number, height: number) {
  await page.waitForFunction(() => Boolean((window as unknown as { __fakeBridge?: unknown }).__fakeBridge)); // the app installs the fake bridge a moment after load
  await page.evaluate(
    ({ width, height }) => {
      const rgba = new Uint8Array(width * height * 4).fill(200);
      for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
      (window as unknown as InPage).__fakeBridge.simulateCapture({ width, height, rgba, capturedAt: new Date() });
    },
    { width, height },
  );
  await expect(page.getByRole("img", { name: "Capture" })).toBeVisible();
  await expect(page.getByText(/Saved to/)).toBeVisible();
  await expect(page.locator(".canvas-container")).toHaveCount(1);
}

async function saved(page: Page): Promise<Callout[]> {
  return page.evaluate(async () => {
    const { decodeLibraryPng } = await import(/* @vite-ignore */ "/src/core/annotatedImage.ts" as string);
    const file = (window as unknown as InPage).__fakeBridge.libraryFiles.at(-1);
    return file ? (decodeLibraryPng(file.bytes).model.annotations as never) : [];
  });
}

async function expectSaved(page: Page, check: (c: Callout[]) => boolean, message: string) {
  await expect.poll(async () => check(await saved(page)), { message, timeout: 6000, intervals: [200] }).toBe(true);
}

async function copyPixels(page: Page) {
  const before = await page.evaluate(() => (window as unknown as InPage).__fakeBridge.copiedImages.length);
  await page.getByRole("button", { name: "Copy", exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as InPage).__fakeBridge.copiedImages.length)).toBe(before + 1);
  const bytes = await page.evaluate(() => Array.from((window as unknown as InPage).__fakeBridge.copiedImages.at(-1)!));
  const png = Uint8Array.from(bytes);
  const px = decodePixels(png);
  return { png, at: (x: number, y: number) => Array.from(px.rgba.slice((y * px.width + x) * 4, (y * px.width + x) * 4 + 4)) };
}

test("O draws a callout: text in a speech box and a tail you can drag", async ({ page }) => {
  await legacyTextStyles(page);
  await page.goto("/");
  await capture(page, 600, 400);
  await page.getByRole("button", { name: "100%" }).click();
  await expect(page.getByLabel("Zoom level")).toHaveText("100%");
  const box = (await page.locator(".stage").boundingBox())!;
  const at = (x: number, y: number) => ({ x: box.x + x, y: box.y + y });

  await page.keyboard.press("o");
  await expect(page.getByRole("button", { name: /^Callout/ })).toHaveAttribute("aria-pressed", "true");
  const p = at(100, 100);
  await page.mouse.click(p.x, p.y);
  await expect(page.locator("textarea")).toBeFocused();
  await page.keyboard.type("Look here");
  await page.keyboard.press("Escape");

  await expectSaved(page, ([c]) => c?.text === "Look here", "the callout is saved");
  const [made] = await saved(page);
  expect(made).toMatchObject({ type: "callout", fill: { mode: "solid", color: "#ffffff" } });
  for (const name of ["Font", "Text outline", "Stroke", "Fill"]) await expect(page.getByRole("region", { name })).toBeVisible();
  await expect(page.getByRole("region", { name: "Tail" })).toHaveCount(0); // the tailless one is the Text box tool

  // Burned in: white speech box around the text on the grey capture, and a tail below it.
  const pixels = await copyPixels(page);
  expect(pixels.at(100 - 5, 100 - 5)).toEqual([255, 255, 255, 255]); // inside the padding, left of the text
  const tailX = Math.round(made!.x + Math.min(32, made!.width / 4));
  // The tail narrows to its tip: white just under the box, and the last white row in this column is the tip.
  expect(pixels.at(tailX, Math.round(made!.y) + 40)[0]).toBeGreaterThan(230);
  let tipY = Math.round(made!.y) + 40;
  while (pixels.at(tailX, tipY + 1)[0] > 230) tipY++;
  expect(hasChunk(pixels.png, "snAP")).toBe(false);

  // Drag the tail's handle (at the tip) to the right and up: the tip is stored, relative to the box.
  // The last white row is just inside the tail's stroke: the tip (and its handle) is a few pixels further down.
  const handle = at(tailX, tipY + 4);
  await page.mouse.move(handle.x, handle.y);
  await page.mouse.down();
  await page.mouse.move(handle.x + 60, handle.y - 10, { steps: 5 });
  await page.mouse.move(handle.x + 120, handle.y - 20, { steps: 5 });
  await page.mouse.up();
  await expectSaved(page, ([c]) => !!c?.tip && c.tip.x > Math.min(32, made!.width / 4) + 80, "the dragged tip is saved");
  const [dragged] = await saved(page);
  expect(dragged!.x).toBe(made!.x); // the box did not move
});

/** The red outline of a callout on the live canvas: the box and tail's extent (the text inside is within it). */
async function redExtent(page: Page) {
  const { data, width } = (await liveArea(page))!;
  let minX = Infinity, maxX = -1, minY = Infinity, maxY = -1;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i]! > 200 && data[i + 1]! < 90 && data[i + 2]! < 90) {
      const x = (i / 4) % width;
      const y = Math.floor(i / 4 / width);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  return { minX, maxX, minY, maxY };
}

test("dragging a callout with the tail on: the press is the tip, the release is where the tail ends and the box starts, and the preview shows it", async ({ page }) => {
  await page.goto("/");
  await capture(page, 600, 400);
  await page.getByRole("button", { name: "100%" }).click();
  await expect(page.getByLabel("Zoom level")).toHaveText("100%");
  const box = (await page.locator(".stage").boundingBox())!;
  const at = (x: number, y: number) => ({ x: box.x + x, y: box.y + y });

  await page.keyboard.press("o");
  const press = at(100, 100);
  const release = at(160, 140);
  await page.mouse.move(press.x, press.y);
  await page.mouse.down();
  await page.mouse.move(release.x, release.y, { steps: 6 });
  // Live preview: the red outline runs from the press point (100, 100), the tip, and the speech box starts at the
  // release (160, 140) and extends right and down at its default size: 260 wide, 60 high, so it ends at (420, 200).
  const preview = await redExtent(page);
  expect(Math.abs(preview.minX - 100)).toBeLessThanOrEqual(3); // the tip
  expect(Math.abs(preview.minY - 100)).toBeLessThanOrEqual(3);
  expect(Math.abs(preview.maxX - 420)).toBeLessThanOrEqual(3); // the far side of the speech box
  expect(Math.abs(preview.maxY - 200)).toBeLessThanOrEqual(3);
  await page.mouse.up();
  await expect(page.locator("textarea")).toBeFocused();
  await page.keyboard.type("Here");
  await page.keyboard.press("Escape");

  await expectSaved(page, ([c]) => c?.text === "Here", "the callout is saved");
  const [made] = await saved(page);
  // The text box is padded 10 inside the speech box; the tip is the press point, relative to the text box (Fabric may shift by half a pixel).
  expect(Math.abs(made!.x - 170)).toBeLessThanOrEqual(1);
  expect(Math.abs(made!.width - 240)).toBeLessThanOrEqual(1);
  expect(Math.abs(made!.tip!.x - -70)).toBeLessThanOrEqual(1);
  expect(Math.abs(made!.tip!.y - -50)).toBeLessThanOrEqual(1);
  // What the preview showed is what was made (the tip is hidden under the tail handle once selected, so only the far side is compared).
  const final = await redExtent(page);
  expect(Math.abs(final.maxX - preview.maxX)).toBeLessThanOrEqual(2);
  expect(Math.abs(final.maxY - preview.maxY)).toBeLessThanOrEqual(2);
});

test("a callout dragged up and to the left puts its box above and left of the release, and a long text grows it", async ({ page }) => {
  // The box keeps its 240 px width (grows downward) only with the text box height limit at 2: lower widens it.
  await page.addInitScript(() => {
    const stored = JSON.parse(localStorage.getItem("fake.imageSettings") ?? "{}");
    localStorage.setItem("fake.imageSettings", JSON.stringify({ ...stored, textMaxHeightRatio: 2 }));
  });
  await page.goto("/");
  await capture(page, 600, 400);
  await page.getByRole("button", { name: "100%" }).click();
  await expect(page.getByLabel("Zoom level")).toHaveText("100%");
  const box = (await page.locator(".stage").boundingBox())!;
  const at = (x: number, y: number) => ({ x: box.x + x, y: box.y + y });

  await page.keyboard.press("o");
  await page.mouse.move(at(500, 300).x, at(500, 300).y);
  await page.mouse.down();
  await page.mouse.move(at(450, 270).x, at(450, 270).y, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.type("A much longer sentence that has to wrap onto several lines inside the callout box so that it grows");
  await page.keyboard.press("Escape");
  await expectSaved(page, ([c]) => c?.text.startsWith("A much") === true, "the callout is saved");
  const [made] = await saved(page);
  // The speech box's bottom-right corner is at the release (450, 270): the text box is 240 wide, right edge at 440.
  expect(Math.abs(made!.x + made!.width - 440)).toBeLessThanOrEqual(1);
  expect(made!.y).toBeLessThan(270);
  expect(Math.abs(made!.x + made!.tip!.x - 500)).toBeLessThanOrEqual(1);
  expect(Math.abs(made!.y + made!.tip!.y - 300)).toBeLessThanOrEqual(1);
});
