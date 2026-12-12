import { getDb, admin } from "../config/firebase.js";
import {
  sendFacebookText,
  sendFacebookAttachment,
} from "../channels/facebook/facebook.adapter.js";
import {
  sendLineText,
  sendLineAttachment,
  markLineMessagesAsRead,
} from "../channels/line/line.adapter.js";
import { saveOutgoingMessage } from "../services/conversation.service.js";
import {
  storeBuffer,
  withMediaUrls,
  createMediaUrl,
} from "../services/media.service.js";

import { parseTradeSummary } from "../services/tradeSummary.service.js";
import { appendTradeRecord } from "../services/googleSheets.service.js";
import { getFacebookPageList } from "../config/facebookPages.js";

export async function listFacebookPages(req, res) {
  try {
    res.json({
      pages: getFacebookPageList(),
    });
  } catch (error) {
    console.error("Unable to load Facebook Pages:", error);

    res.status(500).json({
      message: "Unable to load Facebook Pages",
    });
  }
}

export async function listConversations(req, res) {
  const db = getDb();
  const channel = req.query.channel;
  let query = db
    .collection("conversations")
    .orderBy("lastMessageAt", "desc")
    .limit(100);
  if (channel && ["facebook", "line"].includes(channel))
    query = db
      .collection("conversations")
      .where("channel", "==", channel)
      .orderBy("lastMessageAt", "desc")
      .limit(100);
  const snapshot = await query.get();
  res.json(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
}

export async function getMessages(req, res) {
  const db = getDb();
  const conversationId = req.params.id;
  const beforeId = req.query.before;

  let query = db
    .collection("messages")
    .where("conversationId", "==", conversationId)
    .orderBy("createdAt", "desc");

  // Continue from the last message of the previous page
  if (beforeId) {
    const cursor = await db.collection("messages").doc(beforeId).get();

    if (!cursor.exists || cursor.data().conversationId !== conversationId) {
      return res.status(400).json({ message: "Invalid message cursor" });
    }

    query = query.startAfter(cursor);
  }

  // Fetch 11 to determine whether another page exists
  const snapshot = await query.limit(11).get();

  const hasMore = snapshot.docs.length > 10;
  const pageDocs = snapshot.docs.slice(0, 10);

  // Return messages in chronological order
  const messages = await Promise.all(
    [...pageDocs]
      .reverse()
      .map((doc) => withMediaUrls({ id: doc.id, ...doc.data() })),
  );

  res.json({
    messages,
    hasMore,
    nextCursor: pageDocs.length ? pageDocs[pageDocs.length - 1].id : null,
  });
}

export async function markRead(req, res) {
  await getDb()
    .collection("conversations")
    .doc(req.params.id)
    .update({ unreadCount: 0 });
  res.sendStatus(204);
}

async function findConversation(id) {
  const ref = getDb().collection("conversations").doc(id);
  const doc = await ref.get();
  return doc.exists ? { id: doc.id, ...doc.data() } : null;
}

export async function reply(req, res) {
  const text = String(req.body?.text || "").trim();
  if (!text)
    return res.status(400).json({ message: "Message cannot be empty" });
  if (text.length > 2000)
    return res.status(400).json({ message: "Message is too long" });
  const conversation = await findConversation(req.params.id);
  if (!conversation)
    return res.status(404).json({ message: "Conversation not found" });
  let platformMessageId;
  let resData;

  if (conversation.channel === "facebook") {
    resData = await sendFacebookText(
      conversation.channelUserId,
      text,
      conversation.facebookPageId,
    );
    platformMessageId = resData?.messageId ?? null;
  } else {
    resData = await sendLineText(conversation.channelUserId, text);
    platformMessageId = resData?.messageId ?? null;
  }
  console.log("response message ", resData);
  // console.log("Check platform message id:");
  if (!platformMessageId)
    return res.status(500).json({
      message: `Internal Server Error. Cannot send message to platform with error message ${resData?.errorMsg ?? null}`,
    });
  const id = await saveOutgoingMessage({
    conversation,
    text,
    platformMessageId,
  });
  // Check whether this message is a sales summary
  const tradeRecord = parseTradeSummary(text);

  if (tradeRecord) {
    try {
      await appendTradeRecord(tradeRecord);
      console.log("Trade record saved to Google Sheets");
    } catch (error) {
      console.error("Google Sheets error:", error.message);
    }
  }
  res.status(201).json({ id, text, direction: "outbound", status: "sent" });
}

export async function sendAttachment(req, res) {
  const file = req.files?.file?.[0];

  const previewFile = req.files?.preview?.[0];
  if (!file) return res.status(400).json({ message: "Please select a file" });
  const allowed =
    /^(image\/(jpeg|png|gif|webp)|video\/(mp4|quicktime)|application\/(pdf|msword|vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet|presentationml\.presentation)|vnd\.ms-excel)|text\/plain)$/i;
  if (!allowed.test(file.mimetype))
    return res.status(400).json({ message: "File type is not supported" });
  if (previewFile && !file.mimetype.startsWith("video/"))
    return res
      .status(400)
      .json({ message: "A preview can only be attached to a video" });
  if (
    previewFile &&
    !["image/jpeg", "image/png"].includes(previewFile.mimetype)
  )
    return res
      .status(400)
      .json({ message: "Video preview must be a JPEG or PNG image" });
  if (previewFile && previewFile.size > 1024 * 1024)
    return res
      .status(400)
      .json({ message: "Video preview must be 1 MB or smaller" });

  const conversation = await findConversation(req.params.id);
  if (!conversation)
    return res.status(404).json({ message: "Conversation not found" });

  const fileName = Buffer.from(file.originalname, "latin1").toString("utf8");

  const media = await storeBuffer({
    buffer: file.buffer,
    fileName: fileName,
    mimeType: file.mimetype,
    conversationId: conversation.id,
  });
  let preview = null;
  if (previewFile)
    preview = await storeBuffer({
      buffer: previewFile.buffer,
      fileName: `preview-${fileName}.jpg`,
      mimeType: previewFile.mimetype,
      conversationId: conversation.id,
    });

  let platformMessageId;

  if (conversation.channel === "facebook") {
    platformMessageId = await sendFacebookAttachment(
      conversation.channelUserId,
      {
        ...media,
        url: await createMediaUrl(media, 60 * 60 * 24 * 3),
      },
      conversation.facebookPageId,
    );
  } else
    platformMessageId = await sendLineAttachment(
      conversation.channelUserId,
      media,
      preview,
    );

  const attachments = [
    { ...media, ...(preview ? { preview: { ...preview } } : {}) },
  ];
  const id = await saveOutgoingMessage({
    conversation,
    attachments,
    platformMessageId,
  });
  const response = await withMediaUrls({
    id,
    attachments,
    direction: "outbound",
    status: "sent",
  });
  res.status(201).json(response);
}

