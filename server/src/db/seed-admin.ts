import bcrypt from "bcryptjs";
import { z } from "zod";
import { pool } from "./pool.js";

const seedSchema = z.object({
  ADMIN_NAME: z.string().trim().min(1).max(120),
  ADMIN_EMAIL: z.string().email(),
  ADMIN_PASSWORD: z.string().min(12)
});

const admin = seedSchema.parse(process.env);
const passwordHash = await bcrypt.hash(admin.ADMIN_PASSWORD, 12);

try {
  await pool.query(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ($1, lower($2), $3, 'SUPER_ADMIN')
     ON CONFLICT (email) DO NOTHING`,
    [admin.ADMIN_NAME, admin.ADMIN_EMAIL, passwordHash]
  );
  console.log(`Super admin ${admin.ADMIN_EMAIL} is ready.`);
} finally {
  await pool.end();
}
