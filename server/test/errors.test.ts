import assert from "node:assert/strict";
import { once } from "node:events";
import { describe, it } from "node:test";
import express from "express";
import { errorHandler } from "../src/middleware/errors.js";

describe("error responses", () => {
  it("returns a validation error for malformed JSON request bodies", async () => {
    const app = express();
    app.use(express.json());
    app.post("/api/events", (_req, res) => res.status(201).end());
    app.use(errorHandler);

    const server = app.listen(0);
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address !== "string");

    try {
      const response = await fetch(`http://127.0.0.1:${address.port}/api/events`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{"
      });
      assert.equal(response.status, 400);
      assert.deepEqual(await response.json(), {
        error: {
          code: "VALIDATION_ERROR",
          message: "Request body must be valid JSON"
        }
      });
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    }
  });
});
