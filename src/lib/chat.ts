import { supabase } from "@/integrations/supabase/client";
import {
  getLocalContacts,
  getLocalMessages,
  getRelayOutbox,
  listLocalConversations,
  removeRelayOutbox,
  saveLocalContact,
  saveLocalMessage,
  saveRelayOutbox,
  updateLocalMessageStatus,
  saveLocalGroup,
  getLocalGroups,
  getLocalGroup,
  deleteLocalGroup,
  type LocalGroup,
  type LocalMessage,
  type RelayOutboxItem,
} from "./storage";
import {
  decryptE2EE,
  encryptE2EE,
  ensureMyE2EEKeys,
  isE2EE,
  type EncryptedPayload,
} from "./crypto";

export type PublicProfile = {
  id: string;
  username: string;
  avatar_url: string | null;
  public_key?: string | null;
};

export type Message = {
  id: string;
  sender_id: string;
  recipient_id: string;
  group_id?: string | null;
  body: string;
  created_at: string;
  read_at: string | null;
  edited_at: string | null;
  deleted_at: string | null;
  recipient_hidden: boolean;
  reply_to_id: string | null;
  attachment_url: string | null;
  attachment_type: "image" | "video" | "pdf" | "audio" | null;
  attachment_name: string | null;
  attachment_key?: string | null;
  attachment_iv?: string | null;
  local_status?: "queued" | "sent" | "delivered" | "read";
  forward_locked?: boolean;
  forwarded?: boolean;
};

export type Attachment = {
  url: string;
  type: "image" | "video" | "pdf" | "audio";
  name: string;
  key?: string | null;
  iv?: string | null;
};

export type Conversation = {
  partner: PublicProfile;
  last: Message;
  unread: number;
};

export type GroupSummary = {
  id: string;
  name: string;
  avatar_url: string | null;
  created_by: string;
  role: "admin" | "member";
  last?: Message | null;
  unread: number;
};

export type GroupMember = {
  user_id: string;
  role: "admin" | "member";
  joined_at: string;
  profile: PublicProfile;
};

export interface GroupMemberWithProfile {
  user_id: string;
  role: "admin" | "member";
  can_send: boolean;
  can_send_media: boolean;
  can_send_links: boolean;
  joined_at: string;
  profile: PublicProfile;
}

export interface GroupDetails {
  id: string;
  name: string;
  avatar_url: string | null;
  created_by: string;
  created_at: string;
  updated_at?: string;
  invite_code?: string | null;
  who_can_add_members: "everyone" | "admins";
  only_admins_can_send: boolean;
  only_admins_can_send_media: boolean;
  only_admins_can_send_links: boolean;
  members: GroupMemberWithProfile[];
  myRole: "admin" | "member";
  isOwner: boolean;
  canSend: boolean;
  canSendMedia: boolean;
  canSendLinks: boolean;
  canInvite: boolean;
}

export const MESSAGE_MAX = 4000;
const COLS = "*";

type RelayMessage = Message & {
  relay_kind: "message" | "edit" | "delete" | "delivered" | "read" | "lock";
  target_id: string | null;
  group_id?: string | null;
};

export function isHiddenFor(m: Message, me: string) {
  return m.recipient_id === me && m.recipient_hidden;
}

export function dateLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days <= 6) return d.toLocaleDateString([], { weekday: "long" });
  if (days <= 13) return "Last week";
  return d.toLocaleDateString([], { month: "long", year: "numeric" });
}

export async function myId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

export async function listDirectoryUsers(limit = 60): Promise<PublicProfile[]> {
  const me = await myId();
  let query = supabase
    .from("profiles")
    .select("id, username, avatar_url, public_key")
    .order("username", { ascending: true })
    .limit(limit);
  if (me) {
    query = query.neq("id", me);
  }
  const { data, error } = await query;
  if (error) {
    console.error("Failed to list directory users:", error);
    return [];
  }
  return (data ?? []) as PublicProfile[];
}

export async function searchPeople(q: string): Promise<PublicProfile[]> {
  const term = q.trim();
  if (!term) return [];
  const me = await myId();
  const query = supabase
    .from("profiles")
    .select("id, username, avatar_url, public_key")
    .ilike("username", `%${term}%`)
    .limit(20);
  if (me) {
    query.neq("id", me);
  }
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []) as PublicProfile[];
}

export async function getProfile(id: string): Promise<PublicProfile | null> {
  const me = await myId();
  const cached = me ? (await getLocalContacts(me)).find((p) => p.id === id) : undefined;
  const { data, error } = await supabase
    .from("profiles")
    .select("id, username, avatar_url, public_key")
    .eq("id", id)
    .maybeSingle();
  if (error || !data) return cached ?? null;
  if (me) await saveLocalContact(me, data as PublicProfile);
  return data as PublicProfile;
}

export async function listConversations(me: string): Promise<Conversation[]> {
  const locals = await listLocalConversations(me);
  // Exclude group conversations from 1-to-1 chats
  const directLocals = locals.filter((c) => !c.isGroup);
  const contacts = new Map((await getLocalContacts(me)).map((p) => [p.id, p]));
  if (directLocals.length) {
    const { data } = await supabase
      .from("profiles")
      .select("id, username, avatar_url, public_key")
      .in("id", directLocals.map((c) => c.partnerId));
    for (const profile of (data ?? []) as PublicProfile[]) {
      contacts.set(profile.id, profile);
      await saveLocalContact(me, profile);
    }
  }
  return directLocals.flatMap((c) => {
    const partner = contacts.get(c.partnerId);
    return partner ? [{ partner, last: c.last, unread: c.unread }] : [];
  });
}

