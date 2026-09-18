const File = require("../models/File");
const Project = require("../models/Project");
const RoomMember = require("../models/RoomMember");

const createFile = async (req, res) => {
    try {
        const { projectId, name, language } = req.body;

        if (!projectId || !name || !language) {
            return res.status(400).json({
                message: "Project ID, file name and language are required"
            });
        }

        const project = await Project.findById(projectId);

        if (!project) {
            return res.status(404).json({
                message: "Project not found"
            });
        }

        const member = await RoomMember.findOne({
            roomId: project.roomId,
            userId: req.userId
        });

        if (!member) {
            return res.status(403).json({
                message: "You are not a member of this room"
            });
        }

        const file = await File.create({
            projectId,
            name,
            language,
            content: ""
        });

        res.status(201).json({
            message: "File created successfully",
            file
        });
    } catch (error) {
        res.status(500).json({
            message: "Server error"
        });
    }
};

const getFiles = async (req, res) => {
    try {
        const { projectId } = req.params;

        const project = await Project.findById(projectId);

        if (!project) {
            return res.status(404).json({
                message: "Project not found"
            });
        }

        const member = await RoomMember.findOne({
            roomId: project.roomId,
            userId: req.userId
        });

        if (!member) {
            return res.status(403).json({
                message: "You are not a member of this room"
            });
        }

        const files = await File.find({ projectId });

        res.json({
            files
        });
    } catch (error) {
        res.status(500).json({
            message: "Server error"
        });
    }
};

const updateFile = async (req, res) => {
    try {
        const { fileId } = req.params;
        const { content } = req.body;

        if (content === undefined) {
            return res.status(400).json({
                message: "File content is required"
            });
        }

        const file = await File.findById(fileId);

        if (!file) {
            return res.status(404).json({
                message: "File not found"
            });
        }

        const project = await Project.findById(file.projectId);

        if (!project) {
            return res.status(404).json({
                message: "Project not found"
            });
        }

        const member = await RoomMember.findOne({
            roomId: project.roomId,
            userId: req.userId
        });

        if (!member) {
            return res.status(403).json({
                message: "You are not a member of this room"
            });
        }

        file.content = content;
        await file.save();

        res.json({
            message: "File updated successfully",
            file
        });
    } catch (error) {
        res.status(500).json({
            message: "Server error"
        });
    }
};

const deleteFile = async (req, res) => {
    try {
        const { fileId } = req.params;

        const file = await File.findById(fileId);

        if (!file) {
            return res.status(404).json({
                message: "File not found"
            });
        }

        const project = await Project.findById(file.projectId);

        if (!project) {
            return res.status(404).json({
                message: "Project not found"
            });
        }

        const member = await RoomMember.findOne({
            roomId: project.roomId,
            userId: req.userId
        });

        if (!member) {
            return res.status(403).json({
                message: "You are not a member of this room"
            });
        }

        await File.findByIdAndDelete(fileId);

        res.json({
            message: "File deleted successfully"
        });
    } catch (error) {
        res.status(500).json({
            message: "Server error"
        });
    }
};

const renameFile = async (req, res) => {
    try {
        const { fileId } = req.params;
        const { name } = req.body;

        if (!name) {
            return res.status(400).json({
                message: "File name is required"
            });
        }

        const file = await File.findById(fileId);

        if (!file) {
            return res.status(404).json({
                message: "File not found"
            });
        }

        const project = await Project.findById(file.projectId);

        if (!project) {
            return res.status(404).json({
                message: "Project not found"
            });
        }

        const member = await RoomMember.findOne({
            roomId: project.roomId,
            userId: req.userId
        });

        if (!member) {
            return res.status(403).json({
                message: "You are not a member of this room"
            });
        }

        file.name = name;
        await file.save();

        res.json({
            message: "File renamed successfully",
            file
        });
    } catch (error) {
        res.status(500).json({
            message: "Server error"
        });
    }
};

module.exports = {
    createFile,
    getFiles,
    updateFile,
    renameFile,
    deleteFile
};