import bcrypt from "bcryptjs";
import { z } from "zod";
import { pool } from "./pool.js";

const seedSchema = z.object({
  ADMIN_NAME: z.string().trim().min(1).max(120),
  ADMIN_EMAIL: z.string().trim().email().refine((email) => !email.endsWith("@example.invalid"), "ADMIN_EMAIL must be replaced").transform((email) => email.toLowerCase()),
  ADMIN_PASSWORD: z.string().min(12).refine((password) => !password.startsWith("replace-with-"), "ADMIN_PASSWORD must be replaced")
});

const admin = seedSchema.parse(process.env);
const passwordHash = await bcrypt.hash(admin.ADMIN_PASSWORD, 12);

try {
  const existing = await pool.query(
    "SELECT id, password_hash FROM users WHERE lower(btrim(email)) = $1",
    [admin.ADMIN_EMAIL]
  );
  if (existing.rows[0]) {
    const passwordMatches = await bcrypt.compare(admin.ADMIN_PASSWORD, existing.rows[0].password_hash);
    if (!passwordMatches) {
      await pool.query(
        `UPDATE users
         SET name = $1, email = $2, password_hash = $3, role = 'SUPER_ADMIN',
             is_active = TRUE, must_change_password = FALSE, token_version = token_version + 1
         WHERE id = $4`,
        [admin.ADMIN_NAME, admin.ADMIN_EMAIL, passwordHash, existing.rows[0].id]
      );
    } else {
      await pool.query(
        "UPDATE users SET name = $1, email = $2, role = 'SUPER_ADMIN', is_active = TRUE WHERE id = $3",
        [admin.ADMIN_NAME, admin.ADMIN_EMAIL, existing.rows[0].id]
      );
    }
  } else {
    await pool.query(
      `INSERT INTO users
       (name, email, password_hash, role, is_active, must_change_password, token_version)
       VALUES ($1, $2, $3, 'SUPER_ADMIN', TRUE, TRUE, 0)`,
      [admin.ADMIN_NAME, admin.ADMIN_EMAIL, passwordHash]
    );
  }
  console.log(`Super admin ${admin.ADMIN_EMAIL} is configured.`);
} finally {
  await pool.end();
}
