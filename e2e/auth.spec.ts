import { expect, test } from "@playwright/test";
import { adminCredentials, login } from "./helpers";

test("valid login, logout, and protected access after logout", async ({ page }) => {
  await login(page, adminCredentials.email, adminCredentials.password);
  await expect(page.getByText("super admin", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: /Make room for/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: /Make room for/ })).toBeVisible();
});

test("invalid credentials show an error", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Email").fill("missing@e2e.test");
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Email or password is incorrect")).toBeVisible();
});

test("refresh network failures show a clear login notice", async ({ page }) => {
  await page.route("**/api/auth/refresh", (route) => route.abort());
  await page.goto("/");
  await expect(page.getByText("Unable to connect. Check your connection and try again.")).toBeVisible();
});

test("required authentication fields are validated", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in" }).click();
  expect(await page.getByLabel("Email").evaluate((element: HTMLInputElement) => element.validity.valueMissing)).toBe(true);
  expect(await page.getByLabel("Password").evaluate((element: HTMLInputElement) => element.validity.valueMissing)).toBe(true);
});
