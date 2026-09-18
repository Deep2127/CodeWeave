const express = require("express");
const { createFile, getFiles, updateFile, deleteFile, renameFile } = require("../controllers/fileController");
const protect = require("../middleware/authMiddleware");

const router = express.Router();

router.post("/", protect, createFile);
router.get("/:projectId", protect, getFiles);
router.put("/:fileId", protect, updateFile);
router.delete("/:fileId", protect, deleteFile);
router.patch("/:fileId/rename", protect, renameFile);

module.exports = router;