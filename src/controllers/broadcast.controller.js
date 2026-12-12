import { getDb } from "../config/firebase.js";
import { sendLineText } from "../channels/line/line.adapter.js";
import { sendFacebookText } from "../channels/facebook/facebook.adapter.js";
import { saveOutgoingMessage } from "../services/conversation.service.js";

const CONCURRENCY_LIMIT = 5;

async function processWithConcurrency(items, worker, limit) {
  const results = new Array(items.length);
  let nextIndex = 0;

  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (true) {
        const index = nextIndex++;

        if (index >= items.length) return;

        results[index] = await worker(items[index]);
      }
    },
  );

  await Promise.all(workers);
  return results;
}

async function sendToRecipient(conversation, messages) {
  const channel = conversation.channel;
  const channelUserId = conversation.channelUserId;

  if (!channelUserId) {
    throw new Error("Recipient channel ID is missing.");
  }

  if (!["line", "facebook"].includes(channel)) {
    throw new Error("Unsupported channel.");
  }

  let sentCount = 0;
  let failedCount = 0;

  for (const text of messages) {
    try {
      let platformMessageId = null;

      if (channel === "line") {
        const lineResData = await sendLineText(channelUserId, text);
        platformMessageId = lineResData?.messageId ?? null;
      } else {
        const fbResData = await sendFacebookText(
          channelUserId,
          text,
          conversation.facebookPageId,
        );
        platformMessageId = fbResData?.messageId ?? null;
      }

      sentCount++;

      try {
        await saveOutgoingMessage({
          conversation,
          text,
          attachments: [],
          platformMessageId,
        });
      } catch (historyError) {
        console.error(
          "Message sent but history save failed:",
          conversation.id,
          historyError.message,
        );
      }
    } catch (error) {
      failedCount++;

      console.error(
        `Failed to send to ${conversation.id}:`,
        error.response?.data || error.message,
      );
    }
  }

  return {
    sent: sentCount,
    failed: failedCount,
  };
}

export async function broadcast(req, res) {
  try {
    const { recipientIds, messages, facebookPageId } = req.body;

    // Validate recipients
    if (!Array.isArray(recipientIds) || recipientIds.length === 0) {
      return res.status(400).json({
        message: "Please select at least one recipient.",
      });
    }

    if (recipientIds.length > 500) {
      return res.status(400).json({
        message: "Maximum 500 recipients per request.",
      });
    }

    // Validate messages
    if (
      !Array.isArray(messages) ||
      messages.length < 1 ||
      messages.length > 5 ||
      messages.some((message) => typeof message !== "string" || !message.trim())
    ) {
      return res.status(400).json({
        message: "Please provide 1 to 5 valid messages.",
      });
    }

    const cleanMessages = messages.map((message) => message.trim());

    const uniqueIds = [...new Set(recipientIds)];

    const db = getDb();

    // Retrieve selected conversations
    const conversations = await Promise.all(
      uniqueIds.map(async (id) => {
        const doc = await db.collection("conversations").doc(id).get();

        if (!doc.exists) return null;

        return {
          id: doc.id,
          ...doc.data(),
        };
      }),
    );

    const validConversations = conversations.filter(Boolean);
    // Validate selected Facebook Page
    if (facebookPageId) {
      const invalidRecipients = validConversations.filter(
        (conversation) =>
          conversation.channel === "facebook" &&
          conversation.facebookPageId !== facebookPageId,
      );

      if (invalidRecipients.length > 0) {
        return res.status(400).json({
          message:
            "Some selected contacts do not belong to the selected Facebook Page.",
        });
      }
    }
    const missing = uniqueIds.length - validConversations.length;

    const results = await processWithConcurrency(
      validConversations,
      async (conversation) => {
        try {
          return await sendToRecipient(conversation, cleanMessages);
        } catch (error) {
          console.error(`Recipient failed: ${conversation.id}`, error.message);

          return {
            sent: 0,
            failed: cleanMessages.length,
          };
        }
      },
      CONCURRENCY_LIMIT,
    );

    const totalSent = results.reduce((sum, item) => sum + item.sent, 0);

    const totalFailed = results.reduce((sum, item) => sum + item.failed, 0);

    return res.status(200).json({
      success: totalFailed === 0 && missing === 0,
      message: "Message processing completed.",
      summary: {
        recipients: uniqueIds.length,
        processed: validConversations.length,
        missing,
        sent: totalSent,
        failed: totalFailed,
      },
    });
  } catch (error) {
    console.error("Broadcast controller error:", error);

    return res.status(500).json({
      message: "Unable to process messages.",
    });
  }
}
