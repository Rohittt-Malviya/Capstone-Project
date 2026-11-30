import { expect, test } from "@playwright/test";
import { adminCredentials, accessTokenFor, login, registerUser } from "./helpers";

test("admin creates, updates, and publishes an event", async ({ page }) => {
  await login(page, adminCredentials.email, adminCredentials.password);
  await page.getByRole("button", { name: "Create event" }).click();
  await page.getByLabel("Event name").fill("E2E Draft Event");
  await page.getByLabel("Venue").fill("E2E Hall");
  await page.getByLabel("Description").fill("A deterministic smoke test event.");
  await page.getByLabel("Starts").fill("2027-07-01T10:00");
  await page.getByLabel("Ends").fill("2027-07-01T12:00");
  await page.getByLabel("Capacity").fill("12");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft event created.")).toBeVisible();
  await page.getByRole("button", { name: "Manage events" }).click();

  const card = page.locator("article.event-card").filter({ hasText: "E2E Draft Event" });
  await card.getByRole("button", { name: "Edit" }).click();
  await page.getByRole("dialog").getByLabel("Event name").fill("E2E Published Event");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Draft event updated.")).toBeVisible();

  const updatedCard = page.locator("article.event-card").filter({ hasText: "E2E Published Event" });
  await updatedCard.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText("Event published.")).toBeVisible();
  await expect(updatedCard).toContainText("PUBLISHED");
});

test("participant cannot access admin functionality", async ({ page, request }) => {
  await registerUser(page, "E2E Participant", "participant-e2e@example.com", "participant-password");
  await expect(page.getByRole("button", { name: "Create event" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reports" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Organisers" })).toHaveCount(0);

  const accessToken = await accessTokenFor("participant-e2e@example.com");
  const response = await request.post("/api/events", {
    headers: { authorization: `Bearer ${accessToken}` },
    data: {
      title: "Unauthorized Event",
      description: "",
      venue: "Hall",
      startsAt: "2027-08-01T10:00:00.000Z",
      endsAt: "2027-08-01T12:00:00.000Z",
      capacity: 10,
    },
  });
  expect(response.status()).toBe(403);
});
