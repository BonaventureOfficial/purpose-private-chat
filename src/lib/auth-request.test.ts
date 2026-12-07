import { describe, expect, it } from "vitest";
import { authorizationHeaders } from "./auth-request";

describe("authenticated server-function requests", () => {
  it("attaches the current Supabase access token as a bearer credential", () => {
    expect(authorizationHeaders("current-access-token")).toEqual({
      Authorization: "Bearer current-access-token",
    });
  });

  it("does not invent credentials when there is no session", () => {
    expect(authorizationHeaders(null)).toEqual({});
    expect(authorizationHeaders(undefined)).toEqual({});
    expect(authorizationHeaders("")).toEqual({});
  });
});
