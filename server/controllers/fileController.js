
const File = require("../models/File");
const Project = require("../models/Project");
const RoomMember = require("../models/RoomMember");

const projectRoom = projectId => `project:${projectId}`;

const broadcastFileEvent = (req,projectId,event,data) =>
{
    const io = req.app.get("io");

    if(io)
    {
        io.to(projectRoom(String(projectId))).emit(
            event,
            data
        );
    }
};

const createFile = async (req,res) =>
{
    try
    {
        const { projectId,name,language } = req.body;

        if(!projectId || !name?.trim() || !language)
        {
            return res.status(400).json({
                message:"Project ID, file name and language are required"
            });
        }

        const project = await Project.findById(projectId);

        if(!project)
        {
            return res.status(404).json({
                message:"Project not found"
            });
        }

        const member = await RoomMember.findOne({
            roomId:project.roomId,
            userId:req.userId
        });

        if(!member)
        {
            return res.status(403).json({
                message:"You are not a member of this room"
            });
        }

        const file = await File.create({
            projectId,
            name:name.trim(),
            language,
            content:"",
            revision:0
        });

        broadcastFileEvent(
            req,
            projectId,
            "file:created",
            { file }
        );

        res.status(201).json({
            message:"File created successfully",
            file
        });
    }
    catch(error)
    {
        console.error("Create file failed:",error.message);

        res.status(500).json({
            message:"Server error"
        });
    }
};

const getFiles = async (req,res) =>
{
    try
    {
        const { projectId } = req.params;

        const project = await Project.findById(projectId);

        if(!project)
        {
            return res.status(404).json({
                message:"Project not found"
            });
        }

        const member = await RoomMember.findOne({
            roomId:project.roomId,
            userId:req.userId
        });

        if(!member)
        {
            return res.status(403).json({
                message:"You are not a member of this room"
            });
        }

        const files = await File.find({ projectId });

        res.json({
            files
        });
    }
    catch(error)
    {
        res.status(500).json({
            message:"Server error"
        });
    }
};

const updateFile = async (req,res) =>
{
    try
    {
        const { fileId } = req.params;
        const { content,revision } = req.body;

        if(typeof content !== "string")
        {
            return res.status(400).json({
                message:"File content is required"
            });
        }

        if(!Number.isInteger(revision) || revision < 0)
        {
            return res.status(400).json({
                message:"A valid file revision is required"
            });
        }

        const file = await File.findById(fileId);

        if(!file)
        {
            return res.status(404).json({
                message:"File not found"
            });
        }

        const project = await Project.findById(file.projectId);

        if(!project)
        {
            return res.status(404).json({
                message:"Project not found"
            });
        }

        const member = await RoomMember.findOne({
            roomId:project.roomId,
            userId:req.userId
        });

        if(!member)
        {
            return res.status(403).json({
                message:"You are not a member of this room"
            });
        }

        const updatedFile = await File.findOneAndUpdate(
            {
                _id:fileId,
                revision
            },
            {
                $set:{ content },
                $inc:{ revision:1 }
            },
            {
                new:true,
                runValidators:true
            }
        );

        if(!updatedFile)
        {
            const latestFile = await File.findById(fileId);

            if(!latestFile)
            {
                return res.status(404).json({
                    message:"File not found"
                });
            }

            return res.status(409).json({
                message:"File has been modified by another user",
                conflict:true,
                latestFile
            });
        }

        res.json({
            message:"File updated successfully",
            file:updatedFile
        });
    }
    catch(error)
    {
        res.status(500).json({
            message:"Server error"
        });
    }
};

const deleteFile = async (req,res) =>
{
    try
    {
        const { fileId } = req.params;

        const file = await File.findById(fileId);

        if(!file)
        {
            return res.status(404).json({
                message:"File not found"
            });
        }

        const project = await Project.findById(file.projectId);

        if(!project)
        {
            return res.status(404).json({
                message:"Project not found"
            });
        }

        const member = await RoomMember.findOne({
            roomId:project.roomId,
            userId:req.userId
        });

        if(!member)
        {
            return res.status(403).json({
                message:"You are not a member of this room"
            });
        }

        const cleanupCollaborativeFile = req.app.get("cleanupCollaborativeFile");

        if(typeof cleanupCollaborativeFile === "function")
            await cleanupCollaborativeFile(String(fileId));

        await File.findByIdAndDelete(fileId);

        broadcastFileEvent(
            req,
            file.projectId,
            "file:deleted",
            { fileId:String(fileId) }
        );

        res.json({
            message:"File deleted successfully"
        });
    }
    catch(error)
    {
        console.error("Delete file failed:",error.message);

        res.status(500).json({
            message:"Unable to delete file"
        });
    }
};

const renameFile = async (req,res) =>
{
    try
    {
        const { fileId } = req.params;
        const { name } = req.body;

        if(typeof name !== "string" || !name.trim())
        {
            return res.status(400).json({
                message:"File name is required"
            });
        }

        const file = await File.findById(fileId);

        if(!file)
        {
            return res.status(404).json({
                message:"File not found"
            });
        }

        const project = await Project.findById(file.projectId);

        if(!project)
        {
            return res.status(404).json({
                message:"Project not found"
            });
        }

        const member = await RoomMember.findOne({
            roomId:project.roomId,
            userId:req.userId
        });

        if(!member)
        {
            return res.status(403).json({
                message:"You are not a member of this room"
            });
        }

        file.name = name.trim();

        await file.save();

        broadcastFileEvent(
            req,
            file.projectId,
            "file:renamed",
            { file }
        );

        res.json({
            message:"File renamed successfully",
            file
        });
    }
    catch(error)
    {
        res.status(500).json({
            message:"Server error"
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
