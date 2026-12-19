// supabase/functions/admin-chat-history/index.ts
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { getCorsHeaders, handleCorsPrefllight } from "../_shared/cors.ts";
import { checkRateLimitDB, RATE_LIMITS } from "../_shared/rate-limit-db.ts";
import { ensureAdmin } from "../_shared/auth.ts";
import { decryptMessage, getEncryptionKey } from "../_shared/crypto.ts";
import { json } from "../_shared/response.ts";
import { signStorageUrls } from "../_shared/storage-url.ts";

type ReqBody = {
  user_id?: string;
  limit?: number;
};

type AttachmentOut = {
  id: string;
  storage_path: string;
  mime_type: string;
  file_name: string;
  size_bytes: number | null;
  url: string | null;
  signed_url: string | null;
};

serve(async (req) => {
  if (req.method === "OPTIONS") return handleCorsPrefllight(req);

  // Rate limit by client IP before any auth/DB work (persistent, DB-backed; fails open on DB error).
  const rateLimitResponse = await checkRateLimitDB(req, { ...RATE_LIMITS.chat, keyPrefix: "admin-chat-history" }, getCorsHeaders(req));
  if (rateLimitResponse) return rateLimitResponse;

  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);

  try {
    // Verify caller is authenticated and is an admin (database-backed check)
    const { sb } = await ensureAdmin(req.headers.get("Authorization"));

    const body = (await req.json().catch(() => ({}))) as ReqBody;
    const targetUserId = (body.user_id || "").trim();
    const limit = Math.max(1, Math.min(200, Number(body.limit || 60)));

    if (!targetUserId) return json(req, { error: "Missing user_id" }, 400);

    // Find thread for this client
    const thread = await sb
      .from("chat_threads")
      .select("id")
      .eq("user_id", targetUserId)
      .maybeSingle();

    if (thread.error) return json(req, { error: thread.error.message }, 500);
    const threadId = thread.data?.id as string | undefined;

    if (!threadId) {
      return json(req, { ok: true, thread_id: null, messages: [] }, 200);
    }

    // Load most recent messages then reverse so UI sees chronological order
    const { data: rawMsgs, error: msgErr } = await sb
      .from("chat_messages")
      .select(
        "id, thread_id, sender_role, body, created_at, edited_at, deleted_at, delivered_at, read_by_client_at, reply_to_message_id, original_body"
      )
      .eq("thread_id", threadId)
      .order("created_at", { ascending: false })
      .limit(limit);

    if (msgErr) return json(req, { error: msgErr.message }, 500);

    const messages = (rawMsgs || []).slice().reverse();
    const msgIds = messages.map((m) => m.id);

    if (msgIds.length === 0) {
      return json(req, { ok: true, thread_id: threadId, messages: [] }, 200);
    }

    // Load attachments for those messages
    const { data: atts, error: attErr } = await sb
      .from("chat_attachments")
      .select("id, message_id, storage_bucket, storage_path, mime_type, original_name, size_bytes")
      .in("message_id", msgIds);

    if (attErr) {
      return json(req, { error: `Failed to load attachments: ${attErr.message}` }, 500);
    }

    // Sign URLs in parallel and group by message_id
    const byMessageId = new Map<string, AttachmentOut[]>();

    const validAtts = (atts || []).filter((a) => a.storage_path);
    // One createSignedUrls call per bucket; URLs rewritten to the public API host.
    const signedUrls = await signStorageUrls(
      sb,
      validAtts.map((a) => ({
        bucket: (a as any).storage_bucket || "chat-attachments",
        path: a.storage_path as string,
      })),
      60 * 60,
    );

    for (let i = 0; i < validAtts.length; i++) {
      const a = validAtts[i];
      const signedUrl = signedUrls[i];

      const out: AttachmentOut = {
        id: String(a.id),
        storage_path: a.storage_path as string,
        mime_type: String(a.mime_type || ""),
        file_name: String(a.original_name || "attachment"),
        size_bytes: (a.size_bytes ?? null) as number | null,
        url: signedUrl,
        signed_url: signedUrl,
      };

      const mid = String(a.message_id);
      if (!byMessageId.has(mid)) byMessageId.set(mid, []);
      byMessageId.get(mid)!.push(out);
    }

    // Decrypt message bodies
    const encryptionKey = getEncryptionKey();
    const merged = await Promise.all((messages || []).map(async (m) => {
      const decryptedBody = m.deleted_at
        ? "Deleted Message"
        : await decryptMessage(m.body || "", encryptionKey);
      const decryptedOriginal = m.original_body
        ? await decryptMessage(m.original_body, encryptionKey)
        : null;

      return {
        id: m.id,
        thread_id: m.thread_id,
        sender_role: m.sender_role,
        body: decryptedBody,
        created_at: m.created_at,
        delivered_at: m.delivered_at ?? null,
        read_by_client_at: m.read_by_client_at ?? null,
        reply_to_message_id: m.reply_to_message_id ?? null,

        // keep both "*_at" fields AND booleans for UI compatibility
        edited_at: m.edited_at ?? null,
        deleted_at: m.deleted_at ?? null,
        edited: !!m.edited_at,
        deleted: !!m.deleted_at,

        // admin-only field
        original_body: decryptedOriginal,

        attachments: byMessageId.get(String(m.id)) || [],
      };
    }));

    return json(req, { ok: true, thread_id: threadId, messages: merged }, 200);
  } catch (e) {
    return json(req, { error: String((e as any)?.message || e) }, 500);
  }
});
