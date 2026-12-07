import { getDb, admin } from "../config/firebase.js";

export async function saveIncomingMessage(message) {
  const db = getDb();
  const conversations = db.collection("conversations");
  const query = await conversations
    .where("channel", "==", message.channel)
    .where("channelUserId", "==", message.channelUserId)
    .limit(1)
    .get();

  let conversationRef;
  if (query.empty) {
    conversationRef = conversations.doc();
    await conversationRef.set({
      channel: message.channel,
      channelUserId: message.channelUserId,
      customerName: message.customerName || "LINE user",
      customerProfile: message?.customerProfile || null,
      markAsReadToken: message?.markAsReadToken || null,
      lastMessage:
        message.text ||
        message.attachments?.map((a) => a.fileName).join(", ") ||
        "Attachment",
      lastMessageAt: admin.firestore.FieldValue.serverTimestamp(),
      unreadCount: 1,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  } else {
    conversationRef = query.docs[0].ref;
    await conversationRef.update({
      customerName: message.customerName || query.docs[0].data().customerName,
      customerProfile:
        message?.customerProfile ||
        query.docs[0].data().customerProfile ||
        null,
      markAsReadToken:
        message?.markAsReadToken ||
        query.docs[0].data().markAsReadToken ||
        null,
      lastMessage:
        message.text ||
        message.attachments?.map((a) => a.fileName).join(", ") ||
        "Attachment",
      lastMessageAt: admin.firestore.FieldValue.serverTimestamp(),
      unreadCount: admin.firestore.FieldValue.increment(1),
    });
  }

  const messageRef = await db.collection("messages").add({
    ...message,
    conversationId: conversationRef.id,
    status: "received",
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  return { conversationId: conversationRef.id, messageId: messageRef.id };
}

export async function saveOutgoingMessage({
  conversation,
  text = "",
  attachments = [],
  platformMessageId,
}) {
  const db = getDb();
  const messageRef = await db.collection("messages").add({
    conversationId: conversation.id,
    channel: conversation.channel,
    direction: "outbound",
    text,
    attachments,
    platformMessageId: platformMessageId || null,
    status: "sent",
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  await db
    .collection("conversations")
    .doc(conversation.id)
    .update({
      lastMessage:
        text || attachments.map((a) => a.fileName).join(", ") || "Attachment",
      lastMessageAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  return messageRef.id;
}
