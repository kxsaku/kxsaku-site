// supabase/functions/client-chat-history/index.ts
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, handleCorsPrefllight } from "../_shared/cors.ts";
import { checkRateLimitDB, RATE_LIMITS } from "../_shared/rate-limit-db.ts";
import { decryptMessage, getEncryptionKey } from "../_shared/crypto.ts";
import { json } from "../_shared/response.ts";
import { signStorageUrls } from "../_shared/storage-url.ts";
import { getEnv } from "../_shared/env.ts";

type AttachmentOut = {
  id: string;
  storage_path: string;
  mime_type: string;
  file_name: string;
  size_bytes: number | null;
  uploaded_at: string | null;
  url: string | null;
  signed_url: string | null;
};

serve(async (req) => {
  if (req.method === "OPTIONS") return handleCorsPrefllight(req);

  // Rate limit by client IP before any auth/DB work (persistent, DB-backed; fails open on DB error).
  const rateLimitResponse = await checkRateLimitDB(req, { ...RATE_LIMITS.chat, keyPrefix: "client-chat-history" }, getCorsHeaders(req));
  if (rateLimitResponse) return rateLimitResponse;

  if (req.method !== "POST") return json(req, { error: "Method not allowed" }, 405);

  try {
    const SB_URL = getEnv("SB_URL");
    const SB_SERVICE_ROLE_KEY = getEnv("SB_SERVICE_ROLE_KEY");

    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!token) return json(req, { error: "Missing Authorization bearer token" }, 401);

    const sb = createClient(SB_URL, SB_SERVICE_ROLE_KEY, {
      auth: { persistSession: false },
    });

    // Identify caller
    const { data: userData, error: userErr } = await sb.auth.getUser(token);
    if (userErr) return json(req, { error: `Auth error: ${userErr.message}` }, 401);
    const uid = userData.user?.id;
    if (!uid) return json(req, { error: "No user found" }, 401);

    // Optional profile (kept for compatibility with your current response shape)
    const { data: profile } = await sb
      .from("client_profiles")
      .select("contact_name,business_name,email,phone")
      .eq("user_id", uid)
      .maybeSingle();

    // Find thread
    const thread = await sb
      .from("chat_threads")
      .select("id")
      .eq("user_id", uid)
      .maybeSingle();

    if (thread.error) return json(req, { error: thread.error.message }, 500);
    const threadId = thread.data?.id as string | undefined;
    if (!threadId) return json(req, { ok: true, thread_id: null, messages: [], profile }, 200);

    // Load messages
    const { data: messages, error: msgErr } = await sb
      .from("chat_messages")
      .select("id, thread_id, sender_role, body, created_at, edited_at, deleted_at, delivered_at, reply_to_message_id")
      .eq("thread_id", threadId)
      .order("created_at", { ascending: true });

    if (msgErr) return json(req, { error: msgErr.message }, 500);

    const msgIds = (messages || []).map((m) => m.id);
    if (msgIds.length === 0) {
      return json(req, { ok: true, thread_id: threadId, messages: [], profile }, 200);
    }

    // Load attachments for those messages
    const { data: atts, error: attErr } = await sb
      .from("chat_attachments")
      .select("id, message_id, storage_bucket, storage_path, mime_type, original_name, size_bytes")
      .in("message_id", msgIds);

    if (attErr) return json(req, { error: `Failed to load attachments: ${attErr.message}` }, 500);

    // Sign URLs in parallel (so browser can render the image)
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
        uploaded_at: null,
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

      return {
        ...m,
        body: decryptedBody,
        attachments: byMessageId.get(String(m.id)) || [],
      };
    }));

    return json(req,
      {
        ok: true,
        thread_id: threadId,
        messages: merged,
        profile,
      },
      200
    );
  } catch (e) {
    return json(req, { error: String((e as any)?.message || e) }, 500);
  }
});
