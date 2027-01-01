const Project = require("../models/Project");
const Room = require("../models/Room");
const RoomMember = require("../models/RoomMember");

const createProject = async (req, res) => {
    try {
        const { roomId, name } = req.body;

        if(
            typeof roomId !== "string" ||
            !/^[a-f0-9]{8,32}$/i.test(roomId) ||
            typeof name !== "string" ||
            !name.trim() ||
            name.trim().length > 80
        ) {
            return res.status(400).json({
                message: "A valid room ID and project name of 1–80 characters are required"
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

        const project = await Project.create({
            roomId: room._id,
            name:name.trim(),
            ownerId: req.userId
        });

        res.status(201).json({
            message: "Project created successfully",
            project
        });
    } catch (error) {
        res.status(500).json({
            message: "Server error"
        });
    }
};

const getProjects = async (req, res) => {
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

        const projects = await Project.find({
            roomId: room._id
        });

        res.json({
            projects
        });
    } catch (error) {
        res.status(500).json({
            message: "Server error"
        });
    }
};

module.exports = {
    createProject,
    getProjects
};