export async function loadThread(me: string, otherOrGroupId: string): Promise<Message[]> {
  return (await getLocalMessages(me, otherOrGroupId)).filter((m) => !isHiddenFor(m, me));
}

async function enqueueControl(
  me: string,
  recipient: string,
  kind: "edit" | "delete" | "read" | "lock",
  target: string,
  body = "",
  groupId: string | null = null
) {
  await saveRelayOutbox({
    id: crypto.randomUUID(),
    sender_id: me,
    recipient_id: recipient,
    group_id: groupId,
    body,
    relay_kind: kind,
    target_id: target,
    created_at: new Date().toISOString(),
  });
}

export async function consumeRelay(me: string, item: RelayMessage): Promise<void> {
  if (item.recipient_id !== me) return;

  if (item.relay_kind === "message") {
    let payload: EncryptedPayload;
    try {
      if (isE2EE(item.body)) {
        await ensureMyE2EEKeys(me);
        payload = await decryptE2EE(me, item.body);
      } else {
        payload = {
          text: item.body,
          attachment: item.attachment_url
            ? {
                url: item.attachment_url,
                type: item.attachment_type ?? "image",
                name: item.attachment_name ?? "file",
                key: null,
                iv: null,
              }
            : null,
          reply_to_id: item.reply_to_id,
        };
      }
    } catch (decryptErr) {
      console.error("Failed to decrypt relay message:", decryptErr);
      payload = {
        text: "🔒 [Undecryptable message - encryption key mismatch]",
        attachment: null,
        reply_to_id: item.reply_to_id,
      };
    }

    const canonicalId = (payload as any).message_id || item.target_id || item.id;
    const message: LocalMessage = {
      id: canonicalId,
      sender_id: item.sender_id,
      recipient_id: item.recipient_id,
      group_id: item.group_id ?? null,
      body: payload.text,
      created_at: item.created_at,
      read_at: item.read_at,
      edited_at: item.edited_at,
      deleted_at: item.deleted_at,
      recipient_hidden: false,
      reply_to_id: payload.reply_to_id ?? null,
      attachment_url: payload.attachment?.url ?? null,
      attachment_type: payload.attachment?.type ?? null,
      attachment_name: payload.attachment?.name ?? null,
      attachment_key: payload.attachment?.key ?? null,
      attachment_iv: payload.attachment?.iv ?? null,
      local_status: "delivered",
      forward_locked: Boolean(payload.forward_locked),
      forwarded: Boolean(payload.forwarded),
    };

    await saveLocalMessage(me, message);
  } else if (item.target_id) {
    const original = (await getLocalMessages(me)).find((m) => m.id === item.target_id);
    const isGroupDelete = original && (original.group_id || item.group_id);
    const isDirectSender = original && original.sender_id === item.sender_id && original.recipient_id === me;
    if (original && (isDirectSender || isGroupDelete)) {
      const isLockSignal =
        item.relay_kind === "lock" ||
        (item.relay_kind === "edit" && typeof item.body === "string" && item.body.startsWith("PURPOSE_LOCK:"));

      if (isLockSignal) {
        const rawValue = item.relay_kind === "lock" ? item.body : item.body.replace("PURPOSE_LOCK:", "");
        const isLocked = rawValue === "true" || rawValue === "locked";
        await updateLocalMessageStatus(me, original.id, {
          forward_locked: isLocked,
        });
      } else if (item.relay_kind === "edit") {
        let editedText = item.body;
        if (isE2EE(item.body)) {
          try {
            const dec = await decryptE2EE(me, item.body);
            editedText = dec.text;
          } catch (err) {
            console.error("Failed to decrypt edited message:", err);
          }
        }
        await updateLocalMessageStatus(me, original.id, {
          body: editedText,
          edited_at: item.created_at,
        });
      }
      if (item.relay_kind === "delete") {
        await updateLocalMessageStatus(me, original.id, {
          body: "",
          deleted_at: item.created_at,
          attachment_url: null,
          attachment_type: null,
          attachment_name: null,
          attachment_key: null,
          attachment_iv: null,
        });
      }
    } else if (original && original.sender_id === me && original.recipient_id === item.sender_id) {
      if (item.relay_kind === "delivered") {
        await updateLocalMessageStatus(me, original.id, { local_status: "delivered" });
      }
      if (item.relay_kind === "read") {
        await updateLocalMessageStatus(me, original.id, {
          local_status: "read",
          read_at: item.created_at,
        });
      }
    }
  }

  try {
    const { error } = await supabase.rpc("acknowledge_relay", { item_id: item.id });
    if (error) {
      console.warn("acknowledge_relay RPC error, attempting fallback delete:", error.message);
      await supabase.from("messages").delete().eq("id", item.id).eq("recipient_id", me);
    }
  } catch (ackErr) {
    console.error("Failed to acknowledge relay message:", ackErr);
    try {
      await supabase.from("messages").delete().eq("id", item.id).eq("recipient_id", me);
    } catch {
      // ignore
    }
  }
}

