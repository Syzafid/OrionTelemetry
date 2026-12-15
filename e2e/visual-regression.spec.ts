import { expect, test } from "@playwright/test";

test.describe("ORION Dual-UI Visual Regression Baselines", () => {
  test("landing-gcui-light (1440x900)", async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("orion_primary_dashboard_ui", "gcui");
      window.localStorage.setItem("orion_gcui_theme", "light");
      window.localStorage.setItem("orion_theme", "light");
      window.localStorage.setItem("orion_welcome_dismissed_forever", "1");
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "networkidle" });
    await page.waitForTimeout(350);
    await expect(page).toHaveScreenshot("landing-gcui-light.png", {
      animations: "disabled",
      maxDiffPixelRatio: 0.03,
    });
  });

  test("landing-gcui-dark (1440x900)", async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("orion_primary_dashboard_ui", "gcui");
      window.localStorage.setItem("orion_gcui_theme", "dark");
      window.localStorage.setItem("orion_theme", "dark");
      window.localStorage.setItem("orion_welcome_dismissed_forever", "1");
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.locator("[data-gcui-theme='dark']")).toBeVisible();
    await page.waitForTimeout(350);
    await expect(page).toHaveScreenshot("landing-gcui-dark.png", {
      animations: "disabled",
      maxDiffPixelRatio: 0.03,
    });
  });

  test("landing-mobile-390 (390x844)", async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("orion_primary_dashboard_ui", "gcui");
      window.localStorage.setItem("orion_gcui_theme", "light");
      window.localStorage.setItem("orion_theme", "light");
      window.localStorage.setItem("orion_welcome_dismissed_forever", "1");
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/", { waitUntil: "networkidle" });
    await page.waitForTimeout(350);
    await expect(page).toHaveScreenshot("landing-mobile-390.png", {
      animations: "disabled",
      maxDiffPixelRatio: 0.03,
    });
  });

  test("gcui-overview-light (1440x900)", async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("orion_primary_dashboard_ui", "gcui");
      window.localStorage.setItem("orion_gcui_theme", "light");
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/gcui/dashboard", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: /Ringkasan Armada/i })).toBeVisible();
    await page.waitForTimeout(400);
    await expect(page).toHaveScreenshot("gcui-overview-light.png", {
      animations: "disabled",
      maxDiffPixelRatio: 0.03,
    });
  });

  test("gcui-overview-dark (1440x900)", async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("orion_primary_dashboard_ui", "gcui");
      window.localStorage.setItem("orion_gcui_theme", "dark");
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/gcui/dashboard", { waitUntil: "networkidle" });
    await expect(page.locator("[data-gcui-theme='dark']")).toBeVisible();
    await expect(page.getByRole("heading", { name: /Ringkasan Armada/i })).toBeVisible();
    await page.waitForTimeout(400);
    await expect(page).toHaveScreenshot("gcui-overview-dark.png", {
      animations: "disabled",
      maxDiffPixelRatio: 0.03,
    });
  });

  test("classic-fleet-light (1440x900)", async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("orion_primary_dashboard_ui", "classic");
      window.localStorage.setItem("orion_theme", "light");
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/classic", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /02.*Armada & PDI/i }).click();
    await expect(page.getByText("BAY C-02", { exact: true })).toBeVisible();
    await page.waitForTimeout(400);
    await expect(page).toHaveScreenshot("classic-fleet-light.png", {
      animations: "disabled",
      maxDiffPixelRatio: 0.03,
    });
  });
});
