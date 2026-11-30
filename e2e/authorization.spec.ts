import { expect, test } from "@playwright/test";
import { adminCredentials, accessTokenFor, apiRegister } from "./helpers";

test("API rejects unauthenticated, wrong-role, invalid-token, and cross-user access", async ({ request }) => {
  const unauthenticated = await request.post("/api/admin/organisers", {
    data: { name: "No Token", email: "no-token@example.com", password: "a-secure-password" },
  });
  expect(unauthenticated.status()).toBe(401);

  await apiRegister(request, "E2E Wrong Role", "wrong-role@example.com", "wrong-role-password");
  const participantToken = await accessTokenFor("wrong-role@example.com");
  const wrongRole = await request.post("/api/events", {
    headers: { authorization: `Bearer ${participantToken}` },
    data: {
      title: "Forbidden Event",
      description: "",
      venue: "Hall",
      startsAt: "2027-09-01T10:00:00.000Z",
      endsAt: "2027-09-01T12:00:00.000Z",
      capacity: 10,
    },
  });
  expect(wrongRole.status()).toBe(403);

  const invalidToken = await request.get("/api/admin/reports", {
    headers: { authorization: "Bearer invalid.jwt.token" },
  });
  expect(invalidToken.status()).toBe(401);

  await apiRegister(request, "E2E Private One", "private-one@example.com", "private-password");
  await apiRegister(request, "E2E Private Two", "private-two@example.com", "private-password");
  const adminToken = await accessTokenFor(adminCredentials.email);
  const privateEvent = await request.post("/api/events", {
    headers: { authorization: `Bearer ${adminToken}` },
    data: {
      title: "Private Registration Event",
      description: "",
      venue: "Hall",
      startsAt: "2027-10-01T10:00:00.000Z",
      endsAt: "2027-10-01T12:00:00.000Z",
      capacity: 10,
    },
  });
  const privateEventBody = await privateEvent.json() as { event: { id: number } };
  await request.post(`/api/events/${privateEventBody.event.id}/publish`, {
    headers: { authorization: `Bearer ${adminToken}` },
  });

  const privateOneToken = await accessTokenFor("private-one@example.com");
  await request.post(`/api/events/${privateEventBody.event.id}/registrations`, {
    headers: { authorization: `Bearer ${privateOneToken}` },
  });
  const mine = await request.get("/api/registrations/mine", {
    headers: { authorization: `Bearer ${privateOneToken}` },
  });
  const mineBody = await mine.json() as { registrations: Array<{ title: string }> };
  expect(mineBody.registrations).toHaveLength(1);
  expect(mineBody.registrations[0].title).toBe("Private Registration Event");

  const privateTwoToken = await accessTokenFor("private-two@example.com");
  const otherMine = await request.get("/api/registrations/mine", {
    headers: { authorization: `Bearer ${privateTwoToken}` },
  });
  const otherMineBody = await otherMine.json() as { registrations: Array<unknown> };
  expect(otherMineBody.registrations).toHaveLength(0);
});