const syncing = new Map<string, Promise<void>>();
export function syncRelay(me: string): Promise<void> {
  const current = syncing.get(me);
  if (current) return current;
  const run = (async () => {
    for (const item of await getRelayOutbox(me)) {
      try {
        const { error } = await supabase.from("messages").insert(item);
        if (error && error.code !== "23505") {
          console.error("Outbox item push failed:", error.message);
          continue;
        }
        if (item.relay_kind === "message") await updateLocalMessageStatus(me, item.id, { local_status: "sent" });
        await removeRelayOutbox(me, item.id);
      } catch (pushErr) {
        console.error("Error during outbox push:", pushErr);
      }
    }

    for (;;) {
      const { data, error } = await supabase
        .from("messages")
        .select(COLS)
        .eq("recipient_id", me)
        .order("created_at", { ascending: true })
        .limit(100);
      if (error) throw new Error(error.message);
      if (!data?.length) break;
      for (const item of data as RelayMessage[]) await consumeRelay(me, item);
    }
  })();
  syncing.set(me, run);
  void run.finally(() => syncing.delete(me)).catch(() => {});
  return run;
}

export function startRelay(me: string): () => void {
  let stopped = false;

  const sync = () => {
    if (!stopped) void syncRelay(me).catch(() => {});
  };

  // Ensure cryptographic keys are fully initialized in IndexedDB before syncing incoming messages
  void ensureMyE2EEKeys(me)
    .then(() => {
      if (!stopped) sync();
    })
    .catch((err) => {
      console.error("E2EE key init error:", err);
      if (!stopped) sync();
    });

  const channel = supabase
    .channel(`relay-${me}-${crypto.randomUUID()}`)
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "messages", filter: `recipient_id=eq.${me}` },
      sync
    )
    .subscribe((status) => {
      if (status === "SUBSCRIBED") sync();
    });
  const timer = window.setInterval(sync, 3000);
  window.addEventListener("online", sync);
  window.addEventListener("focus", sync);
  return () => {
    stopped = true;
    window.clearInterval(timer);
    window.removeEventListener("online", sync);
    window.removeEventListener("focus", sync);
    void supabase.removeChannel(channel);
  };
}

export async function sendMessage(
  me: string,
  to: string,
  body: string,
  replyTo: string | null = null,
  att: Attachment | null = null,
  options?: { forward_locked?: boolean; forwarded?: boolean }
): Promise<Message> {
  const text = body.trim();
  if (!text && !att) throw new Error("Message is empty.");
  if (text.length > MESSAGE_MAX) throw new Error(`Message is too long (max ${MESSAGE_MAX}).`);
  if (me === to) throw new Error("Choose another contact.");

  await ensureMyE2EEKeys(me);

  // Always fetch fresh live public_key from Supabase to prevent stale key mismatch!
  let recipient: PublicProfile | null = null;
  const { data: fresh } = await supabase
    .from("profiles")
    .select("id, username, avatar_url, public_key")
    .eq("id", to)
    .maybeSingle();

  if (fresh?.public_key) {
    recipient = fresh as PublicProfile;
    await saveLocalContact(me, recipient);
  } else {
    // Fallback to local cached contact if network was temporarily unreachable
    recipient = await getProfile(to);
  }

  if (!recipient?.public_key) {
    throw new Error(
      "This contact has not initialized their end-to-end encryption keys yet. They must log in to Purpose before receiving messages."
    );
  }

  const messageId = crypto.randomUUID();
  const encryptedWire = await encryptE2EE(recipient.public_key, {
    text,
    attachment: att
      ? {
          url: att.url,
          type: att.type,
          name: att.name,
          key: att.key ?? null,
          iv: att.iv ?? null,
        }
      : null,
    reply_to_id: replyTo,
    message_id: messageId,
    forward_locked: options?.forward_locked ?? false,
    forwarded: options?.forwarded ?? false,
  });

  const message: LocalMessage = {
    id: messageId,
    sender_id: me,
    recipient_id: to,
    body: text,
    created_at: new Date().toISOString(),
    read_at: null,
    edited_at: null,
    deleted_at: null,
    recipient_hidden: false,
    reply_to_id: replyTo,
    attachment_url: att?.url ?? null,
    attachment_type: att?.type ?? null,
    attachment_name: att?.name ?? null,
    attachment_key: att?.key ?? null,
    attachment_iv: att?.iv ?? null,
    local_status: "queued",
    forward_locked: options?.forward_locked ?? false,
    forwarded: options?.forwarded ?? false,
  };

  const item: RelayOutboxItem = {
    id: message.id,
    sender_id: me,
    recipient_id: to,
    body: encryptedWire,
    created_at: message.created_at,
    relay_kind: "message",
    target_id: null,
    reply_to_id: null,
    attachment_url: null,
    attachment_type: null,
    attachment_name: null,
  };

  await saveRelayOutbox(item);
  try {
    await saveLocalMessage(me, message);
  } catch (error) {
    await removeRelayOutbox(me, item.id);
    throw error;
  }
  void syncRelay(me).catch(() => {});
  return message;
}

