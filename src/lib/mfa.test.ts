import { describe, expect, it } from "vitest";
import { needsSecondFactor, validMfaCode } from "./mfa";

describe("two-factor verification", () => {
  it("requires verification for an enrolled account with password-only assurance", () => {
    expect(needsSecondFactor("aal1", "aal2")).toBe(true);
  });
  it("permits a session whose second factor was verified", () => {
    expect(needsSecondFactor("aal2", "aal2")).toBe(false);
  });
  it("does not require enrollment for accounts without 2FA", () => {
    expect(needsSecondFactor("aal1", "aal1")).toBe(false);
  });
  it("accepts exactly six numeric digits including leading zeroes", () => {
    expect(validMfaCode("012345")).toBe(true);
    expect(validMfaCode("12345")).toBe(false);
    expect(validMfaCode("1234567")).toBe(false);
    expect(validMfaCode("abc123")).toBe(false);
  });
});