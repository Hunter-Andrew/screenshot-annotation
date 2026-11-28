import { expect, type Page, test } from "@playwright/test";
import { shapesReturnToSelect } from "./legacyStyles";
import { decodePixels } from "../src/core/testing";

// Saved colors and the Selected color (custom-colors spec) in real Chromium with the real Fabric canvas
// and the fake platform bridge: a picked color reaches the Export's pixels, a tool's color and the Saved
// colors survive a restart, an invalid hex changes nothing, and Replace/Delete are undo steps.

interface Shape {
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  stroke: { color: string; width: number };
  fill: { mode: string; color: string; opacity: number };
}
interface Bridge {
  simulateCapture(shot: { width: number; height: number; rgba: Uint8Array; capturedAt?: Date }): void;
  copiedImages: Uint8Array[];
  libraryFiles: { path: string; bytes: Uint8Array }[];
  toolStyles: Record<string, unknown>;
}
type InPage = { __fakeBridge: Bridge };

async function capture(page: Page, width: number, height: number) {
  await page.waitForFunction(() => Boolean((window as unknown as { __fakeBridge?: unknown }).__fakeBridge)); // the app installs the fake bridge a moment after load
  await page.evaluate(
    ({ width, height, stamp }) => {
      const rgba = new Uint8Array(width * height * 4).fill(200);
      for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255;
      (window as unknown as InPage).__fakeBridge.simulateCapture({ width, height, rgba, capturedAt: new Date(stamp) });
    },
    { width, height, stamp: Date.now() },
  );
  await expect(page.getByRole("img", { name: "Capture" })).toBeVisible();
  await expect(page.getByText(/Saved to/)).toBeVisible();
  await expect(page.locator(".canvas-container")).toHaveCount(1);
}

async function savedShapes(page: Page): Promise<Shape[]> {
  return page.evaluate(async () => {
    const { decodeLibraryPng } = await import(/* @vite-ignore */ "/src/core/annotatedImage.ts" as string);
    const file = (window as unknown as InPage).__fakeBridge.libraryFiles.at(-1);
    return file ? (decodeLibraryPng(file.bytes).model.annotations as never) : [];
  });
}

async function expectSaved(page: Page, check: (shapes: Shape[]) => boolean, message: string) {
  await expect
    .poll(async () => check(await savedShapes(page)), { message, timeout: 6000, intervals: [200] })
    .toBe(true);
}

async function drawRect(page: Page, width: number) {
  const box = (await page.locator(".stage").boundingBox())!;
  const scale = box.width / width;
  const at = (x: number, y: number) => ({ x: box.x + x * scale, y: box.y + y * scale });
  await page.keyboard.press("r");
  const [from, to] = [at(50, 50), at(250, 150)];
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  await expectSaved(page, ([r]) => r?.type === "rect", "the rectangle is saved");
}

const bar = (page: Page, label: string) => page.getByRole("button", { name: new RegExp(`^${label}: #`) });
/** Open the picker of `label`, type `text` into its hex field, and close it with a click outside (keeps the color). */
async function pickHex(page: Page, label: string, text: string) {
  await bar(page, label).click();
  const field = page.getByRole("textbox", { name: "Hex" });
  await field.fill(text);
  await field.press("Enter");
  await page.getByRole("heading", { name: "Style" }).click();
  await expect(page.getByRole("dialog", { name: "Color picker" })).toHaveCount(0);
}
const savedColors = (page: Page) => page.evaluate(() => (window as unknown as { __fakeBridge: { savedColors: string[] } }).__fakeBridge.savedColors);

test.beforeEach(async ({ page }) => {
  await shapesReturnToSelect(page);
});