export async function markRead(me: string, otherOrGroupId: string) {
  for (const message of await getLocalMessages(me, otherOrGroupId)) {
    if (message.recipient_id !== me || message.read_at || message.recipient_hidden || message.deleted_at)
      continue;
    if (!message.group_id) {
      await enqueueControl(me, otherOrGroupId, "read", message.id);
    }
    await updateLocalMessageStatus(me, message.id, {
      read_at: new Date().toISOString(),
      local_status: "read",
    });
  }
  void syncRelay(me).catch(() => {});
}

export async function editMessage(id: string, body: string): Promise<Message> {
  const text = body.trim();
  if (!text) throw new Error("Message is empty.");
  if (text.length > MESSAGE_MAX) throw new Error(`Message is too long (max ${MESSAGE_MAX}).`);
  const me = await myId();
  if (!me) throw new Error("You must be signed in.");
  const message = (await getLocalMessages(me)).find((m) => m.id === id);
  if (!message || message.sender_id !== me || message.deleted_at) {
    throw new Error("This message cannot be edited.");
  }

  await ensureMyE2EEKeys(me);
  const recipient = await getProfile(message.recipient_id);
  if (!recipient?.public_key) {
    throw new Error("Cannot edit message: recipient encryption key is missing.");
  }

  const encryptedWire = await encryptE2EE(recipient.public_key, {
    text,
    attachment: null,
    reply_to_id: null,
  });

  await enqueueControl(me, message.recipient_id, "edit", id, encryptedWire, message.group_id ?? null);
  const updated = await updateLocalMessageStatus(me, id, {
    body: text,
    edited_at: new Date().toISOString(),
  });
  if (!updated) throw new Error("Message not found.");
  void syncRelay(me).catch(() => {});
  return updated;
}

export async function deleteMessage(message: Message, me: string) {
  if (message.sender_id === me) {
    if (!message.group_id) {
      await enqueueControl(me, message.recipient_id, "delete", message.id);
    }
    await updateLocalMessageStatus(me, message.id, {
      body: "",
      deleted_at: new Date().toISOString(),
      attachment_url: null,
      attachment_type: null,
      attachment_name: null,
      attachment_key: null,
      attachment_iv: null,
    });
    void syncRelay(me).catch(() => {});
  } else if (message.recipient_id === me || message.group_id) {
    await updateLocalMessageStatus(me, message.id, { recipient_hidden: true });
  } else {
    throw new Error("This message does not belong to you.");
  }
}

// ====================================================================
// GROUPS FUNCTIONS (E2EE PAIRWISE BROADCAST & OWNER SUPERPOWERS)
// ====================================================================

// GroupMemberWithProfile & GroupDetails definitions unified above


export async function listMyGroups(me: string): Promise<GroupSummary[]> {
  try {
    const { data: memberRows, error: memberErr } = await supabase
      .from("group_members")
      .select("group_id, role")
      .eq("user_id", me);

    if (!memberErr && memberRows && memberRows.length > 0) {
      const groupIds = memberRows.map((r: any) => r.group_id);
      const { data: groupsData, error: groupsErr } = await supabase
        .from("groups")
        .select("id, name, avatar_url, created_by, created_at, updated_at")
        .in("id", groupIds);

      if (!groupsErr && groupsData) {
        const roleMap = new Map(memberRows.map((r: any) => [r.group_id, (r.role as "admin" | "member") || "member"]));
        for (const g of groupsData as any[]) {
          await saveLocalGroup(me, {
            id: g.id,
            name: g.name,
            avatar_url: g.avatar_url,
            created_by: g.created_by,
            created_at: g.created_at || new Date().toISOString(),
            updated_at: g.updated_at || new Date().toISOString(),
            role: roleMap.get(g.id) || "member",
          });
        }
      }
    }
  } catch (err) {
    console.error("Failed to sync groups from server:", err);
  }

  const localGroups = await getLocalGroups(me);
  if (!localGroups.length) return [];

  const allMessages = await getLocalMessages(me);

  const summaries: GroupSummary[] = localGroups.map((g) => {
    const groupMsgs = allMessages.filter(
      (m) => m.group_id === g.id && !isHiddenFor(m, me)
    );
    const last = groupMsgs.length > 0 ? groupMsgs[groupMsgs.length - 1] : null;
    const unread = groupMsgs.filter(
      (m) => m.sender_id !== me && !m.read_at && !m.deleted_at
    ).length;

    return {
      id: g.id,
      name: g.name,
      avatar_url: g.avatar_url,
      created_by: g.created_by,
      role: g.role,
      last,
      unread,
    };
  });

  return summaries.sort((a, b) => {
    const timeA = a.last?.created_at || "1970-01-01";
    const timeB = b.last?.created_at || "1970-01-01";
    return timeB.localeCompare(timeA);
  });
}

