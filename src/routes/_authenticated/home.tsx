import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { Palette, Search, Users, Plus, Check, Loader2, MessageSquare, Settings, Camera, Link2, Share2, LogIn } from "lucide-react";
import { useEffect, useState, useRef } from "react";
import { AppShell, useBackground } from "@/components/purpose/AppShell";
import { Logo } from "@/components/purpose/Logo";
import { TwoFactorBadge } from "@/components/purpose/TwoFactorBadge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { BACKGROUNDS } from "@/lib/purpose";
import {
  listConversations,
  listMyGroups,
  createGroup,
  myId,
  searchPeople,
  getGroupByInviteCode,
  joinGroupByInviteCode,
  type Conversation,
  type GroupSummary,
  type PublicProfile,
} from "@/lib/chat";
import { cn } from "@/lib/utils";
import { uploadMedia, optimizeImageForMobile } from "@/lib/media";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/home")({
  head: () => ({
    meta: [
      { title: "Chats — Purpose" },
      { name: "description", content: "Your private Purpose conversations." },
      { property: "og:title", content: "Chats — Purpose" },
      { property: "og:description", content: "Your private Purpose conversations." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: HomePage,
});

function Avatar({ p }: { p: PublicProfile }) {
  const [error, setError] = useState(false);
  return (
    <div className="relative shrink-0">
      {p.avatar_url && !error ? (
        <img
          src={p.avatar_url}
          alt={p.username}
          onError={() => setError(true)}
          className="h-13 w-13 rounded-full object-cover ring-2 ring-primary/25 shadow-xs"
        />
      ) : (
        <div className="flex h-13 w-13 items-center justify-center rounded-full bg-primary/10 text-lg font-bold text-primary ring-2 ring-primary/25 shadow-xs">
          {p.username[0]?.toUpperCase()}
        </div>
      )}
    </div>
  );
}

function GroupAvatar({ g }: { g: { name: string; avatar_url?: string | null } }) {
  const [error, setError] = useState(false);
  return (
    <div className="relative shrink-0">
      {g.avatar_url && !error ? (
        <img
          src={g.avatar_url}
          alt={g.name}
          onError={() => setError(true)}
          className="h-13 w-13 rounded-full object-cover ring-2 ring-primary/25 shadow-xs"
        />
      ) : (
        <div className="flex h-13 w-13 items-center justify-center rounded-full bg-primary/15 text-lg font-bold text-primary ring-2 ring-primary/25 shadow-xs">
          <Users className="h-6 w-6" />
        </div>
      )}
    </div>
  );
}


function GuillocheWatermark() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 flex items-center justify-center overflow-hidden opacity-[0.03] dark:opacity-[0.055] select-none text-foreground"
    >
      <svg
        viewBox="0 0 800 800"
        className="h-[120vmax] w-[120vmax] max-w-none shrink-0"
        fill="none"
        stroke="currentColor"
        strokeWidth="0.8"
      >
        <circle cx="400" cy="400" r="380" strokeDasharray="3 3" />
        <circle cx="400" cy="400" r="360" strokeWidth="1.2" />
        <circle cx="400" cy="400" r="340" strokeDasharray="1 3" />
        <circle cx="400" cy="400" r="220" />
        <circle cx="400" cy="400" r="140" strokeDasharray="4 4" />
        <circle cx="400" cy="400" r="80" />
        {/* Outer 24-lobe guilloche rosette */}
        {Array.from({ length: 24 }).map((_, i) => (
          <ellipse
            key={`outer-${i}`}
            cx="400"
            cy="400"
            rx="340"
            ry="120"
            transform={`rotate(${i * 15} 400 400)`}
          />
        ))}
        {/* Inner 36-lobe fine rosette */}
        {Array.from({ length: 36 }).map((_, i) => (
          <ellipse
            key={`inner-${i}`}
            cx="400"
            cy="400"
            rx="220"
            ry="70"
            transform={`rotate(${i * 10} 400 400)`}
          />
        ))}
        {/* Core 18-lobe star rosette */}
        {Array.from({ length: 18 }).map((_, i) => (
          <ellipse
            key={`core-${i}`}
            cx="400"
            cy="400"
            rx="140"
            ry="40"
            transform={`rotate(${i * 20} 400 400)`}
          />
        ))}
        {/* Banknote harmonic security waves */}
        {Array.from({ length: 17 }).map((_, i) => {
          const y = 80 + i * 40;
          return (
            <path
              key={`wave-${i}`}
              d={`M 0,${y} Q 200,${y + 14} 400,${y} T 800,${y}`}
              strokeDasharray="6 4"
              strokeWidth="0.6"
            />
          );
        })}
      </svg>
    </div>
  );
}

