const jwt = require("jsonwebtoken");
const { Server } = require("socket.io");
const File = require("../models/File");
const Project = require("../models/Project");
const RoomMember = require("../models/RoomMember");

const fileRoom = (fileId) => `file:${fileId}`;

function attachCollaborationSockets(httpServer) {
    const io = new Server(httpServer, {
        cors: { origin: "*" }
    });

    io.use((socket, next) => {
        try {
            const token = socket.handshake.auth?.token;
            if (!token) return next(new Error("Authentication required"));
            const decoded = jwt.verify(token, process.env.JWT_SECRET);
            socket.userId = String(decoded.userId);
            next();
        } catch (error) {
            next(new Error("Invalid or expired token"));
        }
    });

    io.on("connection", (socket) => {
        socket.on("file:join", async (fileId, acknowledge = () => {}) => {
            try {
                const file = await File.findById(fileId);
                if (!file) return acknowledge({ error: "File not found" });

                const project = await Project.findById(file.projectId);
                if (!project) return acknowledge({ error: "Project not found" });

                const member = await RoomMember.findOne({
                    roomId: project.roomId,
                    userId: socket.userId
                });
                if (!member) return acknowledge({ error: "You are not a member of this room" });

                if (socket.activeFileRoom) socket.leave(socket.activeFileRoom);
                socket.activeFileRoom = fileRoom(fileId);
                socket.join(socket.activeFileRoom);
                acknowledge({ content: file.content || "" });
            } catch (error) {
                acknowledge({ error: "Unable to join file" });
            }
        });

        socket.on("file:change", async ({ fileId, content } = {}, acknowledge = () => {}) => {
            try {
                if (typeof content !== "string" || content.length > 1_000_000) {
                    return acknowledge({ error: "File content is invalid or too large" });
                }

                const room = fileRoom(fileId);
                if (!fileId || socket.activeFileRoom !== room) {
                    return acknowledge({ error: "Join this file before editing" });
                }

                const file = await File.findById(fileId);
                if (!file) return acknowledge({ error: "File not found" });
                const project = await Project.findById(file.projectId);
                const member = project && await RoomMember.findOne({
                    roomId: project.roomId,
                    userId: socket.userId
                });
                if (!member) return acknowledge({ error: "You are not a member of this room" });

                file.content = content;
                await file.save();
                socket.to(room).emit("file:changed", {
                    fileId,
                    content,
                    updatedAt: file.updatedAt
                });
                acknowledge({ ok: true, updatedAt: file.updatedAt });
            } catch (error) {
                acknowledge({ error: "Unable to save file changes" });
            }
        });

        socket.on("disconnect", () => {
            socket.activeFileRoom = null;
        });
    });

    return io;
}

module.exports = attachCollaborationSockets;
