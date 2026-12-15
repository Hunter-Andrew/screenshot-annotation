import { expect, type Page, test } from "@playwright/test";

// Copy and paste of Annotations in real Chromium with the real Fabric canvas and the fake bridge: select, Ctrl+C,
// Ctrl+V. The copies land 20 px off, on top, selected, as one Undo step; the real clipboard is used.

interface Bridge {
  simulateCapture(shot: { width: number; height: number; rgba: Uint8Array; capturedAt?: Date }): void;
  libraryFiles: { path: string; bytes: Uint8Array }[];
  copiedImages: Uint8Array[];
}
type InPage = { __fakeBridge: Bridge };
interface Box {
  id: string;
  type: string;
  x: number;
  y: number;
}

test.use({ viewport: { width: 1300, height: 760 } });

async function capture(page: Page, width: number, height: number) {
  await page.waitForFunction(() => Boolean((window as unknown as { __fakeBridge?: unknown }).__fakeBridge));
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

const saved = (page: Page): Promise<Box[]> =>
  page.evaluate(async () => {
    const { decodeLibraryPng } = await import(/* @vite-ignore */ "/src/core/annotatedImage.ts" as string);
    const file = (window as unknown as InPage).__fakeBridge.libraryFiles.at(-1);
    return file ? (decodeLibraryPng(file.bytes).model.annotations as Box[]) : [];
  });

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}

const places = async (page: Page) => (await saved(page)).map((a) => [Math.round(a.x), Math.round(a.y)]);

test("Ctrl+C then Ctrl+V pastes a moved copy of the selected rectangle, selected, and one Undo takes it back", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await capture(page, 600, 400);
  await page.getByRole("button", { name: "100%" }).click();
  const box = (await page.locator(".stage").boundingBox())!;
  const at = (x: number, y: number) => ({ x: box.x + x, y: box.y + y });

  await page.keyboard.press("r");
  await drag(page, at(40, 60), at(120, 120));
  await expect.poll(() => places(page), { timeout: 6000 }).toEqual([[40, 60]]);
  // The Rectangle tool keeps drawing: pick it with the Select tool (a click on its top edge).
  await page.keyboard.press("v");
  await page.mouse.click(at(80, 60).x, at(80, 60).y);

  await page.keyboard.press("Control+c");
  await expect(page.getByRole("status")).toHaveText("Copied 1 Annotation");
  await page.keyboard.press("Control+v");
  await expect.poll(() => places(page), { timeout: 6000 }).toEqual([[40, 60], [60, 80]]);
  await page.keyboard.press("Control+v");
  await expect.poll(() => places(page), { timeout: 6000 }).toEqual([[40, 60], [60, 80], [80, 100]]);
  const ids = (await saved(page)).map((a) => a.id);
  expect(new Set(ids).size).toBe(3);
  expect(await page.evaluate(() => (window as unknown as InPage).__fakeBridge.copiedImages.length)).toBe(0);

  // The paste is selected: dragging it moves the copy, not the original.
  await drag(page, at(100, 100), at(200, 200));
  await expect.poll(() => places(page), { timeout: 6000 }).toEqual([[40, 60], [60, 80], [180, 200]]);

  await page.keyboard.press("Control+z"); // the move
  await page.keyboard.press("Control+z"); // the second paste
  await expect.poll(() => places(page), { timeout: 6000 }).toEqual([[40, 60], [60, 80]]);
});

test("a picture copied after the Annotations wins the paste", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await capture(page, 600, 400);
  await page.getByRole("button", { name: "100%" }).click();
  const box = (await page.locator(".stage").boundingBox())!;
  await page.keyboard.press("r");
  await drag(page, { x: box.x + 40, y: box.y + 60 }, { x: box.x + 120, y: box.y + 120 });
  await expect.poll(async () => (await saved(page)).length, { timeout: 6000 }).toBe(1);
  await page.keyboard.press("v");
  await page.mouse.click(box.x + 80, box.y + 60);
  await page.keyboard.press("Control+c");
  await expect(page.getByRole("status")).toHaveText("Copied 1 Annotation");

  // Something else is copied elsewhere: a picture now sits on the clipboard.
  await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 8;
    canvas.height = 4;
    canvas.getContext("2d")!.fillRect(0, 0, 8, 4);
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), "image/png"));
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
  });
  await page.keyboard.press("Control+v");
  await expect.poll(async () => (await saved(page)).map((a) => a.type), { timeout: 6000 }).toEqual(["rect", "image"]);
});
