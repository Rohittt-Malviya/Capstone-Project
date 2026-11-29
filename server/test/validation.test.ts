import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { eventSchema, registrationSchema } from "../src/validation.js";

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
});
