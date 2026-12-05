import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { hasVerifiedBadge, type VerifiedBadgeRow } from "./verified-badge";

export const getVerifiedBadge = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ userId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    setResponseHeader("Cache-Control", "no-store");
    // Narrow pending RPC contract until the blocked additive migration generates types.
    // This uses the caller's RLS client, never privileged credentials.
    const client = context.supabase as unknown as {
      rpc(name: "get_verified_2fa_profiles", args: { ids: string[] }): Promise<{
        data: VerifiedBadgeRow[] | null; error: unknown;
      }>;
    };
    const result = await client.rpc("get_verified_2fa_profiles", { ids: [data.userId] });
    if (result.error) throw new Error("Unable to verify account protection.");
    return hasVerifiedBadge(result.data, data.userId);
  });