import type * as React from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import {
  ArrowLeft,
  Camera,
  Mic,
  Square,
  Check,
  FileText,
  Loader2,
  Paperclip,
  Copy,
  CornerUpLeft,
  Lock,
  Unlock,
  Forward,
  MoreVertical,
  Pencil,
  SendHorizontal,
  Trash2,
  X,
  Bold,
  Italic,
  Strikethrough,
  Code as CodeIcon,
} from "lucide-react";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  MESSAGE_MAX,
  dateLabel,
  deleteMessage,
  editMessage,
  getProfile,
  loadThread,
  markRead,
  myId,
  sendMessage,
  toggleMessageLock,
  type Attachment,
  type Message,
  type PublicProfile,
} from "@/lib/chat";
import { cn } from "@/lib/utils";
import { uploadMedia, validateFile, optimizeImageForMobile, type FileKind } from "@/lib/media";
import {
  encryptAttachment,
  downloadAndDecryptMedia,
  getCachedDecryptedMedia,
  cacheDecryptedMedia,
} from "@/lib/crypto";
import { PhotoEditorModal } from "@/components/purpose/PhotoEditorModal";
import { ForwardModal } from "@/components/purpose/ForwardModal";
import { TwoFactorBadge } from "@/components/purpose/TwoFactorBadge";
import { useBackground } from "@/components/purpose/AppShell";
import { isDarkBackground } from "@/lib/purpose";

