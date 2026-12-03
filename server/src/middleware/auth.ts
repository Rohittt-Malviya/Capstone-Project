import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { config } from "../config.js";
import { pool } from "../db/pool.js";
import { HttpError } from "../errors.js";
import type { AuthUser, Role } from "../types.js";

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  const token = req.header("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return next(new HttpError(401, "Authentication required"));

  let subject: string;
  let tokenRole: string;
  let tokenVersion: number;
  try {
    const verified = jwt.verify(token, config.JWT_SECRET);
    if (
      typeof verified === "string"
      || verified.tokenType !== "access"
      || !verified.sub
      || !verified.email
      || !verified.role
      || !verified.name
      || !Number.isInteger(verified.tokenVersion)
    ) {
      throw new HttpError(401, "Invalid access token");
    }
    subject = verified.sub;
    tokenRole = verified.role;
    tokenVersion = verified.tokenVersion;
  } catch {
    return next(new HttpError(401, "Invalid or expired access token"));
  }

  let current: {
    name: string;
    email: string;
    role: string;
    is_active: boolean;
    must_change_password: boolean;
    token_version: number;
  } | undefined;
  try {
    const result = await pool.query(
      "SELECT id, name, email, role, is_active, must_change_password, token_version FROM users WHERE id = $1",
      [subject]
    );
    current = result.rows[0];
  } catch (error) {
    return next(error);
  }

  if (!current || !current.is_active || current.role !== tokenRole || current.token_version !== tokenVersion) {
    return next(new HttpError(401, "Invalid or expired access token"));
  }
  req.user = {
    id: subject,
    name: current.name,
    email: current.email,
    role: current.role as Role,
    mustChangePassword: current.must_change_password,
    tokenVersion: current.token_version
  };
  return next();
}

export function allowRoles(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (req.user?.mustChangePassword) return next(new HttpError(403, "Password change required"));
    if (!req.user || !roles.includes(req.user.role)) return next(new HttpError(403, "Insufficient permissions"));
    return next();
  };
}

export type { AuthUser };