export async function createGroup(
  name: string,
  memberUserIds: string[],
  avatarUrl?: string | null
): Promise<string> {
  const groupName = name.trim();
  if (!groupName) throw new Error("Group name is required.");
  if (groupName.length > 100) throw new Error("Group name must be 100 characters or fewer.");
  const me = await myId();
  if (!me) throw new Error("You must be signed in to create a group.");

  await ensureMyE2EEKeys(me);

  // 1. Create the group row in Supabase
  const { data: groupData, error: groupError } = await supabase
    .from("groups")
    .insert({
      name: groupName,
      created_by: me,
      avatar_url: avatarUrl ?? null,
      only_admins_can_send: false,
    } as any)
    .select("id")
    .single();

  if (groupError || !groupData) {
    throw new Error(groupError?.message || "Failed to create group.");
  }

  const groupId = groupData.id;

  // 2. Add creator as admin
  const allMembers = Array.from(new Set([me, ...memberUserIds]));
  const memberRows = allMembers.map((userId) => ({
    group_id: groupId,
    user_id: userId,
    role: userId === me ? "admin" : "member",
    can_send: true,
  }));

  const { error: membersError } = await supabase
    .from("group_members")
    .insert(memberRows as any);

  if (membersError) {
    throw new Error(membersError.message);
  }

  // 3. Save group metadata in local IndexedDB
  await saveLocalGroup(me, {
    id: groupId,
    name: groupName,
    avatar_url: avatarUrl ?? null,
    created_by: me,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    role: "admin",
  });

  return groupId;
}

export async function getGroupDetails(groupId: string): Promise<GroupDetails> {
  const me = await myId();
  if (!me) throw new Error("You must be signed in.");

  const { data: group, error: groupErr } = await supabase
    .from("groups")
    .select("id, name, avatar_url, created_by, created_at, updated_at, only_admins_can_send, only_admins_can_send_media, only_admins_can_send_links, who_can_add_members, invite_code")
    .eq("id", groupId)
    .single();

  if (groupErr || !group) {
    throw new Error(groupErr?.message || "Group not found.");
  }

  const { data: members, error: membersErr } = await supabase
    .from("group_members")
    .select("user_id, role, can_send, can_send_media, can_send_links, joined_at, profiles(id, username, avatar_url, public_key)")
    .eq("group_id", groupId);

  if (membersErr || !members) {
    throw new Error(membersErr?.message || "Unable to load group members.");
  }

  const formattedMembers: GroupMemberWithProfile[] = members.map((m: any) => ({
    user_id: m.user_id,
    role: (m.role as "admin" | "member") || "member",
    can_send: m.can_send !== false,
    can_send_media: m.can_send_media !== false,
    can_send_links: m.can_send_links !== false,
    joined_at: m.joined_at,
    profile: {
      id: m.profiles.id,
      username: m.profiles.username,
      avatar_url: m.profiles.avatar_url,
      public_key: m.profiles.public_key,
    },
  }));

  const myMember = formattedMembers.find((m) => m.user_id === me);
  const myRole: "admin" | "member" = myMember?.role || "member";
  const isOwner = group.created_by === me;
  const isMuted = myMember ? myMember.can_send === false : false;
  const onlyAdmins = Boolean((group as any).only_admins_can_send);
  const onlyAdminsMedia = Boolean((group as any).only_admins_can_send_media);
  const onlyAdminsLinks = Boolean((group as any).only_admins_can_send_links);
  const whoCanAdd = ((group as any).who_can_add_members as "everyone" | "admins") || "admins";

  // Owner can always send. Otherwise must not be muted, and if onlyAdmins is active, must be admin.
  const canSend = isOwner || (!isMuted && (!onlyAdmins || myRole === "admin"));
  const canSendMedia = canSend && (isOwner || ((myMember?.can_send_media !== false) && (!onlyAdminsMedia || myRole === "admin")));
  const canSendLinks = canSend && (isOwner || ((myMember?.can_send_links !== false) && (!onlyAdminsLinks || myRole === "admin")));
  const canInvite = isOwner || myRole === "admin" || whoCanAdd === "everyone";

  return {
    id: group.id,
    name: group.name,
    avatar_url: group.avatar_url,
    created_by: group.created_by,
    created_at: group.created_at,
    updated_at: group.updated_at,
    invite_code: (group as any).invite_code || null,
    who_can_add_members: whoCanAdd,
    only_admins_can_send: onlyAdmins,
    only_admins_can_send_media: onlyAdminsMedia,
    only_admins_can_send_links: onlyAdminsLinks,
    members: formattedMembers,
    myRole,
    isOwner,
    canSend,
    canSendMedia,
    canSendLinks,
    canInvite,
  };
}

// --------------------------------------------------------------------
// OWNER & ADMIN SUPERPOWERS
// --------------------------------------------------------------------

/**
 * Owner only: Promote a member to Admin or demote back to Member
 */
export async function setMemberRole(
  groupId: string,
  targetUserId: string,
  newRole: "admin" | "member"
): Promise<void> {
  const me = await myId();
  if (!me) throw new Error("You must be signed in.");

  const { error } = await supabase
    .from("group_members")
    .update({ role: newRole } as any)
    .eq("group_id", groupId)
    .eq("user_id", targetUserId);

  if (error) throw new Error(error.message);
}

/**
 * Owner or Admin: Mute a member (ban from sending) or restore sending rights
 */
export async function setMemberCanSend(
  groupId: string,
  targetUserId: string,
  canSend: boolean
): Promise<void> {
  const me = await myId();
  if (!me) throw new Error("You must be signed in.");

  const { error } = await supabase
    .from("group_members")
    .update({ can_send: canSend } as any)
    .eq("group_id", groupId)
    .eq("user_id", targetUserId);

  if (error) throw new Error(error.message);
}

/**
 * Owner only: Toggle restriction to allow only admins to send messages
 */
