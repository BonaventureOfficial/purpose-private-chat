<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Architecture decisions

- Two-factor authentication uses Supabase-managed TOTP enrollment and challenge verification; verified factors require aal2 on protected screens and data access, because a UI toggle alone cannot secure a session. Setup secrets remain transient and are never persisted by the app.
- Profile medals read verified factors through a bounded, authenticated read-only RPC with required-MFA enforcement; never persist eligibility in profile metadata. Failed reads hide the medal, and opening its message revalidates eligibility to avoid trusting stale client state.
- Render account-avatar status rings through TwoFactorBadge using the same authenticated eligibility query as the shield, so colors cannot diverge from verified-factor status; compact navigation avatars show the ring only to avoid nested controls.

- MyPurpose's inactive catalogue is defined locally in its route, with semantic category tokens in the global stylesheet; it has no navigation or service calls until sub-apps are activated individually.

- Real accounts use deterministic synthetic emails for username-only signup; login and recovery resolve linked login addresses only in server-only helpers and use a fresh publishable auth client per request, because shared admin sessions can leak across users. The lookup function is executable only by service_role, and recovery returns the same result without revealing the address or provider errors. Authenticated Supabase sessions still expose the owner's own email.
- Username uniqueness is case-insensitive, enforced by the unique index `profiles_username_lower_key` on `lower(username)` in `public.profiles`; the username is written once at signup (metadata) and protected against changes by the `profiles_protect_username` trigger. Keep this invariant when touching auth or profiles.
- No Supabase Storage buckets: all app files (avatars, media) are to be handled by Cloudflare per user decision. Do not create storage buckets in Supabase.
- Signed-in routes (home, profile, mypurpose) live under `src/routes/_authenticated/` gated by the pathless layout `src/routes/_authenticated/route.tsx` (`ssr: false`, redirect to `/signin`). Signup is `/`, sign-in is `/signin`.
- Media files (avatars, chat media) are uploaded from the browser to the Cloudflare Worker gateway (`MEDIA_GATEWAY` in `src/lib/media.ts`), which verifies the Supabase session token and stores in R2; only the returned URL is saved in Supabase (`profiles.avatar_url`). Why: user wants all files on Cloudflare.

- Message history is account-scoped in IndexedDB; Supabase is only a save-before-ack relay queue with durable local retries and content-free receipts, so offline deliveries are not lost. Relay deletion is authorized as the recipient through an invoker RPC, and edit/delete controls are checked against local original participants.
- A single root relay lifecycle syncs every signed-in screen; chat and home subscribe to vault updates so they share device history without redundant network subscriptions.
