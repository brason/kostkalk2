import { test, expect } from "@playwright/test";

const missingAuthEnv =
  !process.env.E2E_EMAIL ||
  !process.env.E2E_PASSWORD;

test("clinician can sign in and reach the assessment workspace", async ({ page }) => {
  test.skip(missingAuthEnv, "E2E_EMAIL and E2E_PASSWORD must be set for the authenticated flow.");

  await page.goto("/login");
  await page.getByLabel("E-post").fill(process.env.E2E_EMAIL!);
  await page.getByLabel("Passord").fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "Logg inn med e-post" }).click();

  await expect(page).toHaveURL(/\/assessment/);
  await expect(page.getByRole("heading", { name: "Kostvurdering" })).toBeVisible();
});
