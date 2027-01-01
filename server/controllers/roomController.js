const crypto = require("crypto");
const Room = require("../models/Room");
const RoomMember = require("../models/RoomMember");

const createRoom = async (req, res) => {
    try {
        const { name } = req.body;

        if(typeof name !== "string" || !name.trim() || name.trim().length > 80) {
            return res.status(400).json({
                message: "Room name must be between 1 and 80 characters"
            });
        }

        const roomId = crypto.randomBytes(16).toString("hex");

        const room = await Room.create({
            roomId,
            ownerId: req.userId,
            name:name.trim()
        });

        await RoomMember.create({
            roomId: room._id,
            userId: req.userId,
            role: "owner"
        });

        res.status(201).json({
            message: "Room created successfully",
            room
        });
    } catch (error) {
        res.status(500).json({
            message: "Server error"
        });
    }
};

const joinRoom = async (req, res) => {
    try {
        const { roomId } = req.params;

        if(typeof roomId !== "string" || !/^[a-f0-9]{8,32}$/i.test(roomId))
        {
            return res.status(400).json({
                message: "Room ID is invalid"
            });
        }

        const room = await Room.findOne({ roomId });

        if (!room) {
            return res.status(404).json({
                message: "Room not found"
            });
        }

        const existingMember = await RoomMember.findOne({
            roomId: room._id,
            userId: req.userId
        });

        if (existingMember) {
            return res.status(409).json({
                message: "Already a member of this room"
            });
        }

        await RoomMember.create({
            roomId: room._id,
            userId: req.userId,
            role: "member"
        });

        res.json({
            message: "Joined room successfully",
            room
        });
    } catch (error) {
        res.status(500).json({
            message: "Server error"
        });
    }
};

const getRoom = async (req, res) => {
    try {
        const { roomId } = req.params;

        if(typeof roomId !== "string" || !/^[a-f0-9]{8,32}$/i.test(roomId))
        {
            return res.status(400).json({
                message: "Room ID is invalid"
            });
        }

        const room = await Room.findOne({ roomId });

        if (!room) {
            return res.status(404).json({
                message: "Room not found"
            });
        }

        const member = await RoomMember.findOne({
            roomId: room._id,
            userId: req.userId
        });

        if (!member) {
            return res.status(403).json({
                message: "You are not a member of this room"
            });
        }

        res.json({
            room,
            role: member.role
        });
    } catch (error) {
        res.status(500).json({
            message: "Server error"
        });
    }
};

const getMyRooms = async (req, res) => {
    try {
        const memberships = await RoomMember.find({
            userId: req.userId
        }).populate("roomId");

        const rooms = memberships.map((membership) => ({
            roomId: membership.roomId.roomId,
            name: membership.roomId.name,
            role: membership.role,
            createdAt: membership.roomId.createdAt
        }));

        res.json({
            rooms
        });
    } catch (error) {
        res.status(500).json({
            message: "Server error"
        });
    }
};

module.exports = { createRoom,joinRoom,getRoom,getMyRooms };
