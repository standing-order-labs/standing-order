import { expect, test } from "@playwright/test";

test.describe("home page", () => {
  test("renders the heading and testnet banner", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Standing Order", level: 1 })).toBeVisible();
    await expect(page.getByText("Testnet only.")).toBeVisible();
  });

  test("shows the live contract card", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Live contract" })).toBeVisible();
    await expect(page.getByText("Network")).toBeVisible();
    await expect(page.getByText("Contract ID")).toBeVisible();
  });

  test("shows how it works and links to docs", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "How it works" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Docs" })).toHaveAttribute("href", "/docs");
  });
});