export async function updateGroupAvatar(
  groupId: string,
  avatarUrl: string | null
): Promise<void> {
  const me = await myId();
  if (!me) throw new Error("You must be signed in.");

  const { error } = await supabase
    .from("groups")
    .update({ avatar_url: avatarUrl, updated_at: new Date().toISOString() } as any)
    .eq("id", groupId);

  if (error) throw new Error(error.message);

  const local = await getLocalGroup(me, groupId);
  if (local) {
    await saveLocalGroup(me, {
      ...local,
      avatar_url: avatarUrl,
      updated_at: new Date().toISOString(),
    });
  }
}

export async function getGroupInviteLink(groupId: string): Promise<string> {
  const me = await myId();
  if (!me) throw new Error("You must be signed in.");

  const { data: group, error } = await supabase
    .from("groups")
    .select("invite_code")
    .eq("id", groupId)
    .single();

  if (error || !group) throw new Error(error?.message || "Group not found.");

  let code = (group as any).invite_code;
  if (!code) {
    code = Math.random().toString(36).substring(2, 10) + Math.random().toString(36).substring(2, 6);
    await supabase.from("groups").update({ invite_code: code } as any).eq("id", groupId);
  }

  const origin = typeof window !== "undefined" ? window.location.origin : "https://purpose.livingfellowship2026.com";
  return `${origin}/home?join=${code}`;
}

export async function resetGroupInviteCode(groupId: string): Promise<string> {
  const me = await myId();
  if (!me) throw new Error("You must be signed in.");

  const newCode = Math.random().toString(36).substring(2, 10) + Math.random().toString(36).substring(2, 6);
  const { error } = await supabase
    .from("groups")
    .update({ invite_code: newCode, updated_at: new Date().toISOString() } as any)
    .eq("id", groupId);

  if (error) throw new Error(error.message);

  const origin = typeof window !== "undefined" ? window.location.origin : "https://purpose.livingfellowship2026.com";
  return `${origin}/home?join=${newCode}`;
}

export interface GroupInvitePreview {
  found: boolean;
  id?: string;
  name?: string;
  avatar_url?: string | null;
  member_count?: number;
  already_member?: boolean;
  who_can_add_members?: string;
}

export async function getGroupByInviteCode(code: string): Promise<GroupInvitePreview> {
  const cleanCode = code.trim();
  if (!cleanCode) return { found: false };

  try {
    const { data, error } = await (supabase.rpc as any)("get_group_preview_by_invite", {
      p_code: cleanCode,
    });

    if (!error && data) {
      return data as GroupInvitePreview;
    }
  } catch {}

  // Fallback direct query if RPC is not deployed yet
  const { data: grp } = await supabase
    .from("groups")
    .select("id, name, avatar_url, who_can_add_members")
    .eq("invite_code" as any, cleanCode)
    .maybeSingle();

  if (!grp) return { found: false };
  return {
    found: true,
    id: grp.id,
    name: grp.name,
    avatar_url: grp.avatar_url,
    member_count: 1,
    already_member: false,
    who_can_add_members: (grp as any).who_can_add_members || "admins",
  };
}

export async function joinGroupByInviteCode(code: string): Promise<string> {
  const cleanCode = code.trim();
  if (!cleanCode) throw new Error("Invite code is required.");

  const me = await myId();
  if (!me) throw new Error("You must be signed in to join a group.");

  await ensureMyE2EEKeys(me);

  try {
    const { data, error } = await (supabase.rpc as any)("join_group_by_invite", {
      p_code: cleanCode,
    });

    if (!error && data) {
      const result = data as any;
      if (result.group_id) {
        const groupId = result.group_id;
        const { data: groupData } = await supabase
          .from("groups")
          .select("id, name, avatar_url, created_by, created_at, updated_at")
          .eq("id", groupId)
          .single();

        if (groupData) {
          await saveLocalGroup(me, {
            id: groupData.id,
            name: groupData.name,
            avatar_url: groupData.avatar_url,
            created_by: groupData.created_by,
            created_at: groupData.created_at || new Date().toISOString(),
            updated_at: groupData.updated_at || new Date().toISOString(),
            role: "member",
          });
        }
        return groupId;
      }
    }
  } catch {}

  // Fallback if RPC not yet run: manual insert
  const { data: grp, error: grpErr } = await supabase
    .from("groups")
    .select("id, name, avatar_url, created_by, created_at, updated_at, who_can_add_members")
    .eq("invite_code" as any, cleanCode)
    .single();

  if (grpErr || !grp) throw new Error("Invalid invite code.");

  const { error: insErr } = await supabase
    .from("group_members")
    .insert({
      group_id: grp.id,
      user_id: me,
      role: "member",
      can_send: true,
      can_send_media: true,
      can_send_links: true,
    } as any);

  if (insErr && !insErr.message.includes("duplicate")) {
    throw new Error(insErr.message);
  }

  await saveLocalGroup(me, {
    id: grp.id,
    name: grp.name,
    avatar_url: grp.avatar_url,
    created_by: grp.created_by,
    created_at: grp.created_at || new Date().toISOString(),
    updated_at: grp.updated_at || new Date().toISOString(),
    role: "member",
  });

  return grp.id;
}

