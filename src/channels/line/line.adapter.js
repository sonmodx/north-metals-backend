import { messagingApi } from "@line/bot-sdk";
import { createMediaUrl } from "../../services/media.service.js";
import axios from "axios";

function client() {
  if (!process.env.LINE_CHANNEL_ACCESS_TOKEN)
    throw new Error("LINE channel access token is not configured");
  return new messagingApi.MessagingApiClient({
    channelAccessToken: process.env.LINE_CHANNEL_ACCESS_TOKEN,
  });
}
export async function sendLineText(userId, text) {
  const result = await client().pushMessage({
    to: userId,
    messages: [{ type: "text", text }],
  });
  const messageId = result.sentMessages?.[0]?.id || null;

  return { messageId, responseOk: true };
}

export async function sendLineMessages(userId, messages) {
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > 5) {
    throw new Error("LINE supports 1 to 5 messages per request.");
  }

  const result = await client().pushMessage({
    to: userId,
    messages: messages.map((text) => ({
      type: "text",
      text,
    })),
  });

  return result.sentMessages || [];
}

// LINE has native image/video messages, but no generic file/document message.
// Images and videos must be reachable via HTTPS URLs. Video messages also need a JPEG preview.
export async function sendLineAttachment(
  userId,
  attachment,
  previewAttachment = null,
) {
  const url = await createMediaUrl(attachment, 60 * 60 * 24 * 3);
  if (
    attachment.kind === "image" &&
    ["image/jpeg", "image/png"].includes(attachment.mimeType) &&
    attachment.size <= 10 * 1024 * 1024
  ) {
    const result = await client().pushMessage({
      to: userId,
      messages: [
        {
          type: "image",
          originalContentUrl: url,
          previewImageUrl: url,
        },
      ],
    });
    return result.sentMessages?.[0]?.id || null;
  }
  if (
    attachment.kind === "video" &&
    attachment.mimeType === "video/mp4" &&
    previewAttachment
  ) {
    const previewImageUrl = await createMediaUrl(
      previewAttachment,
      60 * 60 * 24 * 3,
    );
    const result = await client().pushMessage({
      to: userId,
      messages: [
        {
          type: "video",
          originalContentUrl: url,
          previewImageUrl,
        },
      ],
    });
    return result.sentMessages?.[0]?.id || null;
  }
  const label =
    attachment.kind === "video"
      ? "Video"
      : attachment.kind === "image"
        ? "Image"
        : "File";
  const result = await client().pushMessage({
    to: userId,
    messages: [
      { type: "text", text: `${label}: ${attachment.fileName}\n${url}` },
    ],
  });
  return result.sentMessages?.[0]?.id || null;
}

export async function getLineProfile(userId) {
  try {
    const profile = await client().getProfile(userId);

    return {
      userId: profile.userId || userId,
      displayName: profile.displayName || "Customer",
      pictureUrl: profile.pictureUrl || null,
      statusMessage: profile.statusMessage || "",
    };
  } catch (error) {
    console.error("Unable to retrieve LINE profile:", error.message);

    return {
      userId,
      displayName: "Customer",
      pictureUrl: null,
      statusMessage: "",
    };
  }
}

export async function markLineMessagesAsRead(markAsReadToken) {
  if (!markAsReadToken) return;

  await axios.post(
    "https://api.line.me/v2/bot/chat/markAsRead",
    { markAsReadToken },
    {
      headers: {
        Authorization: `Bearer ${process.env.LINE_CHANNEL_ACCESS_TOKEN}`,
        "Content-Type": "application/json",
      },
    },
  );
}
