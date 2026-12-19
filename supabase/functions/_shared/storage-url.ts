// supabase/functions/_shared/storage-url.ts
// Storage URLs that supabase-js builds inside the edge container start with SB_URL (http://kong:8000), a
// host the browser cannot reach (and plain http on an https page). Rewrite that prefix to the public API
// URL (SUPABASE_PUBLIC_URL, e.g. https://api.kxsaku.com) before a URL is handed to a browser. The signed
// token in the URL does not depend on the host, so the rewritten URL works unchanged.
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

export function toPublicUrl(u: string | null | undefined): string | null {
  if (!u) return null;
  const pub = (Deno.env.get("SUPABASE_PUBLIC_URL") || "").replace(/\/+$/, "");
  const internal = (Deno.env.get("SB_URL") || "").replace(/\/+$/, "");
  if (!pub || !internal) return u;
  if (u === internal || u.startsWith(internal + "/")) return pub + u.slice(internal.length);
  return u;
}

/**
 * Sign many storage objects with one createSignedUrls call per bucket (instead of one call per object).
 * Returns public URLs in the same order as `items`; null where signing failed.
 */
export async function signStorageUrls(
  sb: SupabaseClient,
  items: { bucket: string; path: string }[],
  expiresIn: number,
): Promise<(string | null)[]> {
  const out: (string | null)[] = items.map(() => null);
  const byBucket = new Map<string, number[]>();
  items.forEach((it, i) => {
    if (!it.path) return;
    const list = byBucket.get(it.bucket) || [];
    list.push(i);
    byBucket.set(it.bucket, list);
  });
  await Promise.all([...byBucket.entries()].map(async ([bucket, idxs]) => {
    const paths = idxs.map((i) => items[i].path);
    try {
      const { data, error } = await sb.storage.from(bucket).createSignedUrls(paths, expiresIn);
      if (error || !data) {
        console.error(`signStorageUrls(${bucket}) failed:`, error?.message || "no data");
        return;
      }
      const byPath = new Map<string, string | null>();
      for (const d of data) {
        if (d && d.path) byPath.set(d.path, d.error ? null : (d.signedUrl ?? null));
      }
      idxs.forEach((i) => {
        out[i] = toPublicUrl(byPath.get(items[i].path) ?? null);
      });
    } catch (e) {
      console.error(`signStorageUrls(${bucket}) threw:`, (e as Error)?.message || e);
    }
  }));
  return out;
}