export async function setGroupPermissions(
  groupId: string,
  permissions: {
    who_can_add_members?: "everyone" | "admins";
    only_admins_can_send_media?: boolean;
    only_admins_can_send_links?: boolean;
    only_admins_can_send?: boolean;
  }
): Promise<void> {
  const me = await myId();
  if (!me) throw new Error("You must be signed in.");

  const updatePayload: any = { updated_at: new Date().toISOString() };
  if (permissions.who_can_add_members !== undefined) {
    updatePayload.who_can_add_members = permissions.who_can_add_members;
  }
  if (permissions.only_admins_can_send_media !== undefined) {
    updatePayload.only_admins_can_send_media = permissions.only_admins_can_send_media;
  }
  if (permissions.only_admins_can_send_links !== undefined) {
    updatePayload.only_admins_can_send_links = permissions.only_admins_can_send_links;
  }
  if (permissions.only_admins_can_send !== undefined) {
    updatePayload.only_admins_can_send = permissions.only_admins_can_send;
  }

  const { error } = await supabase
    .from("groups")
    .update(updatePayload)
    .eq("id", groupId);

  if (error) throw new Error(error.message);
}

export async function setMemberMediaPermission(
  groupId: string,
  targetUserId: string,
  canSendMedia: boolean
): Promise<void> {
  const me = await myId();
  if (!me) throw new Error("You must be signed in.");

  const { error } = await supabase
    .from("group_members")
    .update({ can_send_media: canSendMedia } as any)
    .eq("group_id", groupId)
    .eq("user_id", targetUserId);

  if (error) throw new Error(error.message);
}

export async function setMemberLinksPermission(
  groupId: string,
  targetUserId: string,
  canSendLinks: boolean
): Promise<void> {
  const me = await myId();
  if (!me) throw new Error("You must be signed in.");

  const { error } = await supabase
    .from("group_members")
    .update({ can_send_links: canSendLinks } as any)
    .eq("group_id", groupId)
    .eq("user_id", targetUserId);

  if (error) throw new Error(error.message);
}

export async function setGroupOnlyAdminsCanSend(
  groupId: string,
  onlyAdmins: boolean
): Promise<void> {
  const me = await myId();
  if (!me) throw new Error("You must be signed in.");

  const { error } = await supabase
    .from("groups")
    .update({ only_admins_can_send: onlyAdmins } as any)
    .eq("id", groupId);

  if (error) throw new Error(error.message);
}

/**
 * Owner or Admin: Kick a member from the group
 */
export async function kickGroupMember(
  groupId: string,
  targetUserId: string
): Promise<void> {
  const me = await myId();
  if (!me) throw new Error("You must be signed in.");

  const { error } = await supabase
    .from("group_members")
    .delete()
    .eq("group_id", groupId)
    .eq("user_id", targetUserId);

  if (error) throw new Error(error.message);
}

/**
 * Delete a group message: permitted for Sender, Group Admins, and Group Owner.
 * Propagates delete tombstone to all members via ephemeral relay.
 */
export async function deleteGroupMessage(
  groupId: string,
  message: Message
): Promise<void> {
  const me = await myId();
  if (!me) throw new Error("You must be signed in.");

  const details = await getGroupDetails(groupId);
  const isMine = message.sender_id === me;
  const isAdminOrOwner = details.isOwner || details.myRole === "admin";

  if (!isMine && !isAdminOrOwner) {
    throw new Error("Only the message sender or group administrators can delete this message.");
  }

  // 1. Mark deleted locally
  await updateLocalMessageStatus(me, message.id, {
    body: "",
    deleted_at: new Date().toISOString(),
    attachment_url: null,
    attachment_type: null,
    attachment_name: null,
    attachment_key: null,
    attachment_iv: null,
  });

  // 2. Broadcast delete control item to all other group members
  const otherMembers = details.members.filter((m) => m.user_id !== me);
  for (const m of otherMembers) {
    await saveRelayOutbox({
      id: crypto.randomUUID(),
      sender_id: me,
      recipient_id: m.user_id,
      group_id: groupId,
      body: "",
      relay_kind: "delete",
      target_id: message.id,
      created_at: new Date().toISOString(),
    });
  }

  void syncRelay(me).catch(() => {});
}

// --------------------------------------------------------------------
// SEND GROUP MESSAGE (E2EE PAIRWISE BROADCAST)
// --------------------------------------------------------------------