export async function markConversationAsRead(req, res) {
  try {
    const conversationId = req.params.id;

    const db = getDb();

    const snapshot = await db
      .collection("messages")
      .where("conversationId", "==", conversationId)
      .where("channel", "==", "line")
      .where("direction", "==", "inbound")
      .get();

    const tokens = snapshot.docs
      .map((doc) => doc.data().markAsReadToken)
      .filter(Boolean);

    if (tokens.length > 0) {
      const latestToken = snapshot.docs
        .filter((doc) => doc.data().markAsReadToken)
        .sort((a, b) => {
          const timeA = a.data().createdAt?.toMillis?.() || 0;
          const timeB = b.data().createdAt?.toMillis?.() || 0;
          return timeB - timeA;
        })[0]
        .data().markAsReadToken;

      await markLineMessagesAsRead(latestToken);
    }

    await db.collection("conversations").doc(conversationId).update({
      unreadCount: 0,
    });

    res.json({ success: true });
  } catch (error) {
    console.error("Mark conversation as read failed:", error.message);
    res.status(500).json({ message: "Unable to mark as read" });
  }
}

export async function updateCustomerName(req, res) {
  try {
    const conversationId = req.params.id;
    const { customName } = req.body;

    if (typeof customName !== "string" || !customName.trim()) {
      return res.status(400).json({
        message: "Custom name is required",
      });
    }

    const db = getDb();

    await db.collection("conversations").doc(conversationId).update({
      customName: customName.trim(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    res.json({ success: true });
  } catch (error) {
    console.error("Update customer name failed:", error);

    res.status(500).json({
      message: "Unable to update customer name",
    });
  }
}

export async function updateCustomerTier(req, res) {
  try {
    const conversationId = req.params.id;
    const { customerTier } = req.body;

    const allowedTiers = ["15", "10", "5"];

    if (!allowedTiers.includes(customerTier)) {
      return res.status(400).json({
        message: "Invalid customer tier",
      });
    }

    const db = getDb();
    const conversationRef = db.collection("conversations").doc(conversationId);

    const doc = await conversationRef.get();

    if (!doc.exists) {
      return res.status(404).json({
        message: "Conversation not found",
      });
    }

    await conversationRef.update({
      customerTier,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    return res.json({
      success: true,
      customerTier,
    });
  } catch (error) {
    console.error("Update customer tier failed:", error);

    return res.status(500).json({
      message: "Unable to update customer tier",
    });
  }
}
