import type { APIRequestContext, Page } from "@playwright/test";
import jwt from "jsonwebtoken";
import pg from "pg";

export const adminCredentials = {
  email: "admin@e2e.test",
  password: "e2e-admin-password",
};

export async function registerUser(page: Page, name: string, email: string, password: string) {
  await page.goto("/");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByText("Sign out").waitFor();
}

export async function login(page: Page, email: string, password: string) {
  await page.goto("/");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByText("Sign out").waitFor();
  const participant = await page.getByRole("button", { name: "Explore events", exact: true }).count();
  await page.getByRole("navigation").getByRole("button", {
    name: participant ? "Explore events" : "Manage events",
    exact: true
  }).click();
}

export async function apiLogin(request: APIRequestContext, email: string, password: string) {
  const response = await request.post("/api/auth/login", {
    data: { email, password },
  });
  if (!response.ok()) throw new Error(`API login failed (${response.status()})`);
  return await response.json() as { accessToken: string };
}

export async function accessTokenFor(email: string) {
  const databaseUrl = process.env.E2E_DATABASE_URL;
  if (!databaseUrl) throw new Error("E2E_DATABASE_URL is required");
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  const result = await client.query(
    "SELECT id, name, email, role, token_version FROM users WHERE lower(btrim(email)) = lower($1)",
    [email]
  );
  await client.end();
  const user = result.rows[0] as { id: number; name: string; email: string; role: "SUPER_ADMIN" | "ORGANISER" | "PARTICIPANT"; token_version: number } | undefined;
  if (!user) throw new Error(`Test user not found: ${email}`);
  return jwt.sign(
    { name: user.name, email: user.email, role: user.role, tokenType: "access", tokenVersion: user.token_version },
    "test-secret-that-is-at-least-thirty-two-characters",
    { subject: String(user.id), expiresIn: "5m" }
  );
}

export async function apiRegister(request: APIRequestContext, name: string, email: string, password: string) {
  const response = await request.post("/api/auth/register", {
    data: { name, email, password },
  });
  if (!response.ok()) throw new Error(`API registration failed (${response.status()})`);
}

export async function createPublishedEvent(
  request: APIRequestContext,
  accessToken: string,
  title: string,
  capacity: number
) {
  const startsAt = "2027-06-01T10:00:00.000Z";
  const endsAt = "2027-06-01T12:00:00.000Z";
  const created = await request.post("/api/events", {
    headers: { authorization: `Bearer ${accessToken}` },
    data: { title, description: "E2E smoke event", venue: "Test Hall", startsAt, endsAt, capacity },
  });
  if (!created.ok()) throw new Error(`Event creation failed (${created.status()})`);
  const body = await created.json() as { event: { id: number } };
  const published = await request.post(`/api/events/${body.event.id}/publish`, {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (!published.ok()) throw new Error(`Event publish failed (${published.status()})`);
  return Number(body.event.id);
}
