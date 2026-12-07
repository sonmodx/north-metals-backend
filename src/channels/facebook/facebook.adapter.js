import axios from "axios";
const graphBase = () =>
  `https://graph.facebook.com/${process.env.FACEBOOK_GRAPH_VERSION || "v21.0"}`;

async function sendFacebookMessage(recipientId, message) {
  if (
    !process.env.FACEBOOK_PAGE_ACCESS_TOKEN ||
    !process.env.FACEBOOK_PAGE_ID
  ) {
    throw new Error("Facebook Page credentials are not configured");
  }
  const { data } = await axios.post(
    `${graphBase()}/${process.env.FACEBOOK_PAGE_ID}/messages`,
    {
      recipient: { id: recipientId },
      messaging_type: "RESPONSE",
      message,
    },
    {
      params: { access_token: process.env.FACEBOOK_PAGE_ACCESS_TOKEN },
      timeout: 20000,
    },
  );
  return data.message_id;
}

export async function sendFacebookText(recipientId, text) {
  return sendFacebookMessage(recipientId, { text });
}

export async function sendFacebookAttachment(recipientId, attachment) {
  const type =
    attachment.kind === "image"
      ? "image"
      : attachment.kind === "video"
        ? "video"
        : "file";
  return sendFacebookMessage(recipientId, {
    attachment: { type, payload: { url: attachment.url, is_reusable: true } },
  });
}

export async function getFacebookProfile(psid) {
  try {
    console.log("Facebook profile data1:");

    const { data } = await axios.get(`${graphBase()}/${psid}`, {
      params: {
        fields: "name",
        access_token: process.env.FACEBOOK_PAGE_ACCESS_TOKEN,
      },
      timeout: 8000,
    });
    console.log("Facebook profile data2:", data);
    return data.name || null;
  } catch (error) {
    console.error("Error fetching Facebook profile:", error.message);
    console.error(
      "Facebook API Error Details:",
      JSON.stringify(error.response?.data, null, 2) || error.message,
    );
    return null;
  }
}