export const Route = createFileRoute("/_authenticated/chat/$userId")({
  head: () => ({
    meta: [
      { title: "Chat — Purpose" },
      { name: "description", content: "End-to-end encrypted private messaging." },
      { property: "og:title", content: "Chat — Purpose" },
      { property: "og:description", content: "End-to-end encrypted private messaging." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ChatPage,
});

function time(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function FormattedMessage({ text, isMine }: { text: string; isMine?: boolean }) {
  if (!text) return null;
  const pattern = /(```[\s\S]+?```|`[^`\n]+`|\*\*[^\s*](?:[\s\S]*?[^\s*])?\*\*|\*[^\s*](?:[^*]*?[^\s*])?\*|__\S(?:[\s\S]*?\S)?__|_[^\s_](?:[^_]*?[^\s_])?_|~~[^\s~](?:[\s\S]*?[^\s~])?~~|~[^\s~](?:[^~]*?[^\s~])?~)/g;
  const parts: (string | React.JSX.Element)[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${match.index}-${token.length}`;

    if (token.startsWith("```") && token.endsWith("```") && token.length >= 6) {
      const code = token.slice(3, -3).replace(/^\n/, "");
      parts.push(
        <pre
          key={key}
          className={cn(
            "my-1 overflow-x-auto rounded-lg p-2 font-mono text-xs",
            isMine ? "bg-black/25 text-white" : "bg-black/10 dark:bg-white/10"
          )}
        >
          <code>{code}</code>
        </pre>
      );
    } else if (token.startsWith("`") && token.endsWith("`") && token.length >= 2) {
      parts.push(
        <code
          key={key}
          className={cn(
            "rounded px-1 py-0.5 font-mono text-[13px]",
            isMine ? "bg-black/25 text-white" : "bg-black/10 dark:bg-white/10"
          )}
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("**") && token.endsWith("**") && token.length >= 4) {
      parts.push(
        <strong key={key} className={cn("font-bold tracking-tight", !isMine && "text-foreground")}>
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith("*") && token.endsWith("*") && token.length >= 2) {
      parts.push(
        <strong key={key} className={cn("font-bold tracking-tight", !isMine && "text-foreground")}>
          {token.slice(1, -1)}
        </strong>
      );
    } else if (token.startsWith("__") && token.endsWith("__") && token.length >= 4) {
      parts.push(
        <strong key={key} className={cn("font-bold tracking-tight", !isMine && "text-foreground")}>
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith("_") && token.endsWith("_") && token.length >= 2) {
      parts.push(
        <em key={key} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith("~~") && token.endsWith("~~") && token.length >= 4) {
      parts.push(
        <s key={key} className="line-through opacity-80">
          {token.slice(2, -2)}
        </s>
      );
    } else if (token.startsWith("~") && token.endsWith("~") && token.length >= 2) {
      parts.push(
        <s key={key} className="line-through opacity-80">
          {token.slice(1, -1)}
        </s>
      );
    } else {
      parts.push(token);
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return (
    <span>
      {parts.map((p, idx) => (
        <Fragment key={idx}>{p}</Fragment>
      ))}
    </span>
  );
}

function Ticks({ sending, read }: { sending: boolean; read: boolean }) {
  if (sending) return <Check className="h-3.5 w-3.5 text-destructive" aria-label="Sending" />;
  const color = read ? "text-online" : "text-primary-foreground";
  return (
    <span className="inline-flex items-center" aria-label={read ? "Read" : "Delivered"}>
      <Check className={cn("h-3.5 w-3.5", color)} />
      <Check className={cn("-ml-2.5 h-3.5 w-3.5", color)} />
    </span>
  );
}

function DecryptedAttachment({
  url,
  type,
  name,
  encKey,
  iv,
  mine,
}: {
  url: string;
  type: "image" | "video" | "pdf" | "audio";
  name: string | null;
  encKey?: string | null;
  iv?: string | null;
  mine: boolean;
}) {
  const [blobUrl, setBlobUrl] = useState<string | null>(() => {
    if (!encKey || !iv) return url;
    return getCachedDecryptedMedia(url) ?? null;
  });
  const [loading, setLoading] = useState<boolean>(() => {
    if (!encKey || !iv) return false;
    return !getCachedDecryptedMedia(url);
  });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!encKey || !iv) {
      setBlobUrl(url);
      setLoading(false);
      return;
    }
    const cached = getCachedDecryptedMedia(url);
    if (cached) {
      setBlobUrl(cached);
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    setError(null);

    const mime =
      type === "image"
        ? "image/jpeg"
        : type === "video"
        ? "video/mp4"
        : type === "audio"
        ? "audio/webm"
        : "application/pdf";

    downloadAndDecryptMedia(url, encKey, iv, mime)
      .then((decryptedUrl) => {
        if (active) {
          setBlobUrl(decryptedUrl);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (active) {
          console.error("Failed to decrypt attachment:", err);
          setError("Failed to decrypt media");
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [url, encKey, iv, type]);

  if (loading) {
    return (
      <div className="flex h-24 w-40 items-center justify-center rounded-xl bg-black/10">
        <Loader2 className="h-5 w-5 animate-spin opacity-60" />
      </div>
    );
  }

  if (error || !blobUrl) {
    return (
      <div className="flex items-center gap-2 rounded-xl bg-destructive/15 px-3 py-2 text-xs text-destructive">
        <Lock className="h-4 w-4" />
        <span>{error ?? "Encrypted media unavailable"}</span>
      </div>
    );
  }

  return (
    <span className="mb-1 block">
      {type === "image" && (
        <a href={blobUrl} target="_blank" rel="noreferrer">
          <img
            src={blobUrl}
            alt={name ?? "Image"}
            className="max-h-72 rounded-xl object-cover"
            loading="lazy"
          />
        </a>
      )}
      {type === "video" && (
        <video src={blobUrl} controls preload="metadata" className="max-h-72 rounded-xl" />
      )}
      {type === "audio" && (
        <audio src={blobUrl} controls preload="metadata" className="w-64 max-w-full" />
      )}
      {type === "pdf" && (
        <a
          href={blobUrl}
          target="_blank"
          download={name ?? "Document.pdf"}
          rel="noreferrer"
          className={cn(
            "flex items-center gap-2 rounded-xl px-3 py-2",
            mine ? "bg-primary-foreground/10" : "bg-secondary"
          )}
        >
          <FileText className="h-6 w-6 shrink-0" />
          <span className="truncate text-sm font-medium">{name ?? "Document.pdf"}</span>
        </a>
      )}
    </span>
  );
}

function ChatPage() {
  const { userId } = Route.useParams();
  const [bg] = useBackground();
  const darkWall = isDarkBackground(bg);
  const [partner, setPartner] = useState<PublicProfile | null>(null);
  const [msgs, setMsgs] = useState<Message[]>([]);
  const [pending, setPending] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [me, setMe] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [staged, setStaged] = useState<{ file: File; kind: FileKind } | null>(null);
  const [photoToEdit, setPhotoToEdit] = useState<File | null>(null);
  const [isPhotoEditorOpen, setIsPhotoEditorOpen] = useState(false);

  const stagedPreviewUrl = useMemo(() => {
    if (staged?.kind === "image") {
      return URL.createObjectURL(staged.file);
    }
    return null;
  }, [staged]);

  useEffect(() => {
    return () => {
      if (stagedPreviewUrl) URL.revokeObjectURL(stagedPreviewUrl);
    };
  }, [stagedPreviewUrl]);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [forwardingMessage, setForwardingMessage] = useState<Message | null>(null);
  const [lockForNextMessage, setLockForNextMessage] = useState(false);
  const [menuOpenForMessageId, setMenuOpenForMessageId] = useState<string | null>(null);
  const pressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleBubblePointerDown = (msgId: string) => {
    if (pressTimerRef.current) clearTimeout(pressTimerRef.current);
    pressTimerRef.current = setTimeout(() => {
      if (typeof navigator !== "undefined" && "vibrate" in navigator) {
        try { navigator.vibrate?.(40); } catch {}
      }
      setMenuOpenForMessageId(msgId);
    }, 450);
  };

  const handleBubblePointerUp = () => {
    if (pressTimerRef.current) {
      clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
  };

  const handleToggleLock = async (msg: Message) => {
    try {
      const locked = await toggleMessageLock(msg.id);
      toast.success(locked ? "Forwarding locked for this message" : "Forwarding unlocked");
      setMsgs((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, forward_locked: locked } : m))
      );
    } catch (err: any) {
      toast.error(err?.message || "Failed to update lock status");
    }
  };
  const [editing, setEditing] = useState<Message | null>(null);
  const [recording, setRecording] = useState(false);
  const [recSecs, setRecSecs] = useState(0);
  const [isPartnerTyping, setIsPartnerTyping] = useState(false);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const localTypingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isCurrentlyTypingRef = useRef(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const cancelRecRef = useRef(false);

  useEffect(() => {
    void myId().then(setMe);
    void getProfile(userId).then(setPartner);
  }, [userId]);

  useEffect(() => {
    if (!me || !userId) return;

    const pairId = [me, userId].sort().join(":");
    const channel = supabase.channel(`presence-${pairId}`, {
      config: { broadcast: { self: false } },
    });

    typingChannelRef.current = channel;

    channel
      .on("broadcast", { event: "typing" }, ({ payload }) => {
        if (payload?.userId === userId) {
          setIsPartnerTyping(Boolean(payload.isTyping));
          if (payload.isTyping) {
            if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
            typingTimerRef.current = setTimeout(() => {
              setIsPartnerTyping(false);
            }, 4000);
          }
        }
      })
      .subscribe();

    return () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      if (localTypingTimeoutRef.current) clearTimeout(localTypingTimeoutRef.current);
      void supabase.removeChannel(channel);
      typingChannelRef.current = null;
    };
  }, [me, userId]);

  function broadcastTyping(isTyping: boolean) {
    if (!typingChannelRef.current || !me) return;
    if (isCurrentlyTypingRef.current === isTyping) return;
    isCurrentlyTypingRef.current = isTyping;
    try {
      void typingChannelRef.current.send({
        type: "broadcast",
        event: "typing",
        payload: { userId: me, isTyping },
      });
    } catch (err) {
      console.warn("Failed to broadcast typing:", err);
    }
  }

  function handleTextChange(val: string) {
    setText(val);
    if (!me || !userId) return;

    if (val.trim().length > 0) {
      broadcastTyping(true);
      if (localTypingTimeoutRef.current) clearTimeout(localTypingTimeoutRef.current);
      localTypingTimeoutRef.current = setTimeout(() => {
        broadcastTyping(false);
      }, 2500);
    } else {
      broadcastTyping(false);
      if (localTypingTimeoutRef.current) clearTimeout(localTypingTimeoutRef.current);
    }
  }

  useEffect(() => {
    if (!me) return;
    const load = () => {
      void loadThread(me, userId).then((list) => {
        setMsgs(list.filter((m) => !m.deleted_at));
        setPending((prev) => prev.filter((p) => !list.some((real) => real.id === p.id)));
      });
    };
    load();
    window.addEventListener("purpose-vault-change", load);
    return () => window.removeEventListener("purpose-vault-change", load);
  }, [me, userId]);

  useEffect(() => {
    if (me) void markRead(me, userId);
  }, [me, userId, msgs.length]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgs.length, pending.length]);

  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => setRecSecs((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [recording]);

  async function stageFile(file: File) {
    try {
      const kind = await validateFile(file);
      if (kind === "image") {
        const safeImage = await optimizeImageForMobile(file);
        setPhotoToEdit(safeImage);
        setIsPhotoEditorOpen(true);
      } else {
        setStaged({ file, kind });
        toast.success(`${kind === "video" ? "Video" : kind === "audio" ? "Audio" : "Document"} ready to send!`);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unsupported file.");
    }
  }

  async function startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const types = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];
      const mime = types.find((t) => MediaRecorder.isTypeSupported(t)) || "";
      const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      const chunks: Blob[] = [];
      cancelRecRef.current = false;
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (cancelRecRef.current) return;
        const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
        const ext = blob.type.includes("ogg") ? "ogg" : blob.type.includes("mp4") ? "m4a" : "webm";
        const file = new File([blob], `voice-${Date.now()}.${ext}`, { type: blob.type });
        void stageFile(file);
      };
      recRef.current = rec;
      rec.start();
      setRecSecs(0);
      setRecording(true);
    } catch {
      toast.error("Microphone access denied or unavailable.");
    }
  }

  function stopRecording(cancel = false) {
    cancelRecRef.current = cancel;
    if (recRef.current && recRef.current.state !== "inactive") {
      recRef.current.stop();
    }
    setRecording(false);
  }

  function applyFormat(wrapper: string) {
    const el = taRef.current;
    if (!el) {
      setText((t) => `${t}${wrapper}${wrapper}`);
      return;
    }
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    const selected = text.slice(start, end);
    const replacement = selected ? `${wrapper}${selected}${wrapper}` : `${wrapper}${wrapper}`;
    const nextText = text.slice(0, start) + replacement + text.slice(end);
    setText(nextText);
    setTimeout(() => {
      el.focus();
      const cursor = selected ? start + replacement.length : start + wrapper.length;
      el.setSelectionRange(cursor, cursor);
    }, 0);
  }

  async function send() {
    if ((!text.trim() && !staged) || sending || !me) return;
    setSending(true);
    setErr(null);
    broadcastTyping(false);
    if (localTypingTimeoutRef.current) clearTimeout(localTypingTimeoutRef.current);

    let att: Attachment | null = null;
    if (staged) {
      setUploading(true);
      try {
        const { encryptedFile, key, iv } = await encryptAttachment(staged.file);
        const up = await uploadMedia(encryptedFile, "media");
        att = {
          url: up,
          type: staged.kind,
          name: staged.file.name,
          key,
          iv,
        };
        cacheDecryptedMedia(up, URL.createObjectURL(staged.file));
      } catch (e) {
        setUploading(false);
        setSending(false);
        setErr(e instanceof Error ? e.message : "Upload failed");
        return;
      }
      setUploading(false);
    }

    const currentText = text.trim();
    const tempId = `pending-${Date.now()}`;
    const currentLock = lockForNextMessage;
    const optimistic: Message = {
      id: tempId,
      sender_id: me,
      recipient_id: userId,
      body: currentText,
      reply_to_id: replyTo?.id ?? null,
      attachment_url: att?.url ?? null,
      attachment_type: att?.type ?? null,
      attachment_name: att?.name ?? null,
      attachment_key: att?.key ?? null,
      attachment_iv: att?.iv ?? null,
      created_at: new Date().toISOString(),
      read_at: null,
      edited_at: null,
      deleted_at: null,
      recipient_hidden: false,
      forward_locked: currentLock,
    };

    setPending((p) => [...p, optimistic]);
    setText("");
    setStaged(null);
    const activeReply = replyTo;
    setReplyTo(null);

    try {
      const real = await sendMessage(me, userId, currentText, activeReply?.id ?? null, att, { forward_locked: currentLock });
      setLockForNextMessage(false);
      setPending((p) => p.filter((x) => x.id !== tempId));
      setMsgs((m) => (m.some((x) => x.id === real.id) ? m : [...m, real]));
    } catch (e) {
      setPending((p) => p.filter((x) => x.id !== tempId));
      setText(currentText);
      setErr(e instanceof Error ? e.message : "Failed to send");
    } finally {
      setSending(false);
    }
  }

  async function onSaveEdit() {
    if (!editing || !text.trim()) return;
    const newBody = text.trim();
    try {
      const updated = await editMessage(editing.id, newBody);
      setMsgs((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      setEditing(null);
      setText("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not edit.");
    }
  }

  async function onDelete(m: Message) {
    if (!me) return;
    try {
      await deleteMessage(m, me);
      // Remove completely from view and pending: no residue, no "Message deleted" placeholder
      setMsgs((prev) => prev.filter((x) => x.id !== m.id));
      setPending((prev) => prev.filter((x) => x.id !== m.id));
      if (editing?.id === m.id) {
        setEditing(null);
        setText("");
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not delete.");
    }
  }

  const name = partner?.username ?? "Chat";
  const display = [...msgs, ...pending].filter((m) => !m.deleted_at);

  return (
    <div
      className={cn(
        "relative flex h-[100dvh] flex-col overflow-hidden text-foreground",
        darkWall && "dark text-foreground"
      )}
      style={{ backgroundColor: bg }}
    >
      {/* Mathematical Guilloche Security Watermark */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 flex items-center justify-center overflow-hidden opacity-[0.035] dark:opacity-[0.06] select-none text-foreground pointer-events-none"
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

      <header
        className={cn(
          "relative z-10 sticky top-0 z-20 flex items-center justify-between border-b px-4 py-3 backdrop-blur-xl shadow-xs transition-colors",
          darkWall ? "border-white/10 bg-black/55 text-white" : "border-border/50 bg-background/80 text-foreground"
        )}
      >
        <div className="flex items-center gap-3">
          <Link
            to="/home"
            className={cn(
              "flex h-9 w-9 items-center justify-center rounded-full transition",
              darkWall ? "hover:bg-white/10" : "hover:bg-muted"
            )}
            aria-label="Back to chats"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div className="flex items-center gap-2.5">
            <div className="relative shrink-0">
            {partner?.avatar_url ? (
              <img src={partner.avatar_url} alt={name} className="h-9 w-9 rounded-full object-cover ring-1.5 ring-primary/30 shadow-xs" />
            ) : (
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground text-sm ring-1.5 ring-primary/30 shadow-xs">
                {name.slice(0, 1).toUpperCase()}
              </div>
            )}
            {partner && <TwoFactorBadge userId={partner.id} />}
            </div>
            <div>
              <p className="font-semibold text-sm leading-tight">{name}</p>
              {isPartnerTyping ? (
                <p className="flex items-center gap-1.5 text-[11px] font-medium text-online animate-pulse">
                  <span className="flex space-x-0.5">
                    <span className="h-1 w-1 rounded-full bg-online animate-bounce [animation-delay:-0.3s]" />
                    <span className="h-1 w-1 rounded-full bg-online animate-bounce [animation-delay:-0.15s]" />
                    <span className="h-1 w-1 rounded-full bg-online animate-bounce" />
                  </span>
                  typing...
                </p>
              ) : (
                <p className="flex items-center gap-1 text-[11px] opacity-75">
                  <Lock className="h-3 w-3 text-online" /> End-to-end encrypted
                </p>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className="relative z-10 flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {display.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center text-muted-foreground text-sm">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Lock className="h-6 w-6" />
            </div>
            <p className="font-medium text-foreground">No messages yet</p>
            <p className="text-xs">Messages and attachments are end-to-end encrypted before leaving this device.</p>
          </div>
        ) : (
          display.map((m, i) => {
            const mine = m.sender_id === me;
            const isPending = m.id.startsWith("pending-");
            const awaitingDelivery = isPending || m.local_status === "queued" || m.local_status === "sent";
            const prev = display[i - 1];
            const showDate = !prev || dateLabel(prev.created_at) !== dateLabel(m.created_at);

            return (
              <Fragment key={m.id}>
                {showDate && (
                  <div className="my-3 flex justify-center">
                    <span
                      className={cn(
                        "rounded-full px-3 py-1 font-medium text-[11px] shadow-xs backdrop-blur-md border uppercase tracking-wider",
                        darkWall ? "border-white/10 bg-black/40 text-white/90" : "border-border/50 bg-background/80 text-muted-foreground"
                      )}
                    >
                      {dateLabel(m.created_at)}
                    </span>
                  </div>
                )}
                <div className={cn("group flex items-end gap-1.5", mine ? "justify-end" : "justify-start")}>
                  {!mine && (
                    <div className="h-7 w-7 rounded-full bg-primary/20 flex items-center justify-center text-[10px] font-bold text-primary shrink-0 self-end mb-1 overflow-hidden ring-1 ring-border shadow-xs">
                      {partner?.avatar_url ? (
                        <img
                          src={partner.avatar_url}
                          alt={name}
                          className="h-full w-full rounded-full object-cover"
                        />
                      ) : (
                        name.slice(0, 1).toUpperCase()
                      )}
                    </div>
                  )}
                  <div
                    onPointerDown={() => handleBubblePointerDown(m.id)}
                    onPointerUp={handleBubblePointerUp}
                    onPointerCancel={handleBubblePointerUp}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setMenuOpenForMessageId(m.id);
                    }}
                    className={cn(
                      "relative max-w-[80%] rounded-2xl px-4 py-2.5 text-[14.5px] leading-relaxed shadow-sm break-words transition-all cursor-pointer select-text",
                      mine
                        ? "rounded-br-xs bg-gradient-to-br from-primary via-primary to-primary/90 text-primary-foreground shadow-md shadow-primary/20 border border-primary-foreground/15"
                        : "rounded-tl-xs bg-card/90 backdrop-blur-md text-card-foreground border border-border/60 shadow-xs dark:bg-zinc-900/85 dark:border-white/10"
                    )}
                  >
                    {m.forwarded && (
                      <div className={cn("flex items-center gap-1 text-[11px] mb-1.5 italic font-medium opacity-85", mine ? "text-primary-foreground" : "text-muted-foreground")}>
                        <Forward className="h-3 w-3 inline" />
                        <span>Forwarded</span>
                      </div>
                    )}

                    {m.reply_to_id && (() => {
                      const parent = display.find((x) => x.id === m.reply_to_id);
                      return (
                        <div
                          className={cn(
                            "mb-2 rounded-xl border-l-3 px-3 py-1.5 text-xs backdrop-blur-xs",
                            mine
                              ? "border-primary-foreground/75 bg-black/20 text-primary-foreground"
                              : "border-primary bg-primary/10 text-card-foreground"
                          )}
                        >
                          <p className="font-semibold text-[11px]">
                            {parent?.sender_id === me ? "You" : partner?.username ?? "Partner"}
                          </p>
                          <p className="truncate opacity-80">{parent ? parent.body || "Attachment" : "Replying to message"}</p>
                        </div>
                      );
                    })()}

                    {m.attachment_url && (
                      <DecryptedAttachment
                        url={m.attachment_url}
                        type={m.attachment_type ?? "image"}
                        name={m.attachment_name}
                        encKey={m.attachment_key}
                        iv={m.attachment_iv}
                        mine={mine}
                      />
                    )}

                    <FormattedMessage text={m.body} isMine={mine} />
                    {m.edited_at && <span className="ml-1 text-[10px] opacity-70">(edited)</span>}
                    <span
                      className={cn(
                        "ml-2 inline-flex translate-y-0.5 items-center gap-1 text-[10.5px] font-medium",
                        mine ? "text-primary-foreground/75" : "text-muted-foreground"
                      )}
                    >
                      {time(m.created_at)}
                      {m.forward_locked && (
                        <span
                          title="Forwarding locked by sender"
                          className={cn(
                            "inline-flex items-center gap-1 text-[10px] ml-1.5 font-bold px-2 py-0.5 rounded-full shadow-xs border",
                            mine
                              ? "bg-black/30 text-primary-foreground border-white/20"
                              : "bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30"
                          )}
                        >
                          <Lock className="h-2.5 w-2.5 inline" />
                          <span>Forward Locked</span>
                        </span>
                      )}
                      {mine && <Ticks sending={awaitingDelivery} read={!isPending && !!m.read_at} />}
                    </span>
                  </div>

                  <DropdownMenu
                    open={menuOpenForMessageId === m.id}
                    onOpenChange={(open) => setMenuOpenForMessageId(open ? m.id : null)}
                  >
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          className={cn(
                            "p-1.5 rounded-full shrink-0 self-center transition-opacity opacity-70 hover:opacity-100 focus:opacity-100",
                            darkWall ? "text-white/70 hover:bg-white/10" : "text-muted-foreground hover:bg-muted"
                          )}
                          aria-label="Message options"
                        >
                          <MoreVertical className="h-4 w-4" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align={mine ? "end" : "start"} className="w-44 rounded-xl text-xs">
                        <DropdownMenuItem
                          onSelect={() => {
                            void navigator.clipboard.writeText(m.body);
                            toast.success("Copied to clipboard");
                          }}
                        >
                          <Copy className="h-4 w-4" /> Copy
                        </DropdownMenuItem>

                        {/* Forward & Lock options */}
                        {mine ? (
                          <>
                            <DropdownMenuItem onSelect={() => setForwardingMessage(m)}>
                              <Forward className="h-4 w-4 text-primary" /> Forward
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => void handleToggleLock(m)}>
                              {m.forward_locked ? (
                                <>
                                  <Unlock className="h-4 w-4 text-emerald-500" /> Unlock Forwarding
                                </>
                              ) : (
                                <>
                                  <Lock className="h-4 w-4 text-amber-500" /> Lock Forwarding
                                </>
                              )}
                            </DropdownMenuItem>
                          </>
                        ) : m.forward_locked ? (
                          <DropdownMenuItem
                            disabled
                            className="bg-red-500/15 text-red-600 dark:text-red-400 font-semibold cursor-not-allowed pointer-events-none select-none flex items-center gap-2 border border-red-500/30 rounded-lg mx-1 my-0.5"
                          >
                            <Lock className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0" />
                            <span>Forward (Locked)</span>
                          </DropdownMenuItem>
                        ) : (
                          <DropdownMenuItem onSelect={() => setForwardingMessage(m)}>
                            <Forward className="h-4 w-4 text-primary" /> Forward
                          </DropdownMenuItem>
                        )}
                        {mine && (
                          <DropdownMenuItem
                            onSelect={() => {
                              setEditing(m);
                              setText(m.body);
                              taRef.current?.focus();
                            }}
                          >
                            <Pencil className="h-4 w-4" /> Edit
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem
                          onSelect={() => {
                            setReplyTo(m);
                            taRef.current?.focus();
                          }}
                        >
                          <CornerUpLeft className="h-4 w-4" /> Reply
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onSelect={() => void onDelete(m)}
                        >
                          <Trash2 className="h-4 w-4" /> Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                </div>
              </Fragment>
            );
          })
        )}
        {isPartnerTyping && (
          <div className="flex items-center gap-2 py-1 px-1 text-xs animate-fade-in">
            <div className="flex items-center gap-2 rounded-2xl bg-secondary/80 backdrop-blur-md px-3.5 py-2 border border-border/40 shadow-xs">
              <span className="flex space-x-1">
                <span className="h-1.5 w-1.5 rounded-full bg-primary animate-bounce [animation-delay:-0.3s]" />
                <span className="h-1.5 w-1.5 rounded-full bg-primary animate-bounce [animation-delay:-0.15s]" />
                <span className="h-1.5 w-1.5 rounded-full bg-primary animate-bounce" />
              </span>
              <span className="text-[11.5px] font-medium text-muted-foreground">
                {name} is typing...
              </span>
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </main>

      <footer
        className={cn(
          "relative z-10 sticky bottom-0 z-20 border-t p-3 backdrop-blur-xl shadow-lg transition-colors",
          darkWall ? "border-white/10 bg-black/60" : "border-border/50 bg-background/80"
        )}
      >
        {replyTo && (
          <div className="mb-2 flex items-center justify-between rounded-lg bg-secondary/80 px-3 py-1.5 text-xs text-secondary-foreground">
            <div className="truncate">
              <span className="font-semibold">{replyTo.sender_id === me ? "Replying to yourself" : `Replying to ${name}`}: </span>
              <span className="opacity-80">{replyTo.body || "Attachment"}</span>
            </div>
            <button onClick={() => setReplyTo(null)} className="p-1 hover:opacity-70" aria-label="Cancel reply">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {editing && (
          <div className="mb-2 flex items-center justify-between rounded-lg bg-primary/10 px-3 py-1.5 text-xs text-primary">
            <span>Editing message</span>
            <button
              onClick={() => {
                setEditing(null);
                setText("");
              }}
              className="p-1 hover:opacity-70"
              aria-label="Cancel edit"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {staged && (
          <div className="mb-3 overflow-hidden rounded-2xl border border-white/15 bg-black/40 p-2.5 shadow-xl backdrop-blur-xl">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {staged.kind === "image" ? (
                  <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-amber-500/30 shadow-[0_2px_10px_rgba(0,0,0,0.5)]">
                    <img
                      src={stagedPreviewUrl || undefined}
                      alt="Selected preview"
                      className="h-full w-full object-cover"
                    />
                  </div>
                ) : (
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
                    <FileText className="h-6 w-6" />
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-xs font-semibold text-foreground">
                      {staged.file.name}
                    </span>
                    <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-400">
                      PHOTO
                    </span>
                  </div>

                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Ready to send • End-to-end encrypted
                  </p>

                  {staged.kind === "image" && (
                    <button
                      type="button"
                      onClick={() => {
                        setPhotoToEdit(staged.file);
                        setIsPhotoEditorOpen(true);
                      }}
                      className="mt-1 flex items-center gap-1.5 text-xs font-bold text-amber-400 hover:text-amber-300 transition active:scale-95"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span>Edit with 3D Tools (Arrow, Frame, Text, Draw)</span>
                    </button>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setStaged(null)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-muted-foreground hover:bg-destructive/20 hover:text-destructive transition active:scale-95"
                aria-label="Remove attachment"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {err && <p className="mb-2 text-destructive text-xs">{err}</p>}

        <div className="mb-1.5 flex items-center gap-1">
          <button
            type="button"
            onClick={() => applyFormat("*")}
            className="flex h-6 w-6 items-center justify-center rounded hover:bg-muted text-muted-foreground transition"
            title="Bold (*text*)"
          >
            <Bold className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => applyFormat("_")}
            className="flex h-6 w-6 items-center justify-center rounded hover:bg-muted text-muted-foreground transition"
            title="Italic (_text_)"
          >
            <Italic className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => applyFormat("~")}
            className="flex h-6 w-6 items-center justify-center rounded hover:bg-muted text-muted-foreground transition"
            title="Strikethrough (~text~)"
          >
            <Strikethrough className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => applyFormat("`")}
            className="flex h-6 w-6 items-center justify-center rounded hover:bg-muted text-muted-foreground transition"
            title="Code (`code`)"
          >
            <CodeIcon className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setLockForNextMessage((prev) => !prev)}
            className={cn(
              "flex h-6 items-center gap-1 px-2 rounded-lg transition text-xs font-medium ml-auto select-none",
              lockForNextMessage
                ? "bg-amber-500/20 text-amber-500 border border-amber-500/30"
                : "hover:bg-muted text-muted-foreground"
            )}
            title={lockForNextMessage ? "Forwarding will be locked for this message" : "Lock forwarding for this message"}
          >
            {lockForNextMessage ? <Lock className="h-3.5 w-3.5 text-amber-500" /> : <Unlock className="h-3.5 w-3.5" />}
            <span className="text-[10px] hidden sm:inline">{lockForNextMessage ? "Locked" : "Lock"}</span>
          </button>
        </div>

        <div className="flex items-end gap-2">
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            accept="image/*,video/*,application/pdf,audio/*"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void stageFile(f);
              e.target.value = "";
            }}
          />
          <input
            ref={cameraInputRef}
            type="file"
            className="hidden"
            accept="image/*"
            capture="environment"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void stageFile(f);
              e.target.value = "";
            }}
          />

          {!recording && (
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-10 w-10 shrink-0 rounded-full"
                onClick={() => fileInputRef.current?.click()}
                disabled={sending || uploading}
                aria-label="Attach file"
              >
                <Paperclip className="h-5 w-5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-10 w-10 shrink-0 rounded-full"
                onClick={() => cameraInputRef.current?.click()}
                disabled={sending || uploading}
                aria-label="Take photo"
              >
                <Camera className="h-5 w-5" />
              </Button>
            </div>
          )}

          {recording ? (
            <div className="flex flex-1 items-center justify-between rounded-2xl bg-destructive/10 px-4 py-2 text-destructive text-sm">
              <span className="flex items-center gap-2">
                <span className="h-2 w-2 animate-pulse rounded-full bg-destructive" />
                Recording voice note... {recSecs}s
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => stopRecording(true)}
                  className="h-8 text-destructive hover:bg-destructive/15 text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => stopRecording(false)}
                  className="h-8 bg-destructive text-destructive-foreground hover:bg-destructive/90 text-xs"
                >
                  <Square className="mr-1 h-3 w-3" /> Finish
                </Button>
              </div>
            </div>
          ) : (
            <textarea
              ref={taRef}
              rows={1}
              value={text}
              onChange={(e) => handleTextChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  if (editing) void onSaveEdit();
                  else void send();
                }
              }}
              placeholder={editing ? "Edit message..." : "Type a secure message..."}
              maxLength={MESSAGE_MAX}
              className={cn(
                "max-h-32 min-h-[42px] flex-1 resize-none rounded-2xl border px-4 py-2.5 text-sm leading-tight transition-all focus:outline-none focus:ring-2 focus:ring-primary/30",
                darkWall
                  ? "border-white/15 bg-white/10 text-white placeholder:text-white/50 focus:border-white/30"
                  : "border-border/60 bg-background/90 text-foreground placeholder:text-muted-foreground focus:border-primary/50 shadow-inner"
              )}
            />
          )}

          {!recording && !text.trim() && !staged && !editing && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-10 w-10 shrink-0 rounded-full"
              onClick={() => void startRecording()}
              disabled={sending || uploading}
              aria-label="Record voice note"
            >
              <Mic className="h-5 w-5" />
            </Button>
          )}

          {(text.trim() || staged || editing) && !recording && (
            <Button
              type="button"
              size="icon"
              className="h-10 w-10 shrink-0 rounded-full bg-gradient-to-tr from-primary to-primary/85 text-primary-foreground shadow-md shadow-primary/25 hover:shadow-primary/40 active:scale-95 transition-all"
              disabled={sending || uploading}
              onClick={() => {
                if (editing) void onSaveEdit();
                else void send();
              }}
              aria-label={editing ? "Save edit" : "Send message"}
            >
              {uploading ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <SendHorizontal className="h-5 w-5" />
              )}
            </Button>
          )}
        </div>
      </footer>

      {isPhotoEditorOpen && photoToEdit && (
        <PhotoEditorModal
          file={photoToEdit}
          isOpen={isPhotoEditorOpen}
          open={isPhotoEditorOpen}
          onClose={() => {
            setIsPhotoEditorOpen(false);
            setPhotoToEdit(null);
          }}
          onSave={(editedFile) => {
            setStaged({ file: editedFile, kind: "image" });
            setIsPhotoEditorOpen(false);
            setPhotoToEdit(null);
            toast.success("Photo edited and attached!");
          }}
          onSkipEdit={(origFile) => {
            setStaged({ file: origFile, kind: "image" });
            setIsPhotoEditorOpen(false);
            setPhotoToEdit(null);
            toast.success("Photo attached!");
          }}
          onSkip={(origFile) => {
            setStaged({ file: origFile, kind: "image" });
            setIsPhotoEditorOpen(false);
            setPhotoToEdit(null);
            toast.success("Photo attached!");
          }}
        />
      )}

      <ForwardModal
        isOpen={Boolean(forwardingMessage)}
        onClose={() => setForwardingMessage(null)}
        message={forwardingMessage}
        currentUserId={me ?? undefined}
      />
    </div>
  );
}