export async function sendGroupMessage(
  groupId: string,
  body: string,
  replyTo: string | null = null,
  att: Attachment | null = null,
  options?: { forward_locked?: boolean; forwarded?: boolean }
): Promise<Message> {
  const text = body.trim();
  if (!text && !att) throw new Error("Message is empty.");
  if (text.length > MESSAGE_MAX) throw new Error(`Message is too long (max ${MESSAGE_MAX}).`);

  const me = await myId();
  if (!me) throw new Error("You must be signed in.");

  await ensureMyE2EEKeys(me);

  // 1. Fetch group details & verify permissions
  const details = await getGroupDetails(groupId);
  if (!details.canSend) {
    if (details.only_admins_can_send && details.myRole !== "admin" && !details.isOwner) {
      throw new Error("Only administrators are permitted to send messages in this group.");
    }
    throw new Error("You have been restricted from sending messages in this group.");
  }

  if (att && !details.canSendMedia) {
    throw new Error("You do not have permission to send media or files in this group.");
  }

  const linkRegex = /(https?:\/\/[^\s]+|www\.[^\s]+|[a-zA-Z0-9-]+\.(com|org|net|io|co|app|dev|fr|tech|xyz)[\/\w\-._~:?#[\]@!$&'()*+,;=]*)/i;
  if (linkRegex.test(text) && !details.canSendLinks) {
    throw new Error("You do not have permission to send links in this group.");
  }

  const messageId = crypto.randomUUID();
  const createdAt = new Date().toISOString();

  // 2. Save local copy immediately in IndexedDB (keyed under groupId)
  const localMessage: LocalMessage = {
    id: messageId,
    sender_id: me,
    recipient_id: me,
    group_id: groupId,
    body: text,
    created_at: createdAt,
    read_at: null,
    edited_at: null,
    deleted_at: null,
    recipient_hidden: false,
    reply_to_id: replyTo,
    attachment_url: att?.url ?? null,
    attachment_type: att?.type ?? null,
    attachment_name: att?.name ?? null,
    attachment_key: att?.key ?? null,
    attachment_iv: att?.iv ?? null,
    local_status: "queued",
    forward_locked: options?.forward_locked ?? false,
    forwarded: options?.forwarded ?? false,
  };

  await saveLocalMessage(me, localMessage);

  // 3. Pairwise E2EE broadcast:
  // Tolerance check: if a member does NOT have public_key, skip them without blocking the group!
  const otherMembers = details.members.filter((m) => m.user_id !== me);
  const readyMembers = otherMembers.filter((m) => Boolean(m.profile.public_key));

  const payloadData: EncryptedPayload = {
    text,
    attachment: att
      ? {
          url: att.url,
          type: att.type,
          name: att.name,
          key: att.key ?? null,
          iv: att.iv ?? null,
        }
      : null,
    reply_to_id: replyTo,
    message_id: messageId,
    group_id: groupId,
    forward_locked: options?.forward_locked ?? false,
    forwarded: options?.forwarded ?? false,
  };

  for (const m of readyMembers) {
    try {
      const recipientKey = m.profile.public_key!;
      const encryptedWire = await encryptE2EE(recipientKey, payloadData);

      const item: RelayOutboxItem = {
        id: crypto.randomUUID(),
        sender_id: me,
        recipient_id: m.user_id,
        group_id: groupId,
        body: encryptedWire,
        created_at: createdAt,
        relay_kind: "message",
        target_id: messageId,
        reply_to_id: null,
        attachment_url: null,
        attachment_type: null,
        attachment_name: null,
      };

      await saveRelayOutbox(item);
    } catch (err) {
      console.error(`Failed to encrypt for member ${m.profile.username}:`, err);
    }
  }

  await updateLocalMessageStatus(me, messageId, { local_status: "sent" });
  void syncRelay(me).catch(() => {});
  return localMessage;
}

export async function leaveGroup(groupId: string): Promise<void> {
  const me = await myId();
  if (!me) throw new Error("You must be signed in.");

  const { error } = await supabase
    .from("group_members")
    .delete()
    .eq("group_id", groupId)
    .eq("user_id", me);

  if (error) throw new Error(error.message);
  await deleteLocalGroup(me, groupId);
}
export async function toggleMessageLock(messageId: string): Promise<boolean> {
  const me = await myId();
  if (!me) throw new Error("You must be signed in.");
  const allMessages = await getLocalMessages(me);
  const message = allMessages.find((m) => m.id === messageId);
  if (!message) throw new Error("Message not found.");
  if (message.sender_id !== me) {
    throw new Error("Only the original sender can lock or unlock message forwarding.");
  }

  const nextState = !message.forward_locked;
  await updateLocalMessageStatus(me, messageId, { forward_locked: nextState });

  // Relay the lock status change to the recipient or group members
  const lockBody = `PURPOSE_LOCK:${nextState ? "true" : "false"}`;
  if (message.group_id) {
    try {
      const details = await getGroupDetails(message.group_id);
      const otherMembers = details.members.filter((m) => m.user_id !== me);
      for (const m of otherMembers) {
        // Send as edit with PURPOSE_LOCK prefix so existing Supabase RLS accepts it without requiring policy edits
        await enqueueControl(me, m.user_id, "edit", messageId, lockBody, message.group_id);
      }
    } catch (err) {
      console.warn("Failed to notify group members of lock status:", err);
    }
  } else if (message.recipient_id && message.recipient_id !== me) {
    await enqueueControl(me, message.recipient_id, "edit", messageId, lockBody, null);
  }

  void syncRelay(me).catch(() => {});
  return nextState;
}

export async function forwardMessage(
  me: string,
  destinations: { type: "user" | "group"; id: string }[],
  message: Message
): Promise<void> {
  if (message.forward_locked && message.sender_id !== me) {
    throw new Error("This message is locked by the sender and cannot be forwarded.");
  }

  const att: Attachment | null = message.attachment_url && message.attachment_type
    ? {
        url: message.attachment_url,
        type: message.attachment_type,
        name: message.attachment_name || "attachment",
        key: message.attachment_key ?? null,
        iv: message.attachment_iv ?? null,
      }
    : null;

  for (const dest of destinations) {
    if (dest.type === "user") {
      await sendMessage(me, dest.id, message.body, null, att, { forwarded: true });
    } else if (dest.type === "group") {
      await sendGroupMessage(dest.id, message.body, null, att, { forwarded: true });
    }
  }
}