function HomePage() {
  const [bg, setBg] = useBackground();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"chats" | "groups">("chats");
  const [q, setQ] = useState("");
  const [me, setMe] = useState<string | null>(null);
  const [convos, setConvos] = useState<Conversation[] | null>(null);
  const [groups, setGroups] = useState<GroupSummary[] | null>(null);
  const [people, setPeople] = useState<PublicProfile[]>([]);
  
  // Group creation modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [groupDialogTab, setGroupDialogTab] = useState<"create" | "join">("create");
  const [groupName, setGroupName] = useState("");
  const [groupAvatarUrl, setGroupAvatarUrl] = useState<string | null>(null);
  const [uploadingGroupAvatar, setUploadingGroupAvatar] = useState(false);
  const groupAvatarInputRef = useRef<HTMLInputElement>(null);
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [groupSearchQuery, setGroupSearchQuery] = useState("");
  const [candidatePeople, setCandidatePeople] = useState<PublicProfile[]>([]);
  const [creating, setCreating] = useState(false);
  const [inviteInput, setInviteInput] = useState("");
  const [joining, setJoining] = useState(false);

  // Group join preview from URL param ?join=xyz
  const [joinPreview, setJoinPreview] = useState<{ id?: string; name?: string; avatar_url?: string | null; member_count?: number; code: string } | null>(null);
  const [joinModalOpen, setJoinModalOpen] = useState(false);
  const [joiningFromUrl, setJoiningFromUrl] = useState(false);

  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    let owner: string | null = null;
    let refreshing = false;
    const refresh = async () => {
      if (!owner || !active || refreshing) return;
      refreshing = true;
      try {
        const [conversations, myGroups] = await Promise.all([
          listConversations(owner),
          listMyGroups(owner),
        ]);
        if (active) {
          setConvos(conversations);
          setGroups(myGroups);
        }
      } finally {
        refreshing = false;
      }
    };
    const onChange = () => {
      void refresh().catch(() => {});
    };
    void myId()
      .then(async (id) => {
        owner = id;
        if (!active) return;
        setMe(id);
        if (id) await refresh();
      })
      .catch(() => {
        setConvos([]);
        setGroups([]);
      });
    window.addEventListener("purpose-vault-change", onChange);
    window.addEventListener("focus", onChange);
    return () => {
      active = false;
      window.removeEventListener("purpose-vault-change", onChange);
      window.removeEventListener("focus", onChange);
    };
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void searchPeople(q).then(setPeople).catch(() => setPeople([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  // Check for invite link code in URL (?join=code)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const joinCode = params.get("join");
    if (!joinCode) return;

    let active = true;
    void getGroupByInviteCode(joinCode).then((res) => {
      if (!active || !res.found || !res.id) return;
      if (res.already_member) {
        void navigate({ to: `/group/${res.id}` as any });
      } else {
        setJoinPreview({
          id: res.id,
          name: res.name || "Group",
          avatar_url: res.avatar_url,
          member_count: res.member_count ?? 1,
          code: joinCode,
        });
        setJoinModalOpen(true);
      }
    });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!createOpen) return;
    const t = setTimeout(() => {
      void searchPeople(groupSearchQuery).then(setCandidatePeople).catch(() => setCandidatePeople([]));
    }, 250);
    return () => clearTimeout(t);
  }, [groupSearchQuery, createOpen]);

  const handleGroupAvatarSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploadingGroupAvatar(true);
      const opt = await optimizeImageForMobile(file);
      const url = await uploadMedia(opt, "media");
      setGroupAvatarUrl(url);
      toast.success("Group photo ready!");
    } catch (err: any) {
      toast.error(err?.message || "Failed to upload group photo");
    } finally {
      setUploadingGroupAvatar(false);
    }
  };

  const handleCreateGroup = async () => {
    if (!groupName.trim()) {
      toast.error("Please enter a group name");
      return;
    }
    if (selectedMembers.length === 0) {
      toast.error("Please select at least one contact to join the group");
      return;
    }
    setCreating(true);
    try {
      const newGroupId = await createGroup(groupName.trim(), selectedMembers, groupAvatarUrl);
      toast.success("Group created successfully!");
      setCreateOpen(false);
      setGroupName("");
      setGroupAvatarUrl(null);
      setSelectedMembers([]);
      if (me) {
        const myGroups = await listMyGroups(me);
        setGroups(myGroups);
      }
      await navigate({ to: `/group/${newGroupId}` as any });
    } catch (err: any) {
      toast.error(err?.message || "Failed to create group");
    } finally {
      setCreating(false);
    }
  };

  const handleJoinByInput = async () => {
    let code = inviteInput.trim();
    if (!code) {
      toast.error("Please enter an invite link or code");
      return;
    }
    if (code.includes("join=")) {
      code = code.split("join=")[1]?.split("&")[0] || code;
    } else if (code.includes("/")) {
      code = code.split("/").pop() || code;
    }
    setJoining(true);
    try {
      const groupId = await joinGroupByInviteCode(code);
      toast.success("Joined group successfully!");
      setCreateOpen(false);
      setInviteInput("");
      if (me) {
        const myGroups = await listMyGroups(me);
        setGroups(myGroups);
      }
      await navigate({ to: `/group/${groupId}` as any });
    } catch (err: any) {
      toast.error(err?.message || "Failed to join group");
    } finally {
      setJoining(false);
    }
  };

  const handleConfirmJoinUrl = async () => {
    if (!joinPreview) return;
    setJoiningFromUrl(true);
    try {
      const groupId = await joinGroupByInviteCode(joinPreview.code);
      toast.success("Joined group successfully!");
      setJoinModalOpen(false);
      if (me) {
        const myGroups = await listMyGroups(me);
        setGroups(myGroups);
      }
      // Remove ?join= query param from URL without reload
      if (typeof window !== "undefined") {
        const url = new URL(window.location.href);
        url.searchParams.delete("join");
        window.history.replaceState({}, "", url.toString());
      }
      await navigate({ to: `/group/${groupId}` as any });
    } catch (err: any) {
      toast.error(err?.message || "Failed to join group");
    } finally {
      setJoiningFromUrl(false);
    }
  };

  const toggleSelectMember = (userId: string) => {
    setSelectedMembers((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  };

  const filtered = (convos ?? []).filter((c) =>
    c.partner.username.toLowerCase().includes(q.trim().toLowerCase())
  );
  const known = new Set(filtered.map((c) => c.partner.id));
  const newPeople = people.filter((p) => !known.has(p.id));

  const filteredGroups = (groups ?? []).filter((g) =>
    g.name.toLowerCase().includes(q.trim().toLowerCase())
  );

  const header = (
    <div className="mx-auto max-w-2xl px-4 pb-3 pt-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <Logo className="h-9 w-9 drop-shadow-xs" />
          <span className="text-lg font-bold tracking-tight text-foreground">Purpose</span>
        </div>
        <div className="flex items-center gap-2">
          <Dialog open={createOpen} onOpenChange={setCreateOpen}>
            <DialogTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="New Group"
                title="Create New Group"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-secondary/80 backdrop-blur-md text-primary border border-border/40 shadow-xs hover:bg-secondary active:scale-95 transition-all"
              >
                <Plus className="h-4.5 w-4.5" />
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-md rounded-2xl">
              <DialogHeader>
                <div className="flex items-center justify-between border-b pb-2">
                  <div className="flex items-center gap-1">
                    <Button
                      size="sm"
                      variant={groupDialogTab === "create" ? "default" : "ghost"}
                      onClick={() => setGroupDialogTab("create")}
                      className="rounded-xl text-xs font-semibold"
                    >
                      Create Group
                    </Button>
                    <Button
                      size="sm"
                      variant={groupDialogTab === "join" ? "default" : "ghost"}
                      onClick={() => setGroupDialogTab("join")}
                      className="rounded-xl text-xs font-semibold"
                    >
                      <Link2 className="h-3.5 w-3.5 mr-1" /> Join via Link
                    </Button>
                  </div>
                </div>
              </DialogHeader>

              {groupDialogTab === "create" ? (
                <div className="space-y-4 py-2">
                  {/* Group Photo & Name */}
                  <div className="flex items-center gap-3">
                    <div
                      onClick={() => groupAvatarInputRef.current?.click()}
                      className="relative h-14 w-14 rounded-full overflow-hidden ring-2 ring-primary/30 flex items-center justify-center bg-primary/10 text-primary cursor-pointer hover:opacity-90 shrink-0 shadow-xs"
                      title="Upload group photo"
                    >
                      {groupAvatarUrl ? (
                        <img src={groupAvatarUrl} alt="Group avatar" className="h-full w-full object-cover" />
                      ) : uploadingGroupAvatar ? (
                        <Loader2 className="h-5 w-5 animate-spin" />
                      ) : (
                        <Camera className="h-6 w-6 text-primary" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <label className="text-xs font-semibold text-muted-foreground">Group Name</label>
                      <Input
                        value={groupName}
                        onChange={(e) => setGroupName(e.target.value)}
                        placeholder="e.g. Project Team, Family..."
                        className="mt-1 rounded-xl"
                        maxLength={100}
                      />
                    </div>
                    <input
                      ref={groupAvatarInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handleGroupAvatarSelect}
                    />
                  </div>

                  {/* Add Members */}
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">
                      Add Members ({selectedMembers.length} selected)
                    </label>
                    <Input
                      value={groupSearchQuery}
                      onChange={(e) => setGroupSearchQuery(e.target.value)}
                      placeholder="Search people to add..."
                      className="mt-1.5 rounded-xl text-sm"
                    />
                    <div className="mt-2 max-h-48 overflow-y-auto space-y-1">
                      {candidatePeople.map((p) => {
                        const isSelected = selectedMembers.includes(p.id);
                        return (
                          <div
                            key={p.id}
                            onClick={() => toggleSelectMember(p.id)}
                            className={cn(
                              "flex items-center justify-between p-2 rounded-xl cursor-pointer transition-colors",
                              isSelected ? "bg-primary/10 border border-primary/30" : "hover:bg-secondary/60"
                            )}
                          >
                            <div className="flex items-center gap-2">
                              <div className="h-8 w-8 rounded-full bg-primary/20 flex items-center justify-center text-xs font-bold text-primary overflow-hidden shrink-0 ring-1 ring-border">
                                {p.avatar_url ? (
                                  <img
                                    src={p.avatar_url}
                                    alt={p.username}
                                    className="h-full w-full rounded-full object-cover"
                                  />
                                ) : (
                                  p.username[0]?.toUpperCase()
                                )}
                              </div>
                              <span className="text-sm font-medium">{p.username}</span>
                            </div>
                            <div
                              className={cn(
                                "h-5 w-5 rounded-full flex items-center justify-center border",
                                isSelected ? "bg-primary border-primary text-primary-foreground" : "border-muted-foreground/40"
                              )}
                            >
                              {isSelected && <Check className="h-3 w-3" />}
                            </div>
                          </div>
                        );
                      })}
                      {candidatePeople.length === 0 && (
                        <p className="py-4 text-center text-xs text-muted-foreground">
                          {groupSearchQuery ? "No contacts found" : "Type a username above to find members"}
                        </p>
                      )}
                    </div>
                  </div>

                  <DialogFooter>
                    <Button
                      onClick={handleCreateGroup}
                      disabled={creating || !groupName.trim() || selectedMembers.length === 0}
                      className="w-full rounded-xl"
                    >
                      {creating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : "Create Group"}
                    </Button>
                  </DialogFooter>
                </div>
              ) : (
                <div className="space-y-4 py-3">
                  <div className="p-3 rounded-2xl bg-secondary/30 space-y-2">
                    <p className="text-xs font-semibold text-foreground">Have an invite link or code?</p>
                    <p className="text-xs text-muted-foreground">
                      Paste the link or 12-character code shared by the group admin to join instantly.
                    </p>
                    <Input
                      value={inviteInput}
                      onChange={(e) => setInviteInput(e.target.value)}
                      placeholder="e.g. https://purpose.../home?join=xyz or xyz"
                      className="rounded-xl text-sm mt-1"
                    />
                  </div>
                  <DialogFooter>
                    <Button
                      onClick={handleJoinByInput}
                      disabled={joining || !inviteInput.trim()}
                      className="w-full rounded-xl"
                    >
                      {joining ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : "Join Group"}
                    </Button>
                  </DialogFooter>
                </div>
              )}
            </DialogContent>
          </Dialog>

          <div className="relative">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setOpen(!open)}
              aria-label="Background color"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-secondary/80 backdrop-blur-md text-primary border border-border/40 shadow-xs hover:bg-secondary active:scale-95 transition-all"
            >
              <Palette className="h-4.5 w-4.5" />
            </Button>
            {open && (
              <div className="absolute right-0 top-12 z-20 grid w-56 grid-cols-5 gap-2 rounded-2xl bg-popover/95 backdrop-blur-xl p-3 shadow-xl ring-1 ring-border">
                {BACKGROUNDS.map((b) => (
                  <Button
                    variant="ghost"
                    size="icon"
                    key={b.name}
                    title={b.name}
                    onClick={() => {
                      setBg(b.value);
                      setOpen(false);
                    }}
                    className={cn(
                      "h-8 w-8 rounded-full ring-1 ring-border transition-transform hover:scale-110",
                      bg === b.value && "ring-2 ring-primary scale-105"
                    )}
                    style={{ backgroundColor: b.value }}
                  />
                ))}
              </div>
            )}
          </div>

          <Link
            to="/settings"
            aria-label="Settings"
            title="Settings"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-secondary/80 backdrop-blur-md text-primary border border-border/40 shadow-xs hover:bg-secondary active:scale-95 transition-all"
          >
            <Settings className="h-4.5 w-4.5" />
          </Link>
        </div>
      </div>

      <div className="relative mt-3">
        <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={tab === "chats" ? "Search chats or find people..." : "Search groups..."}
          className="w-full rounded-full border border-border/60 bg-background/60 backdrop-blur-md py-2.5 pl-10 pr-4 text-sm shadow-inner transition-all placeholder:text-muted-foreground/70 focus:bg-background/90 focus:border-primary/50 focus:ring-2 focus:ring-primary/20 focus:outline-none"
        />
      </div>

      <div className="mt-3.5 inline-flex p-1 rounded-xl bg-muted/40 backdrop-blur-md border border-border/40 gap-1 w-full sm:w-auto">
        <button
          onClick={() => setTab("chats")}
          className={cn(
            "flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-lg transition-all",
            tab === "chats"
              ? "bg-background text-primary shadow-xs"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <MessageSquare className="h-3.5 w-3.5" />
          Chats
        </button>
        <button
          onClick={() => setTab("groups")}
          className={cn(
            "flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-lg transition-all",
            tab === "groups"
              ? "bg-background text-primary shadow-xs"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <Users className="h-3.5 w-3.5" />
          Groups
          {groups && groups.some((g) => g.unread > 0) && (
            <span className="h-2 w-2 rounded-full bg-primary animate-pulse" />
          )}
        </button>
      </div>
    </div>
  );

  return (
    <AppShell header={header} bg={bg}>
      <div className="relative min-h-full">
        <GuillocheWatermark />
        <div className="relative z-10">
          {tab === "chats" ? (
        <ul className="mx-auto max-w-2xl px-2 py-3 space-y-1">
          {filtered.map((c) => (
            <li key={c.partner.id} className="relative">
              <Link
                to="/chat/$userId"
                params={{ userId: c.partner.id }}
                className="flex items-center gap-3.5 rounded-2xl px-3.5 py-3 hover:bg-foreground/[0.04] active:scale-[0.99] transition-all duration-150 border border-transparent hover:border-border/30"
              >
                <Avatar p={c.partner} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-semibold text-foreground">
                    {c.partner.username}
                  </p>
                  <p
                    className={cn(
                      "truncate text-sm",
                      c.unread ? "font-semibold text-foreground" : "text-muted-foreground"
                    )}
                  >
                    {c.last.deleted_at ? (
                      <em>Message deleted</em>
                    ) : (
                      <>
                        {c.last.sender_id === me ? "You: " : ""}
                        {c.last.body || (c.last.attachment_type ? `[${c.last.attachment_type}]` : "")}
                      </>
                    )}
                  </p>
                </div>
                {c.unread > 0 && (
                  <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-primary px-2 text-xs font-bold text-primary-foreground shadow-xs shadow-primary/30">
                    {c.unread}
                  </span>
                )}
              </Link>
              <div className="pointer-events-none absolute left-3.5 top-3 h-13 w-13"><TwoFactorBadge userId={c.partner.id} /></div>
            </li>
          ))}
          {newPeople.length > 0 && (
            <li className="px-3 pb-1 pt-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              People
            </li>
          )}
          {newPeople.map((p) => (
            <li key={p.id} className="relative">
              <Link
                to="/chat/$userId"
                params={{ userId: p.id }}
                className="flex items-center gap-3.5 rounded-2xl px-3.5 py-3 hover:bg-foreground/[0.04] active:scale-[0.99] transition-all duration-150 border border-transparent hover:border-border/30"
              >
                <Avatar p={p} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-semibold text-foreground">{p.username}</p>
                  <p className="truncate text-sm text-muted-foreground">Start a conversation</p>
                </div>
              </Link>
              <div className="pointer-events-none absolute left-3.5 top-3 h-13 w-13"><TwoFactorBadge userId={p.id} /></div>
            </li>
          ))}
          {convos && filtered.length === 0 && newPeople.length === 0 && (
            <li className="py-12 text-center text-sm text-muted-foreground">
              {q.trim() ? "No one found" : "No chats yet. Search a user name above to start chatting."}
            </li>
          )}
        </ul>
      ) : (
        <ul className="mx-auto max-w-2xl px-2 py-3 space-y-1">
          {filteredGroups.map((g) => (
            <li key={g.id}>
              <Link
                to={`/group/${g.id}` as any}
                className="flex items-center gap-3.5 rounded-2xl px-3.5 py-3 hover:bg-foreground/[0.04] active:scale-[0.99] transition-all duration-150 border border-transparent hover:border-border/30"
              >
                <GroupAvatar g={g} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between">
                    <p className="truncate text-base font-semibold text-foreground">{g.name}</p>
                    {g.role === "admin" && (
                      <span className="rounded-md bg-primary/10 px-2 py-0.5 text-[10.5px] font-semibold text-primary">
                        Admin
                      </span>
                    )}
                  </div>
                  <p
                    className={cn(
                      "truncate text-sm",
                      g.unread ? "font-semibold text-foreground" : "text-muted-foreground"
                    )}
                  >
                    {g.last ? (
                      g.last.deleted_at ? (
                        <em>Message deleted</em>
                      ) : (
                        <>
                          {g.last.sender_id === me ? "You: " : ""}
                          {g.last.body || (g.last.attachment_type ? `[${g.last.attachment_type}]` : "")}
                        </>
                      )
                    ) : (
                      <span className="italic text-muted-foreground">No messages yet</span>
                    )}
                  </p>
                </div>
                {g.unread > 0 && (
                  <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-primary px-2 text-xs font-bold text-primary-foreground shadow-xs shadow-primary/30">
                    {g.unread}
                  </span>
                )}
              </Link>
            </li>
          ))}
          {groups && filteredGroups.length === 0 && (
            <li className="py-12 text-center text-sm text-muted-foreground space-y-3">
              <Users className="mx-auto h-10 w-10 text-muted-foreground/50" />
              <p>
                {q.trim()
                  ? "No groups matching your search."
                  : "No groups yet. Tap the + icon at the top to create your first encrypted group."}
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCreateOpen(true)}
                className="rounded-xl shadow-xs"
              >
                <Plus className="mr-1.5 h-4 w-4" /> Create Group
              </Button>
            </li>
          )}
        </ul>
      )}
        </div>
      </div>
    </AppShell>
  );
}