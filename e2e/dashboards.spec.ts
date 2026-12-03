import { expect, test } from "@playwright/test";
import { accessTokenFor, adminCredentials, login } from "./helpers";

test("super admin sees organization-wide dashboard KPIs", async ({ page }) => {
  await login(page, adminCredentials.email, adminCredentials.password);
  await page.getByRole("navigation").getByRole("button", { name: "Dashboard", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Admin dashboard" })).toBeVisible();
  await expect(page.getByText("Total users", { exact: true })).toBeVisible();
  await expect(page.getByText("Completed events", { exact: true })).toBeVisible();
  await expect(page.getByText("Occupied seats", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Users", exact: true })).toBeVisible();
});

test("super admin provisions an organiser who can sign in to their own dashboard", async ({ page }) => {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const email = `dashboard-organiser-${suffix}@e2e.test`;
  const password = "organiser-dashboard-password";

  await login(page, adminCredentials.email, adminCredentials.password);
  await page.getByRole("button", { name: "Users", exact: true }).click();
  const provision = page.locator(".provision-organiser");
  await provision.locator("summary").click();
  await provision.getByLabel("Full name").fill("Dashboard Organiser");
  await provision.getByLabel("Email").fill(email);
  await provision.getByLabel("Temporary password").fill(password);
  await provision.getByRole("button", { name: "Create organiser" }).click();
  await expect(page.getByText("Organiser account created.")).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await login(page, email, password);
  await page.getByRole("navigation").getByRole("button", { name: "Dashboard", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Organiser dashboard" })).toBeVisible();
  await expect(page.getByText("My total events", { exact: true })).toBeVisible();
  await expect(page.getByText("Completed events", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Users" })).toHaveCount(0);
});

test("participant dashboard summarizes the participant's own booking history", async ({ page, request }) => {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const email = `dashboard-participant-${suffix}@e2e.test`;
  await request.post("/api/auth/register", {
    data: { name: "Dashboard Participant", email, password: "participant-dashboard-password" }
  });
  const adminToken = await accessTokenFor(adminCredentials.email);
  const created = await request.post("/api/events", {
    headers: { authorization: `Bearer ${adminToken}` },
    data: {
      title: `Dashboard Event ${suffix}`,
      description: "",
      venue: "Dashboard Hall",
      startsAt: "2027-06-01T10:00:00.000Z",
      endsAt: "2027-06-01T12:00:00.000Z",
      capacity: 4
    }
  });
  const body = await created.json() as { event: { id: number } };
  await request.post(`/api/events/${body.event.id}/publish`, {
    headers: { authorization: `Bearer ${adminToken}` }
  });

  await login(page, email, "participant-dashboard-password");
  await page.getByRole("navigation").getByRole("button", { name: "Dashboard", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Participant dashboard" })).toBeVisible();
  await expect(page.getByText("Available to explore", { exact: true })).toBeVisible();
  await page.getByRole("navigation").getByRole("button", { name: "Explore events", exact: true }).click();
  await page.locator("article.event-card").filter({ hasText: `Dashboard Event ${suffix}` }).getByRole("button", { name: "Book a seat" }).click();
  await expect(page.getByText("You're booked. See you there!")).toBeVisible();
  await page.getByRole("button", { name: "Dashboard" }).click();
  await expect(page.getByText("Confirmed bookings", { exact: true })).toBeVisible();
  const token = await accessTokenFor(email);
  const dashboard = await request.get("/api/dashboard/participant", {
    headers: { authorization: `Bearer ${token}` }
  });
  expect(dashboard.status()).toBe(200);
  expect((await dashboard.json() as { summary: { confirmed_bookings: number } }).summary.confirmed_bookings).toBe(1);
});

test("super admin can search, filter, reset, deactivate, and reactivate accounts", async ({ page, request }) => {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const email = `managed-participant-${suffix}@e2e.test`;
  await request.post("/api/auth/register", {
    data: { name: "Managed Participant", email, password: "participant-managed-password" }
  });

  await login(page, adminCredentials.email, adminCredentials.password);
  await page.getByRole("button", { name: "Users", exact: true }).click();
  await page.getByLabel("Search users").fill(email);
  await page.getByLabel("Filter by role").selectOption("PARTICIPANT");
  await page.getByRole("button", { name: "Apply filters" }).click();

  const row = page.locator("tr").filter({ hasText: email });
  await expect(row).toBeVisible();
  await expect(row).toContainText("PARTICIPANT");
  await row.getByText("Reset password").click();
  await row.getByLabel("Temporary password").fill("temporary-managed-password");
  await row.getByRole("button", { name: "Reset" }).click();
  await expect(page.getByText(`Password reset for ${email}. They must change it at next sign-in.`)).toBeVisible();

  const token = await accessTokenFor(email);
  page.once("dialog", (dialog) => dialog.accept());
  await row.getByRole("button", { name: "Deactivate" }).click();
  await expect(row).toContainText("INACTIVE");
  expect((await request.get("/api/auth/me", {
    headers: { authorization: `Bearer ${token}` }
  })).status()).toBe(401);

  page.once("dialog", (dialog) => dialog.accept());
  await row.getByRole("button", { name: "Reactivate" }).click();
  await expect(row).toContainText("ACTIVE");
});
