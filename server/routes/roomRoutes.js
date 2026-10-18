const express = require("express");
const { createRoom, joinRoom, getRoom, getMyRooms } = require("../controllers/roomController");
const protect = require("../middleware/authMiddleware");

const router = express.Router();

router.post("/", protect, createRoom);
router.get("/", protect, getMyRooms);
router.post("/:roomId/join", protect, joinRoom);
router.get("/:roomId", protect, getRoom);

module.exports = router;