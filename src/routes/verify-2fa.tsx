import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { requiresMfa, validMfaCode, verifyMfaCode } from "@/lib/mfa";
import { Logo } from "@/components/purpose/Logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/verify-2fa")({
  ssr: false,
  head: () => ({ meta: [
    { title: "Two-Factor Verification — Purpose" },
    { name: "description", content: "Verify your authenticator code to access Purpose." },
    { property: "og:title", content: "Two-Factor Verification — Purpose" },
    { property: "og:description", content: "Verify your authenticator code to access Purpose." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/signin" });
    if (!(await requiresMfa())) throw redirect({ to: "/home" });
  },
  component: VerifyTwoFactor,
});

function VerifyTwoFactor() {
  const navigate = useNavigate();
  const [factorId, setFactorId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void supabase.auth.mfa.listFactors().then(({ data, error: err }) => {
      const factor = data?.totp.find((f) => f.status === "verified");
      if (err || !factor) setError("Unable to load your authenticator. Please sign in again.");
      else setFactorId(factor.id);
    });
  }, []);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!factorId || busy) return;
    setBusy(true); setError("");
    try { await verifyMfaCode(factorId, code); await navigate({ to: "/home", replace: true }); }
    catch (e) { setError(e instanceof Error ? e.message : "Unable to verify code."); }
    finally { setBusy(false); }
  }
  return <main className="flex min-h-dvh items-center justify-center bg-background px-5">
    <div className="w-full max-w-sm space-y-6">
      <Logo className="mx-auto h-20 w-20" />
      <h1 className="text-center text-2xl font-bold text-foreground">Two-factor verification</h1>
      <form onSubmit={submit} className="space-y-4">
        <Label htmlFor="login-authenticator-code">Authenticator code</Label>
        <Input id="login-authenticator-code" autoComplete="one-time-code" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button type="submit" className="w-full" disabled={busy || !factorId || !validMfaCode(code)}>{busy ? "Verifying…" : "Verify"}</Button>
        <Button type="button" variant="outline" className="w-full" disabled={busy} onClick={async () => { await supabase.auth.signOut(); await navigate({ to: "/signin", replace: true }); }}>Sign out</Button>
      </form>
    </div>
  </main>;
}