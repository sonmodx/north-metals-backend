import axios from "axios";
import {
  getFacebookPageById,
  getDefaultFacebookPage,
} from "../../config/facebookPages.js";

const graphBase = () =>
  `https://graph.facebook.com/${process.env.FACEBOOK_GRAPH_VERSION || "v21.0"}`;

async function sendFacebookMessage(recipientId, message, pageId) {
  // Use the recipient's Page, or fallback to Page 1
  const page = pageId ? getFacebookPageById(pageId) : getDefaultFacebookPage();

  try {
    const { data } = await axios.post(
      `${graphBase()}/${page.id}/messages`,
      {
        recipient: { id: recipientId },
        messaging_type: "RESPONSE",
        message,
      },
      {
        params: {
          access_token: page.accessToken,
        },
        timeout: 20000,
      },
    );

    return { messageId: data.message_id, responseOk: true };
  } catch (error) {
    const errorMsg = error.response?.data || error.message;
    console.error("Error Send Facebook Message:", errorMsg, error);

    return {
      messageId: null,
      responseOk: false,
      errorMsg: errorMsg.error.message,
    };
  }
}

export async function sendFacebookText(recipientId, text, pageId) {
  return sendFacebookMessage(recipientId, { text }, pageId);
}

export async function sendFacebookAttachment(recipientId, attachment, pageId) {
  const type =
    attachment.kind === "image"
      ? "image"
      : attachment.kind === "video"
        ? "video"
        : "file";

  return sendFacebookMessage(
    recipientId,
    {
      attachment: {
        type,
        payload: {
          url: attachment.url,
          is_reusable: true,
        },
      },
    },
    pageId,
  );
}

export async function getFacebookProfile(psid, pageId) {
  try {
    const page = pageId
      ? getFacebookPageById(pageId)
      : getDefaultFacebookPage();

    const { data } = await axios.get(`${graphBase()}/${psid}`, {
      params: {
        fields: "name",
        access_token: page.accessToken,
      },
      timeout: 8000,
    });

    return data.name || null;
  } catch (error) {
    console.error(
      "Error fetching Facebook profile:",
      error.response?.data || error.message,
    );

    return null;
  }
}
