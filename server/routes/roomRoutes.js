const express = require("express");
const { createRoom, joinRoom, getRoom } = require("../controllers/roomController");
const protect = require("../middleware/authMiddleware");

const router = express.Router();

router.post("/", protect, createRoom);
router.post("/:roomId/join", protect, joinRoom);
router.get("/:roomId", protect, getRoom);

module.exports = router;