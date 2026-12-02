import { createServerFn } from "@tanstack/react-start";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { z } from "zod";

/** Public login: never disclose the lookup result to an unauthenticated caller. */
export const signInWithIdentifier = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ identifier: z.string().trim().min(1).max(100), password: z.string().min(1).max(128) }).parse(d),
  )
  .handler(async ({ data }) => {
    setResponseHeader("Cache-Control", "no-store");
    const { authenticateIdentifier } = await import("./login.server");
    return authenticateIdentifier(data.identifier, data.password);
  });

/** Sends a reset link when a real recovery email exists. Always answers the same way. */
export const requestPasswordReset = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ identifier: z.string().trim().min(1).max(100) }).parse(d),
  )
  .handler(async ({ data }) => {
    setResponseHeader("Cache-Control", "no-store");
    const { sendRecoveryForIdentifier } = await import("./login.server");
    // The client cannot supply an external destination for the recovery link.
    return sendRecoveryForIdentifier(data.identifier, new URL(getRequest().url).origin);
  });
