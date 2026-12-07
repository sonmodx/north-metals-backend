import axios from "axios";
import { middleware } from "@line/bot-sdk";
import { getLineProfile } from "./line.adapter.js";
import { saveIncomingMessage } from "../../services/conversation.service.js";
import { storeBuffer } from "../../services/media.service.js";
import { normalizeIncoming } from "../../utils/normalize.js";

export function lineWebhookMiddleware(req, res, next) {
  const secret = process.env.LINE_CHANNEL_SECRET;
  if (!secret)
    return res.status(500).send("LINE channel secret is not configured");
  return middleware({ channelSecret: secret })(req, res, next);
}

async function getLineMedia(messageId, conversationId, fileName) {
  const response = await axios.get(
    `https://api-data.line.me/v2/bot/message/${messageId}/content`,
    {
      responseType: "arraybuffer",
      timeout: 20000,
      maxContentLength: 20 * 1024 * 1024,
      headers: {
        Authorization: `Bearer ${process.env.LINE_CHANNEL_ACCESS_TOKEN}`,
      },
    },
  );
  return storeBuffer({
    buffer: Buffer.from(response.data),
    fileName,
    mimeType: response.headers["content-type"] || "application/octet-stream",
    conversationId,
  });
}

export async function handleLineWebhook(req, res, io) {
  res.sendStatus(200);
  try {
    for (const event of req.body.events || []) {
      if (event.type !== "message" || !event.source?.userId) continue;
      const userId = event.source.userId;
      const customerProfile = await getLineProfile(userId);
      const customerName = customerProfile.displayName;
      const msg = event.message;
      const isText = msg.type === "text";
      const markAsReadToken = msg.markAsReadToken || null;
      const placeholder = await saveIncomingMessage(
        normalizeIncoming({
          channel: "line",
          channelUserId: userId,
          customerName,
          customerProfile,
          markAsReadToken,
          text: isText ? msg.text : "",
          platformMessageId: msg.id,
          attachments: [],
        }),
      );

      if (!isText && ["image", "video", "file", "audio"].includes(msg.type)) {
        try {
          const media = await getLineMedia(
            msg.id,
            placeholder.conversationId,
            msg.fileName || `${msg.type}-${msg.id}`,
          );
          const { getDb } = await import("../../config/firebase.js");
          await getDb()
            .collection("messages")
            .doc(placeholder.messageId)
            .update({ attachments: [{ ...media, platformType: msg.type }] });
          await getDb()
            .collection("conversations")
            .doc(placeholder.conversationId)
            .update({ lastMessage: media.fileName });
        } catch (error) {
          console.error("Unable to download LINE attachment:", error.message);
        }
      }
      io.emit("message:new", { ...placeholder, channel: "line" });
    }
  } catch (error) {
    console.error("LINE webhook processing failed:", error.message);
  }
}
