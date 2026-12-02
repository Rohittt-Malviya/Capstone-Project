import { execFileSync } from "node:child_process";
import path from "node:path";
import pg from "pg";

const jwtSecret = "test-secret-that-is-at-least-thirty-two-characters";

function testDatabaseUrl() {
  const raw = process.env.E2E_DATABASE_URL;
  if (!raw) throw new Error("Refusing E2E setup: E2E_DATABASE_URL is required");
  const url = new URL(raw);
  const databaseName = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!/^[a-zA-Z0-9_-]+$/.test(databaseName) || !databaseName.toLowerCase().endsWith("_test")) {
    throw new Error(`Refusing E2E setup: database '${databaseName}' is not positively identified as a test database`);
  }
  return { raw, databaseName, url };
}

async function resetDatabase(databaseName: string, url: URL) {
  const adminUrl = new URL(url);
  adminUrl.pathname = "/postgres";
  const client = new pg.Client({ connectionString: adminUrl.toString() });
  await client.connect();
  await client.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
  await client.query(`CREATE DATABASE "${databaseName}"`);
  await client.end();
}

export default async function globalSetup() {
  const { raw, databaseName, url } = testDatabaseUrl();
  await resetDatabase(databaseName, url);
  const env = {
    ...process.env,
    DATABASE_URL: raw,
    JWT_SECRET: jwtSecret,
  };
  const root = path.resolve(process.cwd());
  execFileSync("npm", ["run", "db:migrate"], { cwd: root, env, stdio: "inherit" });
  execFileSync("npm", ["run", "db:seed-admin"], {
    cwd: root,
    env: {
      ...env,
      ADMIN_NAME: "E2E Administrator",
      ADMIN_EMAIL: "admin@e2e.test",
      ADMIN_PASSWORD: "e2e-admin-password",
    },
    stdio: "inherit",
  });

  const client = new pg.Client({ connectionString: raw });
  await client.connect();
  try {
    const result = await client.query(
      `UPDATE users
       SET must_change_password = FALSE
       WHERE lower(btrim(email)) = lower($1) AND role = 'SUPER_ADMIN'
       RETURNING id`,
      ["admin@e2e.test"]
    );
    if (result.rowCount !== 1) {
      throw new Error("Refusing E2E setup: expected exactly one seeded super administrator");
    }
  } finally {
    await client.end();
  }
}
