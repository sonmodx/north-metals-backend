export function normalizeIncoming({
  channel,
  channelUserId,
  customerName,
  customerProfile,
  markAsReadToken,
  text,
  platformMessageId,
  attachments = [],
}) {
  return {
    channel,
    channelUserId,
    customerName: customerName || "Unknown customer",
    customerProfile: customerProfile || null,
    markAsReadToken: markAsReadToken || null,
    text: text || "",
    attachments,
    platformMessageId: platformMessageId || null,
    direction: "inbound",
  };
}
