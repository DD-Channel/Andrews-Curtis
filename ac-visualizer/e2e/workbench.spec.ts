import { test, expect } from "@playwright/test";
test("challenge table filters and sorts by remote and local shortest paths", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("table", { name: "题目列表" })).toBeVisible();
  await page.getByLabel("类型").selectOption("ac");
  await page.getByLabel("本地有解").selectOption("yes");
  await page.getByRole("columnheader", { name: /^本地最短/ }).click();
  const localValues = await page
    .locator(".challenge [role=cell]:nth-child(3)")
    .evaluateAll((cells) => cells.map((cell) => Number(cell.textContent)));
  expect(localValues.length).toBeGreaterThan(1);
  expect(localValues.every((value, index) => index === 0 || localValues[index - 1] <= value)).toBe(
    true,
  );

  await page.getByLabel("本地有解").selectOption("all");
  await page.getByLabel("远端状态").selectOption("unsolved");
  await expect(page.locator(".challenge [role=cell]:nth-child(2)").first()).toHaveText("—");
});
test("known routes populate step undo and redo history", async ({ page }) => {
  await page.goto("/");
  await page.getByPlaceholder("搜索 challenge ID").fill("ac-00236");
  await page.getByText("ac-00236", { exact: true }).click();
  await page.locator(".known button").first().click();
  await expect(page.locator(".route-list > button")).toHaveCount(16);
  await expect(page.getByRole("button", { name: "撤销" })).toBeEnabled();
  await page.getByRole("button", { name: "撤销" }).click();
  await expect(page.locator(".route-list > button")).toHaveCount(15);
  await expect(page.getByRole("button", { name: "重做" })).toBeEnabled();
  await page.getByRole("button", { name: "重做" }).click();
  await expect(page.locator(".route-list > button")).toHaveCount(16);
});
test("refresh restores the current challenge, route, and viewed step", async ({ page }) => {
  await page.goto("/");
  await page.getByPlaceholder("搜索 challenge ID").fill("ac-00236");
  await page.getByText("ac-00236", { exact: true }).click();
  await page.locator(".known button").first().click();
  await expect(page.locator(".route-list > button")).toHaveCount(16);
  await page.locator(".route-list > button").nth(2).click();
  await expect(page.locator(".metrics")).toContainText("路径 13");

  await page.reload();

  await expect(page.locator(".header-problem")).toContainText("ac-00236");
  await expect(page.locator(".route-list > button")).toHaveCount(16);
  await expect(page.locator(".metrics")).toContainText("路径 13");
});
test("multiplication status outlines have room in compact and hover views", async ({ page }) => {
  await page.goto("/");
  await page.getByPlaceholder("搜索 challenge ID").fill("ac-00005");
  await page.getByText("ac-00005", { exact: true }).click();
  const candidate = page.getByRole("button", { name: /^move 3,/ }).first();
  await candidate.hover();
  await expect(candidate.locator(".generator-token.introduced").first()).toBeVisible();
  await expect(page.locator(".move-preview .generator-token.introduced").first()).toBeVisible();
  const tagBoxes = await page.locator(".move-preview .candidate-tags > *").evaluateAll((elements) =>
    elements.map((element) => {
      const style = getComputedStyle(element);
      return {
        height: element.getBoundingClientRect().height,
        paddingTop: style.paddingTop,
        paddingRight: style.paddingRight,
        paddingBottom: style.paddingBottom,
        paddingLeft: style.paddingLeft,
      };
    }),
  );
  expect(new Set(tagBoxes.map(({ height }) => height)).size).toBe(1);
  expect(tagBoxes[0].height).toBe(22);
  for (const box of tagBoxes) {
    expect(box.paddingTop).toBe(box.paddingBottom);
    expect(box.paddingLeft).toBe(box.paddingRight);
  }
  expect(
    await candidate
      .locator(".generator-token.dense")
      .first()
      .evaluate((element) => element.getBoundingClientRect().width),
  ).toBe(15);
  for (const token of [
    candidate.locator(".generator-token.cancelling").first(),
    page.locator(".move-preview .generator-token.cancelling").first(),
  ]) {
    const tokenBox = await token.boundingBox();
    const rowBox = await token.locator("xpath=..").boundingBox();
    const outline = Number.parseFloat(
      await token.evaluate((element) => getComputedStyle(element).outlineWidth),
    );
    expect(tokenBox!.y - rowBox!.y).toBeGreaterThanOrEqual(outline);
    expect(rowBox!.y + rowBox!.height - tokenBox!.y - tokenBox!.height).toBeGreaterThanOrEqual(
      outline,
    );
    expect(
      await token.locator("xpath=..").evaluate((element) => getComputedStyle(element).overflow),
    ).toBe("visible");
    expect(
      await token.locator("xpath=..").evaluate((element) => getComputedStyle(element).clipPath),
    ).toContain(`-${outline}px`);
  }
  await page.getByPlaceholder("搜索 challenge ID").fill("ac-00236");
  await page.getByText("ac-00236", { exact: true }).click();
  const noCancellation = page.getByRole("button", { name: /^move 2,/ }).first();
  await noCancellation.hover();
  for (const introduced of [
    noCancellation.locator(".boundary-result .introduced").first(),
    page.locator(".move-preview .boundary-result .introduced").first(),
  ]) {
    const half = introduced.locator("xpath=..");
    expect(await half.evaluate((element) => getComputedStyle(element).overflow)).toBe("visible");
    expect(await half.evaluate((element) => getComputedStyle(element).clipPath)).toMatch(
      /inset\(-[34]px/,
    );
  }
});
test("direct moves, linear history, checker, export validation, and ring preference", async ({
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
  await expect(page.locator(".route-list > button").first().locator(".effect-badge")).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: /^move 2,/ }).click();
  const conjugation = page.getByRole("button", { name: /^move 6,/ }).first();
  await conjugation.focus();
  const previewTokenWidth = await page
    .locator(
      ".move-preview .conjugation-preview-word .generator-token:not(.conjugation-fill-slot):not(.conjugation-removed-slot):not(.token-ellipsis)",
    )
    .first()
    .evaluate((element) => element.getBoundingClientRect().width);
  const previewEmptyWidth = await page
    .locator(".move-preview .conjugation-fill-slot")
    .first()
    .evaluate((element) => element.getBoundingClientRect().width);
  expect(previewEmptyWidth).toBeCloseTo(previewTokenWidth, 4);
  const previewRowBox = await page
    .locator(".move-preview .conjugation-preview-word")
    .nth(1)
    .boundingBox();
  const introducedBox = await page
    .locator(".move-preview .generator-token.introduced")
    .first()
    .boundingBox();
  expect(introducedBox!.y - previewRowBox!.y).toBeGreaterThanOrEqual(4);
  expect(
    previewRowBox!.y + previewRowBox!.height - introducedBox!.y - introducedBox!.height,
  ).toBeGreaterThanOrEqual(4);
  await conjugation.click();
  await expect(page.locator(".route-list > button").first()).toContainText("6共轭");
  await page.locator(".route-list > button").last().click();
  await page.getByRole("button", { name: /^move 1,/ }).click();
  await expect(page.locator(".route-list > button")).toHaveCount(initialNodes + 3);
  await expect(page.getByText("正在查看历史步骤；请先返回路线末尾再执行操作")).toBeVisible();
  await page.locator(".route-list > button").first().click();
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
  expect(
    await page
      .locator(".route-panel .generator-token.dense")
      .first()
      .evaluate((element) => element.getBoundingClientRect().width),
  ).toBe(11);
  await page.setViewportSize({ width: 1000, height: 900 });
  await expect(page.getByRole("button", { name: "检查并导出" })).toBeVisible();
  await page.setViewportSize({ width: 760, height: 900 });
  await expect(page.getByRole("button", { name: "检查并导出" })).toBeVisible();
});
