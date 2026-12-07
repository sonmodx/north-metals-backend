import "dotenv/config";
import express from "express";
import cors from "cors";
import http from "http";
import { Server } from "socket.io";
import authRoutes from "./routes/auth.routes.js";
import inboxRoutes from "./routes/inbox.routes.js";
import broadcastRoutes from "./routes/broadcast.routes.js";
import { requireAuth } from "./middleware/auth.middleware.js";
import {
  verifyFacebookSignature,
  handleFacebookWebhook,
} from "./channels/facebook/facebook.webhook.js";
import {
  lineWebhookMiddleware,
  handleLineWebhook,
} from "./channels/line/line.webhook.js";

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: process.env.FRONTEND_ORIGIN || "http://localhost:5173",
    methods: ["GET", "POST"],
  },
});

app.use(
  cors({ origin: process.env.FRONTEND_ORIGIN || "http://localhost:5173" }),
);

app.get("/health", (req, res) => res.json({ status: "ok" }));

// Webhook routes must run before the general JSON parser so LINE can validate
// the original request body signature.
app.post("/webhooks/line", lineWebhookMiddleware, (req, res) =>
  handleLineWebhook(req, res, io),
);

app.post(
  "/webhooks/facebook",
  express.json({
    verify: (req, res, buffer) => {
      req.rawBody = Buffer.from(buffer);
    },
  }),
  verifyFacebookSignature,
  (req, res) => handleFacebookWebhook(req, res, io),
);

app.use(express.json());
app.use("/api/auth", authRoutes);
app.use("/api/inbox", requireAuth, inboxRoutes);
app.use("/api/broadcast", requireAuth, broadcastRoutes);
app.use((error, req, res, next) => {
  if (error?.code === "LIMIT_FILE_SIZE")
    return res.status(413).json({
      message: `File exceeds the ${Math.floor(Number(process.env.MAX_MEDIA_BYTES || 20 * 1024 * 1024) / 1024 / 1024)} MB limit`,
    });
  console.error("API error:", error.message);
  res.status(500).json({ message: error.message || "Internal server error" });
});

app.get("/webhooks/facebook", (req, res) => {
  const valid =
    req.query["hub.mode"] === "subscribe" &&
    req.query["hub.verify_token"] === process.env.FACEBOOK_VERIFY_TOKEN;
  return valid
    ? res.status(200).send(req.query["hub.challenge"])
    : res.sendStatus(403);
});
io.use((socket, next) => {
  // Socket authentication is required; token is sent from the frontend handshake.
  import("jsonwebtoken")
    .then(({ default: jwt }) => {
      try {
        const token = socket.handshake.auth?.token;
        if (!token) return next(new Error("Unauthorized"));
        jwt.verify(token, process.env.JWT_SECRET);
        next();
      } catch {
        next(new Error("Unauthorized"));
      }
    })
    .catch(next);
});

const port = Number(process.env.PORT || 3000);
server.listen(port, () => console.log(`API listening on port ${port}`));
