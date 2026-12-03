import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  eventSchema,
  registrationSchema,
  reportQuerySchema,
  userListQuerySchema,
  userStatusSchema
} from "../src/validation.js";

describe("request validation", () => {
  it("rejects events that end before they start", () => {
    const result = eventSchema.safeParse({
      title: "Meetup",
      description: "",
      venue: "Hall",
      startsAt: "2027-01-02T10:00:00.000Z",
      endsAt: "2027-01-02T09:00:00.000Z",
      capacity: 10
    });
    assert.equal(result.success, false);
  });

  it("requires strong-length participant passwords and excludes role assignment", () => {
    assert.equal(registrationSchema.safeParse({
      name: "Riley",
      email: "riley@example.com",
      password: "short",
      role: "SUPER_ADMIN"
    }).success, false);

    const parsed = registrationSchema.parse({
      name: "Riley",
      email: "riley@example.com",
      password: "a-secure-password"
    });
    assert.equal("role" in parsed, false);
  });

  it("validates report filters and admin user-management query shapes", () => {
    assert.equal(reportQuerySchema.safeParse({ status: "PUBLISHED" }).success, true);
    assert.equal(reportQuerySchema.safeParse({
      from: "2027-01-02T10:00:00.000Z",
      to: "2027-01-01T10:00:00.000Z"
    }).success, false);
    assert.equal(userListQuerySchema.safeParse({ search: "events", role: "ORGANISER" }).success, true);
    assert.equal(userListQuerySchema.safeParse({ role: "ROOT" }).success, false);
    assert.equal(userStatusSchema.safeParse({ isActive: false }).success, true);
    assert.equal(userStatusSchema.safeParse({ isActive: "false" }).success, false);
  });
});
