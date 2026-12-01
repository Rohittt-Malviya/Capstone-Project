import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { config } from "../config.js";
import { pool } from "../db/pool.js";
import { HttpError } from "../errors.js";
import type { AuthUser, Role } from "../types.js";

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  const token = req.header("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return next(new HttpError(401, "Authentication required"));

  try {
    const claims = jwt.verify(token, config.JWT_SECRET);
    if (
      typeof claims === "string"
      || claims.tokenType !== "access"
      || !claims.sub
      || !claims.email
      || !claims.role
      || !claims.name
      || !Number.isInteger(claims.tokenVersion)
    ) {
      throw new HttpError(401, "Invalid access token");
    }
    const result = await pool.query(
      "SELECT id, name, email, role, is_active, must_change_password, token_version FROM users WHERE id = $1",
      [claims.sub]
    );
    const current = result.rows[0];
    if (!current || !current.is_active || current.role !== claims.role || current.token_version !== claims.tokenVersion) {
      throw new HttpError(401, "Invalid or expired access token");
    }
    req.user = {
      id: claims.sub,
      name: current.name,
      email: current.email,
      role: current.role as Role,
      mustChangePassword: current.must_change_password,
      tokenVersion: current.token_version
    };
    return next();
  } catch {
    return next(new HttpError(401, "Invalid or expired access token"));
  }
}

export function allowRoles(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (req.user?.mustChangePassword) return next(new HttpError(403, "Password change required"));
    if (!req.user || !roles.includes(req.user.role)) return next(new HttpError(403, "Insufficient permissions"));
    return next();
  };
}

export type { AuthUser };
