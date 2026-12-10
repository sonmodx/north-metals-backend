import { Router } from "express";
import multer from "multer";
import {
  listConversations,
  getMessages,
  markRead,
  reply,
  sendAttachment,
  markConversationAsRead,
  updateCustomerName,
  updateCustomerTier,
} from "../controllers/inbox.controller.js";
import { MAX_MEDIA_BYTES } from "../services/media.service.js";
import { listFacebookPages } from "../controllers/inbox.controller.js";

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_MEDIA_BYTES, files: 2, fields: 10 },
});
router.get("/conversations", listConversations);
router.get("/conversations/:id/messages", getMessages);
router.get("/facebook-pages", listFacebookPages);

router.post("/conversations/:id/read", markRead);
router.post("/conversations/:id/reply", reply);

router.post(
  "/conversations/:id/attachments",
  upload.fields([
    { name: "file", maxCount: 1 },
    { name: "preview", maxCount: 1 },
  ]),
  sendAttachment,
);

router.patch("/conversations/:id/read", markConversationAsRead);
router.patch("/conversations/:id/name", updateCustomerName);
router.patch("/conversations/:id/tier", updateCustomerTier);

export default router;
