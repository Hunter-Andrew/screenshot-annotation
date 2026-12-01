import type { TestType } from "@playwright/test";

/**
 * For the specs that measure the canvas at fixed screen positions, one screen pixel per image pixel: Fit
 * enlarges a small Capture to fill the editor by default, which would put it at some other zoom. These specs
 * turn "Enlarge small images to fit" off, so a Capture smaller than the editor still fits at exactly 100%;
 * e2e/zoom.spec.ts covers the enlarging itself.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function nativeSizeFit(test: TestType<any, any>) {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      try {
        const stored = JSON.parse(localStorage.getItem("fake.imageSettings") ?? "{}");
        localStorage.setItem("fake.imageSettings", JSON.stringify({ ...stored, fitEnlarges: false }));
      } catch {
        // storage unavailable: the spec runs with the defaults
      }
    });
  });
}
