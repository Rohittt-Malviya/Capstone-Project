import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { config } from "../config.js";
import { HttpError } from "../errors.js";
import type { AuthUser, Role } from "../types.js";

export function authenticate(req: Request, _res: Response, next: NextFunction) {
  const token = req.header("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return next(new HttpError(401, "Authentication required"));

  try {
    const claims = jwt.verify(token, config.JWT_SECRET);
    if (typeof claims === "string" || claims.tokenType !== "access" || !claims.sub || !claims.email || !claims.role || !claims.name) {
      throw new HttpError(401, "Invalid access token");
    }
    req.user = {
      id: claims.sub,
      name: claims.name,
      email: claims.email,
      role: claims.role as Role
    };
    return next();
  } catch {
    return next(new HttpError(401, "Invalid or expired access token"));
  }
}

export function allowRoles(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) return next(new HttpError(403, "Insufficient permissions"));
    return next();
  };
}

export type { AuthUser };
