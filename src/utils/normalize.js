export function normalizeIncoming({
  channel,
  channelUserId,
  customerName,
  customerProfile,
  facebookPageId,
  facebookPageName,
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
    facebookPageId: facebookPageId || null,
    facebookPageName: facebookPageName || null,
    markAsReadToken: markAsReadToken || null,
    text: text || "",
    attachments,
    platformMessageId: platformMessageId || null,
    direction: "inbound",
  };
}
