import { supabase } from "@/integrations/supabase/client";

export function validMfaCode(code: string) {
  return /^\d{6}$/.test(code);
}

export function needsSecondFactor(currentLevel: string | null, nextLevel: string | null) {
  return nextLevel === "aal2" && currentLevel !== "aal2";
}

export async function requiresMfa() {
  const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error) throw new Error("Unable to check account security.");
  return needsSecondFactor(data.currentLevel, data.nextLevel);
}

export async function verifyMfaCode(factorId: string, code: string) {
  if (!validMfaCode(code)) throw new Error("Enter a 6-digit code.");
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
  if (error) throw new Error("Invalid or expired code. Try a new code.");
}