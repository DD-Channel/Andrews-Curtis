import { test, expect } from "@playwright/test";
test("direct moves, branching, checker, export validation, and ring preference", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator(".header-problem")).toContainText("ac-00001");
  const initialNodes = await page.locator(".route-list > button").count();
  const inversion = page.getByRole("button", { name: /^move 0,/ }).first();
  await inversion.focus();
  await expect(page.getByText("悬停预览")).toBeVisible();
  await expect(page.locator(".route-list > button")).toHaveCount(initialNodes);
  await inversion.click();
  await page.getByRole("button", { name: /^move 2,/ }).click();
  await page
    .getByRole("button", { name: /^move 6,/ })
    .first()
    .click();
  await expect(page.locator(".route-list > button").first()).toContainText("6共轭");
  await page.locator(".route-list > button").last().click();
  await page.getByRole("button", { name: /^move 1,/ }).click();
  await expect(page.locator(".route-list > button")).toHaveCount(initialNodes + 4);
  const ring = page.getByLabel("显示环图");
  await ring.uncheck();
  await page.reload();
  await expect(page.getByLabel("显示环图")).not.toBeChecked();
  await page.getByRole("button", { name: "折叠题库" }).click();
  await expect(page.getByRole("button", { name: "展开题库" })).toBeVisible();
  await expect(page.locator(".route-list > button").first()).toHaveAttribute("title", /r₀: [xy]/);
  await page.getByRole("button", { name: "步骤检查器" }).click();
  await expect(page.getByRole("heading", { name: "步骤检查器" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { name: "步骤检查器" })).not.toBeVisible();
  await page.getByRole("button", { name: "检查并导出" }).click();
  await expect(page.getByText(/验证失败：E_NOT_TARGET/)).toBeVisible();
  await page.setViewportSize({ width: 1000, height: 900 });
  await expect(page.getByRole("button", { name: "检查并导出" })).toBeVisible();
  await page.setViewportSize({ width: 760, height: 900 });
  await expect(page.getByRole("button", { name: "检查并导出" })).toBeVisible();
});
