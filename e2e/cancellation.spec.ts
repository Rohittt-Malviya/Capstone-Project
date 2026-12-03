import { expect, test } from "@playwright/test";
import {
  adminCredentials,
  accessTokenFor,
  apiRegister,
  createPublishedEvent,
  login,
} from "./helpers";

test("cancellation updates UI, persistence, capacity, and other-user authorization", async ({ page, request }) => {
  await apiRegister(request, "E2E Cancellation One", "cancel-one@example.com", "cancellation-password");
  await apiRegister(request, "E2E Cancellation Two", "cancel-two@example.com", "cancellation-password");
  const adminToken = await accessTokenFor(adminCredentials.email);
  const eventId = await createPublishedEvent(request, adminToken, "E2E Cancellation Event", 3);

  await login(page, "cancel-one@example.com", "cancellation-password");
  const card = page.locator("article.event-card").filter({ hasText: "E2E Cancellation Event" });
  await card.getByRole("button", { name: "Book a seat" }).click();
  await expect(page.getByText("You're booked. See you there!")).toBeVisible();

  await page.getByRole("button", { name: "My bookings" }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Cancel booking" }).click();
  await expect(page.getByText("Booking cancelled.")).toBeVisible();
  await expect(page.getByText("CANCELLED", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "My bookings" }).click();
  await expect(page.getByText("CANCELLED", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel booking" })).toHaveCount(0);

  await page.getByRole("button", { name: "Explore events" }).click();
  await expect(page.locator("article.event-card").filter({ hasText: "E2E Cancellation Event" })).toContainText("3 seats left");

  const ownerToken = await accessTokenFor("cancel-one@example.com");
  const ownerBookings = await request.get("/api/registrations/mine", {
    headers: { authorization: `Bearer ${ownerToken}` },
  });
  const ownerData = await ownerBookings.json() as { registrations: Array<{ id: number }> };
  const otherToken = await accessTokenFor("cancel-two@example.com");
  const unauthorizedCancel = await request.post(`/api/registrations/${ownerData.registrations[0].id}/cancel`, {
    headers: { authorization: `Bearer ${otherToken}` },
  });
  expect([403, 404]).toContain(unauthorizedCancel.status());
});
