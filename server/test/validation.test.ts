import { describe, expect, it } from "vitest";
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
    expect(result.success).toBe(false);
  });

  it("requires strong-length participant passwords and excludes role assignment", () => {
    expect(registrationSchema.safeParse({
      name: "Riley",
      email: "riley@example.com",
      password: "short",
      role: "SUPER_ADMIN"
    }).success).toBe(false);

    const parsed = registrationSchema.parse({
      name: "Riley",
      email: "riley@example.com",
      password: "a-secure-password"
    });
    expect(parsed).not.toHaveProperty("role");
  });
});
