import { z } from "zod";

export const idSchema = z.coerce.number().int().positive();
export const registrationSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(254),
  password: z.string().min(12).max(128)
});
export const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128)
});
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(12).max(128)
});
export const resetPasswordSchema = z.object({
  password: z.string().min(12).max(128)
});
export const eventSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(10000).default(""),
  venue: z.string().trim().min(1).max(200),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  capacity: z.number().int().positive().max(100000)
}).refine((event) => Date.parse(event.endsAt) > Date.parse(event.startsAt), {
  message: "endsAt must be later than startsAt"
});
