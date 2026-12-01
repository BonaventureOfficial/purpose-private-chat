import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { syntheticEmail } from "./purpose";

/** Resolves a username or email to the account's login email on the server only. */
async function resolveLoginEmail(identifier: string): Promise<string | null> {
  const id = identifier.trim();
  if (id.includes("@")) return id.toLowerCase();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin.rpc("get_login_identifier" as never, { p_username: id } as never);
  return typeof data === "string" && data ? data : syntheticEmail(id);
}

/** Signs in with a username or email; the resolved email never reaches the browser. */
export const signInWithIdentifier = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ identifier: z.string().trim().min(1).max(100), password: z.string().min(1).max(128) }).parse(d),
  )
  .handler(async ({ data }) => {
    const email = await resolveLoginEmail(data.identifier);
    if (!email) return { ok: false as const };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: res, error } = await supabaseAdmin.auth.signInWithPassword({ email, password: data.password });
    if (error || !res.session) return { ok: false as const };
    return {
      ok: true as const,
      access_token: res.session.access_token,
      refresh_token: res.session.refresh_token,
    };
  });

/** Sends a reset link when a real recovery email exists. Always answers the same way. */
export const requestPasswordReset = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ identifier: z.string().trim().min(1).max(100), redirectTo: z.string().url().max(300) }).parse(d),
  )
  .handler(async ({ data }) => {
    try {
      const email = await resolveLoginEmail(data.identifier);
      if (email && !email.endsWith("@users.purpose.app")) {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { error } = await supabaseAdmin.auth.resetPasswordForEmail(email, { redirectTo: data.redirectTo });
        if (error) console.error("[purpose] reset failed:", error.message);
      }
    } catch (e) {
      console.error("[purpose] reset error:", e instanceof Error ? e.message : e);
    }
    return { ok: true as const };
  });
