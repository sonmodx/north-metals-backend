import crypto from "crypto";
import { getFacebookProfile, sendFacebookText } from "./facebook.adapter.js";
import {
  saveIncomingMessage,
  saveOutgoingMessage,
} from "../../services/conversation.service.js";
import { downloadAndStore } from "../../services/media.service.js";
import { normalizeIncoming } from "../../utils/normalize.js";
import { getDb } from "../../config/firebase.js";
import { getFacebookPageById } from "../../config/facebookPages.js";

export function verifyFacebookSignature(req, res, next) {
  const secret = process.env.FACEBOOK_APP_SECRET;
  const signature = req.get("x-hub-signature-256");
  if (!secret || !signature || !req.rawBody) return res.sendStatus(401);
  const expected =
    "sha256=" +
    crypto.createHmac("sha256", secret).update(req.rawBody).digest("hex");
  const a = Buffer.from(signature),
    b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b))
    return res.sendStatus(401);
  next();
}

//Interim Solution: Bot Ask Customer Name
async function sendAndSaveFacebookBotMessage({
  recipientId,
  conversationId,
  text,
  io,
  pageId,
}) {
  const db = getDb();

  // Get conversation
  const conversationSnap = await db
    .collection("conversations")
    .doc(conversationId)
    .get();

  if (!conversationSnap.exists) {
    throw new Error("Conversation not found");
  }

  const conversation = {
    id: conversationSnap.id,
    ...conversationSnap.data(),
  };

  // Send message to Facebook first
  const resData = await sendFacebookText(recipientId, text, pageId);
  const platformMessageId = resData.messageId;

  // Save outgoing message to Firestore
  const messageId = await saveOutgoingMessage({
    conversation,
    text,
    platformMessageId,
  });

  // Get saved message for Socket.IO
  const messageSnap = await db.collection("messages").doc(messageId).get();

  const savedMessage = {
    id: messageSnap.id,
    ...messageSnap.data(),
  };

  // Notify frontend
  io.emit("message:new", savedMessage);

  return messageId;
}
//

export async function handleFacebookWebhook(req, res, io) {
  res.sendStatus(200);

  try {
    if (req.body.object !== "page") return;
    for (const entry of req.body.entry || []) {
      // Identify which Facebook Page received this event

      const pageId = entry.id;

      let page;

      try {
        page = getFacebookPageById(pageId);
      } catch (error) {
        console.error("Unknown Facebook Page:", pageId);
        continue;
      }

      for (const event of entry.messaging || []) {
        if (!event.message || event.message.is_echo || !event.sender?.id)
          continue;

        const senderId = event.sender.id;
        const customerName = await getFacebookProfile(senderId, page.id);
        // Create/find the conversation first so media can be stored under its ID.
        const attachments = [];

        const placeholder = await saveIncomingMessage(
          normalizeIncoming({
            channel: "facebook",
            channelUserId: senderId,

            customerName: customerName || "Facebook user",

            // Identify source Page
            facebookPageId: page.id,
            facebookPageName: page.name,

            text: event.message.text || "",
            platformMessageId: event.message.mid,
            attachments: [],
          }),
        );

        // Interim Solution: While cannot get user profile from facebook graph API directly; Need to get by Bot
        // Check whether this conversation is waiting for the customer's real name.
        const db = getDb();

        const conversationRef = db
          .collection("conversations")
          .doc(placeholder.conversationId);

        const conversationSnap = await conversationRef.get();
        const conversation = conversationSnap.data() || {};

        const incomingText = (event.message.text || "").trim();

        // CASE 1: Customer is replying with their real name.
        if (conversation.awaitingCustomName && incomingText) {
          await conversationRef.update({
            customName: incomingText,
            awaitingCustomName: false,
          });

          console.log(`Facebook custom name saved: ${incomingText}`);

          const confirmationText = `ขอบคุณค่ะ ระบบบันทึกชื่อ "${incomingText}" เรียบร้อยแล้วค่ะ`;

          try {
            await sendAndSaveFacebookBotMessage({
              recipientId: senderId,
              conversationId: placeholder.conversationId,
              text: confirmationText,
              io,
              pageId: page.id,
            });
          } catch (error) {
            console.error(
              "Unable to send/save Facebook name confirmation:",
              error.message,
            );
          }
        }

        // CASE 2: Facebook profile name could not be retrieved.
        // Ask for the customer's real name only once per conversation.
        else if (
          !customerName &&
          !conversation.customName &&
          !conversation.awaitingCustomName
        ) {
          const requestNameText =
            "ขออภัยค่ะ ระบบไม่สามารถดึงชื่อ Facebook ของคุณได้ " +
            "รบกวนแจ้งชื่อจริงและนามสกุลของคุณ " +
            "เพื่อให้เจ้าหน้าที่ใช้ติดต่อและดูแลได้อย่างถูกต้องค่ะ";

          await conversationRef.update({
            awaitingCustomName: true,
          });

          try {
            await sendAndSaveFacebookBotMessage({
              recipientId: senderId,
              conversationId: placeholder.conversationId,
              text: requestNameText,
              io,
              pageId: page.id,
            });
          } catch (error) {
            console.error(
              "Unable to send/save Facebook name request:",
              error.message,
            );

            await conversationRef.update({
              awaitingCustomName: false,
            });
          }
        }
        // End Interim Solution

        for (const item of event.message.attachments || []) {
          const url = item.payload?.url;
          if (!url) continue;
          try {
            const media = await downloadAndStore({
              url,
              conversationId: placeholder.conversationId,
              fileName:
                item.payload?.name ||
                `${item.type || "attachment"}-${event.message.mid}`,
            });
            attachments.push({ ...media, platformType: item.type || "file" });
          } catch (error) {
            console.error(
              "Unable to download Facebook attachment:",
              error.message,
            );
          }
        }

        // Update the message with media metadata after downloading attachments.
        if (attachments.length) {
          const { getDb } = await import("../../config/firebase.js");
          await getDb()
            .collection("messages")
            .doc(placeholder.messageId)
            .update({ attachments });
          await getDb()
            .collection("conversations")
            .doc(placeholder.conversationId)
            .update({
              lastMessage:
                event.message.text ||
                attachments.map((a) => a.fileName).join(", "),
            });
        }
        io.emit("message:new", { ...placeholder, channel: "facebook" });
      }
    }
  } catch (error) {
    console.error("Facebook webhook processing failed:", error.message);
  }
}