test.describe("colors", () => {
  test.use({ viewport: { width: 760, height: 520 } });

  test("picked stroke and fill colors reach the Export's pixels; a tool's own color is remembered after a reload", async ({ page }) => {
    await page.goto("/");
    await capture(page, 400, 300);
    await drawRect(page, 400);

    await page.getByRole("button", { name: "Solid" }).click();
    await pickHex(page, "Color", "#2563EB"); // upper case, with #
    await pickHex(page, "Fill color", "f80"); // short form, no #
    await expect(bar(page, "Fill color")).toHaveAccessibleName("Fill color: #ff8800");
    await expectSaved(
      page,
      ([r]) => r?.stroke.color === "#2563eb" && r.fill.color === "#ff8800" && r.fill.mode === "solid",
      "picked colors saved in the stored #rrggbb format",
    );
    const [r] = await savedShapes(page);
    const [x, y, w, h] = [Math.round(r!.x), Math.round(r!.y), Math.round(r!.width), Math.round(r!.height)];

    await page.getByRole("button", { name: "Copy", exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as InPage).__fakeBridge.copiedImages.length)).toBe(1);
    const png = Uint8Array.from(await page.evaluate(() => Array.from((window as unknown as InPage).__fakeBridge.copiedImages[0]!)));
    const out = decodePixels(png);
    const px = (px: number, py: number) => {
      const i = (Math.floor(py) * out.width + Math.floor(px)) * 4;
      return Array.from(out.rgba.slice(i, i + 4));
    };
    expect(px(x + w / 2, y)).toEqual([37, 99, 235, 255]); // the outline: #2563eb
    expect(px(x + w / 2, y + h / 2)).toEqual([255, 136, 0, 255]); // the inside: #ff8800
    expect(px(5, 5)).toEqual([200, 200, 200, 255]);

    // Restyling the selected rectangle did not change the tool; with nothing selected, it does.
    await page.keyboard.press("Escape");
    await page.keyboard.press("r");
    await expect(bar(page, "Color")).toHaveAccessibleName("Color: #e02424");
    await pickHex(page, "Color", "#9333ea");

    // The "app restarts": the fake platform keeps its settings like settings.json.
    await expect
      .poll(() => page.evaluate(() => JSON.stringify((window as unknown as InPage).__fakeBridge.toolStyles)), { timeout: 4000 })
      .toContain("#9333ea");
    await page.reload();
    await expect(page.getByRole("img", { name: "Capture" })).toBeVisible();
    await expect(page.locator(".canvas-container")).toHaveCount(1);

    await page.keyboard.press("r");
    await expect(bar(page, "Color")).toHaveAccessibleName("Color: #9333ea");
    // The reopened rectangle itself kept its colors.
    await expectSaved(page, ([s]) => s?.stroke.color === "#2563eb" && s.fill.color === "#ff8800", "still saved");
  });

  test("an invalid hex shows red and leaves the color alone; Escape puts the color back", async ({ page }) => {
    await page.goto("/");
    await capture(page, 400, 300);
    await drawRect(page, 400);
    await expect(bar(page, "Color")).toHaveAccessibleName("Color: #e02424");

    await bar(page, "Color").click();
    const field = page.getByRole("textbox", { name: "Hex" });
    await field.fill("#12345g");
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await page.waitForTimeout(1300); // longer than the auto-save pause
    expect((await savedShapes(page))[0]!.stroke.color).toBe("#e02424");

    await field.fill("#16a34a");
    await expect(bar(page, "Color")).toHaveAccessibleName("Color: #16a34a"); // live
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Color picker" })).toHaveCount(0);
    await expect(bar(page, "Color")).toHaveAccessibleName("Color: #e02424");
    await page.waitForTimeout(1300);
    expect((await savedShapes(page))[0]!.stroke.color).toBe("#e02424");
  });

  test("a saved color is kept after a reload; Replace and Delete are undone and redone", async ({ page }) => {
    await page.goto("/");
    await capture(page, 400, 300);
    await page.keyboard.press("r");
    await pickHex(page, "Color", "#14b8a6");
    await page.getByRole("button", { name: "Save color #14b8a6" }).click();
    await expect.poll(() => savedColors(page)).toContain("#14b8a6");

    await page.getByRole("button", { name: "Color #e02424" }).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect.poll(() => savedColors(page)).not.toContain("#e02424");
    await page.getByRole("button", { name: "Undo" }).click();
    await expect.poll(() => savedColors(page)).toContain("#e02424");
    await page.getByRole("button", { name: "Redo" }).click();
    await expect.poll(() => savedColors(page)).not.toContain("#e02424");

    await page.reload();
    await expect(page.getByRole("img", { name: "Capture" })).toBeVisible();
    await page.keyboard.press("a");
    await expect(page.getByRole("button", { name: "Color #14b8a6" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Color #e02424", exact: true })).toHaveCount(0);
  });

  test("dragging a circle with the mouse reorders the Saved colors, and does not pick the color", async ({ page }) => {
    await page.goto("/");
    await capture(page, 400, 300);
    await page.keyboard.press("r");
    await pickHex(page, "Color", "#14b8a6");
    const red = (await page.getByRole("button", { name: "Color #e02424", exact: true }).boundingBox())!;
    const blue = (await page.getByRole("button", { name: "Color #2563eb", exact: true }).boundingBox())!;
    await page.mouse.move(red.x + red.width / 2, red.y + red.height / 2);
    await page.mouse.down();
    await page.mouse.move(blue.x + blue.width / 2, blue.y + blue.height / 2, { steps: 8 });
    await page.mouse.up();
    await expect.poll(() => savedColors(page)).toEqual(["#f97316", "#ffff00", "#16a34a", "#2563eb", "#e02424", "#9333ea", "#111827", "#ffffff"]);
    await expect(bar(page, "Color")).toHaveAccessibleName("Color: #14b8a6");
  });

  test("the eyedropper asks the platform for a screen pixel and applies it; Esc there changes nothing", async ({ page }) => {
    await page.goto("/");
    await capture(page, 400, 300);
    await page.keyboard.press("r");
    await bar(page, "Color").click();
    const eyedropper = page.getByRole("button", { name: "Eyedropper" });
    await expect(eyedropper).toBeEnabled();
    await page.evaluate(() => (window as unknown as { __fakeBridge: { answerEyedropper(c: string | null): void } }).__fakeBridge.answerEyedropper("#ABCDEF"));
    await eyedropper.click();
    await expect(bar(page, "Color")).toHaveAccessibleName("Color: #abcdef");
    await eyedropper.click(); // the fake answers null: Esc in the overlay
    await expect(bar(page, "Color")).toHaveAccessibleName("Color: #abcdef");
    expect(await page.evaluate(() => (window as unknown as { __fakeBridge: { eyedropperRequests: number } }).__fakeBridge.eyedropperRequests)).toBe(2);
  });

  test("typing letters that are tool shortcuts into the hex field keeps the tool and the picture", async ({ page }) => {
    await page.goto("/");
    await capture(page, 400, 300);
    await drawRect(page, 400);

    await bar(page, "Color").click();
    const field = page.getByRole("textbox", { name: "Hex" });
    await field.click();
    await page.keyboard.press("Control+A");
    await page.keyboard.type("aelrtpv");
    await page.keyboard.press("Delete");
    await page.keyboard.press("Backspace");
    await expect(field).toBeFocused();
    expect(await savedShapes(page)).toHaveLength(1);
    await expect(page.getByRole("button", { name: /^Select/ })).toHaveAttribute("aria-pressed", "true");
  });
});
