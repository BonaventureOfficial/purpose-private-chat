import { createClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { syntheticEmail } from "./purpose";

async function resolveLoginEmail(identifier: string) {
  const id = identifier.trim();
  if (id.includes("@")) return id.toLowerCase();
  const { data, error } = await supabaseAdmin.rpc("get_login_identifier", { p_username: id });
  if (error) throw new Error("Login lookup unavailable");
  return typeof data === "string" && data ? data.toLowerCase() : syntheticEmail(id);
}

// Never sign users into the shared admin client: its session would replace
// service-role authorization and could be reused across concurrent requests.
function createAuthClient() {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("Authentication unavailable");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        if (key.startsWith("sb_") && headers.get("Authorization") === `Bearer ${key}`) {
          headers.delete("Authorization");
        }
        headers.set("apikey", key);
        return fetch(input, { ...init, headers });
      },
    },
  });
}

export async function authenticateIdentifier(identifier: string, password: string) {
  try {
    const email = await resolveLoginEmail(identifier);
    const { data, error } = await createAuthClient().auth.signInWithPassword({ email, password });
    if (error || !data.session) return { ok: false as const };
    // Only credentials of the successfully authenticated account are returned.
    // Supabase's session itself still contains the owner's email claim.
    return {
      ok: true as const,
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
    };
  } catch {
    return { ok: false as const };
  }
}

export async function sendRecoveryForIdentifier(identifier: string, origin: string) {
  try {
    const email = await resolveLoginEmail(identifier);
    if (!email.endsWith("@users.purpose.app")) {
      await createAuthClient().auth.resetPasswordForEmail(email, {
        redirectTo: `${origin}/reset-password`,
      });
    }
  } catch {
    // Provider errors can contain addresses: do not log or serialize them.
  }
  // Identical for unknown users, synthetic addresses and provider failures.
  return { ok: true as const };
}