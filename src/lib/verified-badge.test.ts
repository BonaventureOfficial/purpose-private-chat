import { describe, expect, it } from "vitest";
import { hasVerifiedBadge } from "./verified-badge";

describe("database-confirmed 2FA medal", () => {
  it("grants the medal only for the requested verified account", () => {
    expect(hasVerifiedBadge([{ user_id: "alice", verified: true }], "alice")).toBe(true);
    expect(hasVerifiedBadge([{ user_id: "bob", verified: true }], "alice")).toBe(false);
  });
  it("does not grant a medal for an unverified or removed factor", () => {
    expect(hasVerifiedBadge([{ user_id: "alice", verified: false }], "alice")).toBe(false);
    expect(hasVerifiedBadge([], "alice")).toBe(false);
  });
  it("ignores self-declared metadata and non-boolean values", () => {
    expect(hasVerifiedBadge([{ user_id: "alice", verified: "true", user_metadata: { two_factor: true } }], "alice")).toBe(false);
    expect(hasVerifiedBadge([{ user_id: "alice", two_factor_enabled: true }], "alice")).toBe(false);
  });
  it("fails closed on unavailable or malformed data", () => {
    expect(hasVerifiedBadge(null, "alice")).toBe(false);
    expect(hasVerifiedBadge([null, "verified", {}], "alice")).toBe(false);
  });
});