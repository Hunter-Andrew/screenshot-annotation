import { expect, test } from "@playwright/test";

// The editor's top bar never makes the page wider than the window: a narrow window wraps it onto a second row.
// (When it did, clicking Copy at the far right scrolled the whole editor sideways, under the pointer.)

for (const width of [760, 1024, 1280, 1920]) {
  test(`at ${width} px wide the page does not scroll sideways and every top-bar button is inside the window`, async ({ page }) => {
    await page.setViewportSize({ width, height: 600 });
    await page.goto("/");
    await expect(page.getByRole("button", { name: "New From Clipboard" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const rights = await page.locator(".topbar > button").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().right));
    for (const right of rights) expect(right).toBeLessThanOrEqual(width);
  });
}
