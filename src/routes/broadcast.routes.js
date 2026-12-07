import { Router } from "express";
import { broadcast } from "../controllers/broadcast.controller.js";

const router = Router();

router.post("/", broadcast);

export default router;
