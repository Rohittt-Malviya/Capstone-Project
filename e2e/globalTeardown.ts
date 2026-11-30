import pg from "pg";

function testDatabaseUrl() {
  const raw = process.env.E2E_DATABASE_URL;
  if (!raw) throw new Error("Refusing E2E teardown: E2E_DATABASE_URL is required");
  const url = new URL(raw);
  const databaseName = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!/^[a-zA-Z0-9_-]+$/.test(databaseName) || !databaseName.toLowerCase().endsWith("_test")) {
    throw new Error(`Refusing E2E teardown: database '${databaseName}' is not positively identified as a test database`);
  }
  return { url, databaseName };
}

export default async function globalTeardown() {
  const { url, databaseName } = testDatabaseUrl();
  const testUrl = new URL(url);
  testUrl.pathname = `/${databaseName}`;
  const client = new pg.Client({ connectionString: testUrl.toString() });
  await client.connect();
  await client.query("TRUNCATE TABLE registrations, events, users RESTART IDENTITY CASCADE");
  await client.end();
}
