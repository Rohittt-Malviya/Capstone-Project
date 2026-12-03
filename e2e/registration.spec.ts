import { expect, test } from "@playwright/test";
import {
  adminCredentials,
  accessTokenFor,
  apiRegister,
  createPublishedEvent,
  login,
  registerUser,
} from "./helpers";

test("participant registers, duplicate is rejected, and registration persists", async ({ page, request }) => {
  await apiRegister(request, "E2E Registration User", "registration-e2e@example.com", "registration-password");
  const adminToken = await accessTokenFor(adminCredentials.email);
  const eventId = await createPublishedEvent(request, adminToken, "E2E Registration Event", 5);
  expect(eventId).toBeGreaterThan(0);

  await login(page, "registration-e2e@example.com", "registration-password");
  const card = page.locator("article.event-card").filter({ hasText: "E2E Registration Event" });
  await card.getByRole("button", { name: "Book a seat" }).click();
  await expect(page.getByText("You're booked. See you there!")).toBeVisible();

  await card.getByRole("button", { name: "Book a seat" }).click();
  await expect(page.getByText("You already have an active booking for this event")).toBeVisible();

  await page.getByRole("button", { name: "My bookings" }).click();
  await expect(page.getByText("E2E Registration Event")).toBeVisible();
  await expect(page.getByText("BOOKED")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "My bookings" }).click();
  await expect(page.getByText("E2E Registration Event")).toBeVisible();
  await expect(page.getByText("BOOKED")).toBeVisible();
});

test("two browser sessions cannot exceed a one-seat capacity", async ({ browser, request }) => {
  await apiRegister(request, "E2E Concurrent One", "concurrent-one@example.com", "concurrent-password");
  await apiRegister(request, "E2E Concurrent Two", "concurrent-two@example.com", "concurrent-password");
  const adminToken = await accessTokenFor(adminCredentials.email);
  await createPublishedEvent(request, adminToken, "E2E One Seat Event", 1);

  const contextOne = await browser.newContext();
  const contextTwo = await browser.newContext();
  const pageOne = await contextOne.newPage();
  const pageTwo = await contextTwo.newPage();
  await login(pageOne, "concurrent-one@example.com", "concurrent-password");
  await login(pageTwo, "concurrent-two@example.com", "concurrent-password");

  const cardOne = pageOne.locator("article.event-card").filter({ hasText: "E2E One Seat Event" });
  const cardTwo = pageTwo.locator("article.event-card").filter({ hasText: "E2E One Seat Event" });
  await Promise.all([
    cardOne.getByRole("button", { name: "Book a seat" }).click(),
    cardTwo.getByRole("button", { name: "Book a seat" }).click(),
  ]);

  const noticeOne = await pageOne.locator(".notice").textContent();
  const noticeTwo = await pageTwo.locator(".notice").textContent();
  const successCount = [noticeOne, noticeTwo].filter((text) => text?.includes("You're booked")).length;
  const fullCount = [noticeOne, noticeTwo].filter((text) => text?.includes("No seats")).length;
  expect(successCount).toBe(1);
  expect(fullCount).toBe(1);

  await contextOne.close();
  await contextTwo.close();
});

test("registration closes when an event starts and the participant page fits mobile width", async ({ page, request }) => {
  await apiRegister(request, "E2E Started Event User", "started-event@example.com", "started-event-password");
  const adminToken = await accessTokenFor(adminCredentials.email);
  const startsAt = new Date(Date.now() - 60_000).toISOString();
  const endsAt = new Date(Date.now() + 60 * 60_000).toISOString();
  const created = await request.post("/api/events", {
    headers: { authorization: `Bearer ${adminToken}` },
    data: {
      title: "E2E Started Event",
      description: "",
      venue: "Test Hall",
      startsAt,
      endsAt,
      capacity: 5,
    },
  });
  expect(created.status()).toBe(201);
  const body = await created.json() as { event: { id: number } };
  expect((await request.post(`/api/events/${body.event.id}/publish`, {
    headers: { authorization: `Bearer ${adminToken}` },
  })).status()).toBe(200);

  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "started-event@example.com", "started-event-password");
  const card = page.locator("article.event-card").filter({ hasText: "E2E Started Event" });
  await expect(card.getByRole("button", { name: "Registration closed" })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
