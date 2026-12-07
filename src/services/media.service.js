import crypto from "node:crypto";
import path from "node:path";
import axios from "axios";
import { createClient } from "@supabase/supabase-js";

const MAX_MEDIA_BYTES = Number(process.env.MAX_MEDIA_BYTES || 20 * 1024 * 1024);
const BUCKET = process.env.SUPABASE_STORAGE_BUCKET || "social-inbox-media";
const SIGNED_URL_TTL = Number(process.env.MEDIA_SIGNED_URL_TTL || 60 * 60 * 24);
let supabase;

function client() {
  if (!supabase) {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key)
      throw new Error(
        "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required",
      );
    supabase = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return supabase;
}

function safeName(name = "attachment") {
  return (
    path
      .basename(name)
      .normalize("NFC")
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
      .slice(0, 100) || "attachment"
  );
}
function kindFromMime(mimeType = "") {
  if (mimeType.startsWith("image/")) return "image";
  if (mimeType.startsWith("video/")) return "video";
  return "file";
}

export async function storeBuffer({
  buffer,
  fileName,
  mimeType,
  conversationId,
}) {
  if (!buffer?.length) throw new Error("Attachment is empty");
  if (buffer.length > MAX_MEDIA_BYTES)
    throw new Error(
      `Attachment exceeds ${Math.floor(MAX_MEDIA_BYTES / 1024 / 1024)} MB limit`,
    );
  const originalFileName = safeName(fileName);
  const extension = path
    .extname(originalFileName)
    .replace(/[^a-zA-Z0-9.]/g, "");
  const storagePath = `conversations/${conversationId}/${crypto.randomUUID()}${extension}`;
  const contentType = mimeType || "application/octet-stream";
  const { error } = await client()
    .storage.from(BUCKET)
    .upload(storagePath, buffer, {
      contentType,
      upsert: false,
      cacheControl: "3600",
    });
  if (error) throw new Error(`Storage upload failed: ${error.message}`);
  return {
    storageProvider: "supabase",
    storageBucket: BUCKET,
    storagePath,
    fileName: originalFileName,
    mimeType: contentType,
    size: buffer.length,
    kind: kindFromMime(contentType),
  };
}

export async function createMediaUrl(media, expiresIn = SIGNED_URL_TTL) {
  if (!media?.storagePath) throw new Error("Media storage path is missing");
  const { data, error } = await client()
    .storage.from(media.storageBucket || BUCKET)
    .createSignedUrl(media.storagePath, expiresIn, { download: false });
  if (error) throw new Error(`Could not create media URL: ${error.message}`);
  return data.signedUrl;
}

export async function withMediaUrls(message) {
  const attachments = await Promise.all(
    (message.attachments || []).map(async (item) => {
      // Keep already-stored legacy URLs readable during migration from the previous MVP.
      if (item.storageProvider !== "supabase") return item;
      return { ...item, url: await createMediaUrl(item) };
    }),
  );
  return { ...message, attachments };
}

export async function downloadAndStore({
  url,
  fileName,
  conversationId,
  headers = {},
}) {
  const response = await axios.get(url, {
    responseType: "arraybuffer",
    headers,
    timeout: 20000,
    maxContentLength: MAX_MEDIA_BYTES,
    maxBodyLength: MAX_MEDIA_BYTES,
  });
  const buffer = Buffer.from(response.data);
  const mimeType =
    response.headers["content-type"]?.split(";")[0] ||
    "application/octet-stream";
  return storeBuffer({
    buffer,
    fileName: fileName || "attachment",
    mimeType,
    conversationId,
  });
}

export function getMediaKind(mimeType) {
  return kindFromMime(mimeType);
}
export { MAX_MEDIA_BYTES };
