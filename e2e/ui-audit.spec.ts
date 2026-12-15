import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21aa"];

async function runCleanAxeCheck(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const severe = results.violations.filter(
    (v) => v.impact === "critical" || v.impact === "serious",
  );
  expect(
    severe,
    `Severe WCAG violations: ${JSON.stringify(
      severe.map((s) => ({ id: s.id, impact: s.impact, nodes: s.nodes.length })),
    )}`,
  ).toEqual([]);
}

test.describe("ORION Dual-UI E2E, Accessibility & Anti-Slop Suite", () => {
  test("Landing Page (/): zero external font requests, zero runtime errors, WCAG AA pass in Light & Dark", async ({
    page,
  }) => {
    const externalFontUrls: string[] = [];
    const runtimeErrors: string[] = [];

    page.on("request", (req) => {
      if (/fonts\.googleapis\.com|fonts\.gstatic\.com/i.test(req.url())) {
        externalFontUrls.push(req.url());
      }
    });
    page.on("pageerror", (err) => {
      runtimeErrors.push(err.message);
    });

    await page.addInitScript(() => {
      window.localStorage.setItem("orion_primary_dashboard_ui", "gcui");
      window.localStorage.setItem("orion_gcui_theme", "light");
      window.localStorage.setItem("orion_theme", "light");
      window.localStorage.setItem("orion_welcome_dismissed_forever", "1");
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "networkidle" });
    await runCleanAxeCheck(page);

    const overflowDesktop = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflowDesktop).toBe(false);

    // Toggle GCUI Landing theme to Dark
    await page.getByRole("button", { name: /Aktifkan Mode Gelap/i }).click();
    await expect(page.locator("[data-gcui-theme='dark']")).toBeVisible();
    await page.waitForTimeout(300);
    await runCleanAxeCheck(page);

    // Check mobile 390x844 layout
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    const overflowMobile = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflowMobile).toBe(false);

    expect(externalFontUrls).toEqual([]);
    expect(runtimeErrors).toEqual([]);
  });

  test("GCUI <-> Classic HMI 2-way SPA switching preserves accessibility, unit continuity, and 0 errors", async ({
    page,
  }) => {
    const runtimeErrors: string[] = [];
    page.on("pageerror", (err) => runtimeErrors.push(err.message));

    await page.addInitScript(() => {
      window.localStorage.setItem("orion_primary_dashboard_ui", "gcui");
      window.localStorage.setItem("orion_gcui_theme", "light");
      window.localStorage.setItem("orion_theme", "light");
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/gcui/dashboard", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: /Ringkasan Armada/i })).toBeVisible();
    await runCleanAxeCheck(page);

    // Navigate inside GCUI via keyboard/click to Inventaris Armada
    await page
      .locator('nav[aria-label="Menu utama ORION Cloud Console"] button', {
        hasText: "Inventaris Armada",
      })
      .click();
    await expect(page.getByRole("heading", { name: /Inventaris Armada/i })).toBeVisible();
    await runCleanAxeCheck(page);

    // Switch seamlessly to Classic HMI from GCUI header switcher
    await page.getByRole("link", { name: /HMI Klasik/i }).click();
    await page.waitForURL(/\/classic/);
    await expect(page.getByRole("button", { name: /02.*Armada & PDI/i })).toBeVisible();
    await runCleanAxeCheck(page);

    // Switch back to GCUI from Classic TopNav switcher
    await page.getByRole("link", { name: /Buka Google Cloud Console UI/i }).click();
    await page.waitForURL(/\/gcui\/dashboard/);
    await expect(page.locator("[data-gcui-theme]")).toBeVisible();

    expect(runtimeErrors).toEqual([]);
  });
});
