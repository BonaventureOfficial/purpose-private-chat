import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { getVerifiedBadge } from "@/lib/verified-badge.functions";
import { cn } from "@/lib/utils";

export function TwoFactorBadge({ userId, top = false, showShield = true }: { userId?: string | null; top?: boolean; showShield?: boolean }) {
  const [open, setOpen] = useState(false);
  const fetchBadge = useServerFn(getVerifiedBadge);
  const status = useQuery({
    queryKey: ["verified-2fa-medal", userId],
    queryFn: () => {
      if (!userId) return false;
      return fetchBadge({ data: { userId } });
    },
    enabled: Boolean(userId),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchInterval: 60_000,
    refetchOnWindowFocus: "always",
  });
  const verified = status.data === true && !status.isError;

  return <>
    <span aria-hidden="true" className={cn("pointer-events-none absolute inset-0 rounded-full", top ? "ring-4" : "ring-2", verified ? "ring-medal" : "ring-profile-unverified")} />
    {verified && showShield && <>
    <Button type="button" variant="ghost" size="icon"
      aria-label="2FA Verified" title="2FA Verified"
      className={cn("pointer-events-auto absolute -right-1 z-10 h-7 w-7 rounded-full border-2 border-background bg-medal text-medal-foreground shadow-sm hover:bg-medal/90", top ? "-top-1" : "-bottom-1")}
      disabled={status.isFetching}
      onClick={async (event) => {
        event.preventDefault(); event.stopPropagation();
        const result = await status.refetch();
        setOpen(result.data === true && !result.isError);
      }}>
      <ShieldCheck aria-hidden="true" />
    </Button>
    <Dialog open={open && status.data === true && !status.isError} onOpenChange={setOpen}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-medal" />2FA Verified</DialogTitle>
          <DialogDescription>This account is protected by two-factor authentication. New messages on Purpose are end-to-end encrypted.</DialogDescription>
        </DialogHeader>
      </DialogContent>
    </Dialog>
    </>}
  </>;
}