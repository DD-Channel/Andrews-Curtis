import { test, expect } from "@playwright/test";
test("filters local solutions, creates a reverse-ordered branch, and opens checker", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "ac-00001" })).toBeVisible();
  await page.getByLabel("搜索题目").fill("ac-01635");
  await page.getByRole("button", { name: /^ac-01635 / }).click();
  await page.getByTitle("r₀ ← r₀⁻¹").click();
  await expect(page.getByText("路线分支")).toBeVisible();
  await expect(page.locator(".branches button").first()).toContainText("step 1");
  await page.getByRole("button", { name: "本地已解" }).click();
  await expect(page.getByRole("button", { name: /^ac-01635 / })).toBeVisible();
  await expect(page.locator(".move-tag.inversion").first()).toHaveText("反演");
  await expect(page.locator(".move-tag.multiplication").first()).toHaveText("乘法");
  await expect(page.locator(".move-tag.conjugation").first()).toHaveText("共轭");
  await page.getByRole("button", { name: "步骤检查器" }).click();
  await expect(page.getByRole("heading", { name: "步骤检查器" })).toBeVisible();
});
