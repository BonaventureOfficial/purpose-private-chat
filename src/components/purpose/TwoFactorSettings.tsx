import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { verifyMfaCode, validMfaCode } from "@/lib/mfa";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";

export function TwoFactorSettings({ open, onClose, onStatus }: {
  open: boolean; onClose: () => void; onStatus: (enabled: boolean) => void;
}) {
  const [factorId, setFactorId] = useState<string | null>(null);
  const [enrollment, setEnrollment] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true); setError(""); setCode(""); setRemoving(false);
    void supabase.auth.mfa.listFactors().then(({ data, error: err }) => {
      if (!active) return;
      if (err) setError("Unable to load two-factor authentication.");
      else {
        const factor = data.totp.find((f) => f.status === "verified");
        setFactorId(factor?.id ?? null);
        onStatus(Boolean(factor));
      }
      setLoading(false);
    });
    return () => { active = false; };
  }, [open, onStatus]);

  async function enroll() {
    setBusy(true); setError("");
    try {
      // Clean unfinished enrollments before creating a replacement QR code.
      const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
      if (listError) throw new Error("Unable to configure 2FA.");
      for (const factor of factors.all.filter((f) => f.factor_type === "totp" && f.status === "unverified")) {
        const { error: removeError } = await supabase.auth.mfa.unenroll({ factorId: factor.id });
        if (removeError) throw new Error("Unable to restart setup.");
      }
      const { data, error: err } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "Purpose Authenticator", issuer: "Purpose" });
      if (err) throw new Error("Unable to configure 2FA. Please try again.");
      setEnrollment({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to configure 2FA."); }
    finally { setBusy(false); }
  }

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    const id = removing ? factorId : enrollment?.id;
    if (!id || busy) return;
    setBusy(true); setError("");
    try {
      await verifyMfaCode(id, code);
      if (removing) {
        const { error: err } = await supabase.auth.mfa.unenroll({ factorId: id });
        if (err) throw new Error("Unable to disable 2FA.");
        setFactorId(null); onStatus(false); setRemoving(false);
      } else { setFactorId(id); onStatus(true); }
      setEnrollment(null); setCode("");
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to verify code."); }
    finally { setBusy(false); }
  }

  async function close() {
    if (busy) return;
    setEnrollment(null); setCode(""); setError("");
    onClose();
  }

  return <Dialog open={open} onOpenChange={(value) => { if (!value) void close(); }}>
    <DialogContent className="max-w-md max-h-[90dvh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary" />Two-Factor Authentication</DialogTitle>
        <DialogDescription>{factorId ? "Your authenticator is connected." : "Connect your authenticator app to Purpose."}</DialogDescription>
      </DialogHeader>
      {loading ? <p className="text-sm text-muted-foreground">Loading…</p> : <div className="space-y-4">
        <p className="text-sm font-medium text-foreground">Status: {factorId ? "Enabled" : "Disabled"}</p>
        {enrollment && <div className="space-y-3">
          <img src={enrollment.qr} alt="Authenticator setup QR code" className="mx-auto h-48 w-48 rounded-md bg-background" />
          <Label htmlFor="authenticator-key">Setup key</Label>
          <Input id="authenticator-key" readOnly value={enrollment.secret} className="font-mono text-xs" />
        </div>}
        {(enrollment || removing) ? <form onSubmit={confirm} className="space-y-3">
          <Label htmlFor="authenticator-code">Authenticator code</Label>
          <Input id="authenticator-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
          {removing && <p className="text-sm text-muted-foreground">Confirm with your current code to disable 2FA.</p>}
          <Button type="submit" variant={removing ? "destructive" : "default"} disabled={busy || !validMfaCode(code)} className="w-full">{busy ? "Verifying…" : removing ? "Confirm disable" : "Activate 2FA"}</Button>
        </form> : factorId ? <Button variant="outline" onClick={() => { setRemoving(true); setCode(""); }} className="w-full">Disable 2FA</Button> : <Button onClick={() => void enroll()} disabled={busy || Boolean(error)} className="w-full">{busy ? "Connecting…" : "Configure 2FA"}</Button>}
      </div>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </DialogContent>
  </Dialog>;
}