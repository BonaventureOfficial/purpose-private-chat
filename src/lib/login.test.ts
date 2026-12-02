import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), signIn: vi.fn(), reset: vi.fn(), createClient: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { rpc: mocks.rpc } }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));
import { authenticateIdentifier, sendRecoveryForIdentifier } from "./login.server";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("SUPABASE_URL", "https://auth.example.test");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "public-test-key");
  mocks.createClient.mockImplementation(() => ({ auth: { signInWithPassword: mocks.signIn, resetPasswordForEmail: mocks.reset } }));
  mocks.rpc.mockResolvedValue({ data: "private@example.test", error: null });
  mocks.signIn.mockResolvedValue({ data: { session: null }, error: { message: "private@example.test" } });
  mocks.reset.mockResolvedValue({ error: null });
});

describe("server-only login and recovery", () => {
  it("never returns a resolved email when credentials are wrong", async () => {
    expect(await authenticateIdentifier("BuCuMi", "Wrong1!password")).toEqual({ ok: false });
    expect(mocks.signIn).toHaveBeenCalledWith({ email: "private@example.test", password: "Wrong1!password" });
  });
  it("returns only session tokens after password verification, never a user record", async () => {
    mocks.signIn.mockResolvedValue({ data: { session: { access_token: "test-access", refresh_token: "test-refresh" }, user: { email: "private@example.test" } }, error: null });
    expect(await authenticateIdentifier("BUCUMI", "Valid1!password")).toEqual({ ok: true, access_token: "test-access", refresh_token: "test-refresh" });
  });
  it("uses a separate authentication client per login", async () => {
    await authenticateIdentifier("Bucumi", "Wrong1!password");
    await authenticateIdentifier("BUCUMI", "Wrong1!password");
    expect(mocks.createClient).toHaveBeenCalledTimes(2);
    expect(mocks.createClient.mock.results[0]?.value).not.toBe(mocks.createClient.mock.results[1]?.value);
  });
  it("normalizes email case without username lookup", async () => {
    await authenticateIdentifier("  Person@Example.Test ", "Wrong1!password");
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.signIn).toHaveBeenCalledWith({ email: "person@example.test", password: "Wrong1!password" });
  });
  it("sends recovery privately to the linked address with the app's reset destination", async () => {
    expect(await sendRecoveryForIdentifier("Bucumi", "https://purpose-palette-chat.lovable.app")).toEqual({ ok: true });
    expect(mocks.reset).toHaveBeenCalledWith("private@example.test", { redirectTo: "https://purpose-palette-chat.lovable.app/reset-password" });
  });
  it("returns the same recovery result for missing usernames without mailing synthetic inboxes", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: null });
    expect(await sendRecoveryForIdentifier("unknown", "https://purpose-palette-chat.lovable.app")).toEqual({ ok: true });
    expect(mocks.reset).not.toHaveBeenCalled();
  });
  it("hides lookup and provider failures without logging their private contents", async () => {
    const log = vi.spyOn(console, "error");
    mocks.rpc.mockRejectedValue(new Error("private@example.test"));
    expect(await authenticateIdentifier("Bucumi", "Wrong1!password")).toEqual({ ok: false });
    expect(await sendRecoveryForIdentifier("Bucumi", "https://purpose-palette-chat.lovable.app")).toEqual({ ok: true });
    mocks.rpc.mockResolvedValue({ data: "private@example.test", error: null });
    mocks.reset.mockRejectedValue(new Error("private@example.test"));
    expect(await sendRecoveryForIdentifier("Bucumi", "https://purpose-palette-chat.lovable.app")).toEqual({ ok: true });
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });
});