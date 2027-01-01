
const jwt = require("jsonwebtoken");
const { Server } = require("socket.io");
const Y = require("yjs");
const {
    Awareness,
    applyAwarenessUpdate,
    encodeAwarenessUpdate,
    removeAwarenessStates
} = require("y-protocols/awareness");

const File = require("../models/File");
const Project = require("../models/Project");
const RoomMember = require("../models/RoomMember");
const User = require("../models/User");
const { corsOptions,isAllowedOrigin } = require("../config/cors");

const fileRoom = fileId => `file:${fileId}`;
const projectRoom = projectId => `project:${projectId}`;

const documents = new Map();
const awarenessInstances = new Map();
const saveTimers = new Map();
const saveQueues = new Map();

async function verifyProjectAccess(projectId,userId)
{
    const project = await Project.findById(projectId);

    if(!project)
        throw new Error("Project not found");

    const member = await RoomMember.findOne({
        roomId:project.roomId,
        userId
    });

    if(!member)
        throw new Error("You are not a member of this room");

    return project;
}

async function verifyFileAccess(fileId,userId)
{
    const file = await File.findById(fileId);

    if(!file)
        throw new Error("File not found");

    await verifyProjectAccess(
        file.projectId,
        userId
    );

    return file;
}

async function getDocument(fileId)
{
    if(documents.has(fileId))
        return documents.get(fileId);

    const file = await File.findById(fileId);

    if(!file)
        throw new Error("File not found");

    const doc = new Y.Doc();

    doc.getText("content").insert(
        0,
        file.content || ""
    );

    documents.set(fileId,doc);

    return doc;
}

async function getAwareness(fileId)
{
    if(awarenessInstances.has(fileId))
        return awarenessInstances.get(fileId);

    const doc = await getDocument(fileId);
    const awareness = new Awareness(doc);

    awarenessInstances.set(fileId,awareness);

    return awareness;
}

function scheduleSave(fileId,doc)
{
    if(saveTimers.has(fileId))
        clearTimeout(saveTimers.get(fileId));

    const timer = setTimeout(() => {
        saveTimers.delete(fileId);

        const previousSave = saveQueues.get(fileId) || Promise.resolve();

        const nextSave = previousSave
            .catch(() => {})
            .then(async () => {
                await File.findByIdAndUpdate(
                    fileId,
                    {
                        $set:{
                            content:doc.getText("content").toString()
                        },
                        $inc:{
                            revision:1
                        }
                    }
                );
            })
            .catch(error => {
                console.error(
                    `Yjs persistence failed for ${fileId}:`,
                    error.message
                );
            });

        saveQueues.set(fileId,nextSave);

        nextSave.finally(() => {
            if(saveQueues.get(fileId) === nextSave)
                saveQueues.delete(fileId);
        });
    },500);

    saveTimers.set(fileId,timer);
}

async function flushSave(fileId)
{
    const timer = saveTimers.get(fileId);

    if(timer)
    {
        clearTimeout(timer);
        saveTimers.delete(fileId);
    }

    const doc = documents.get(fileId);

    if(!doc)
        return;

    const previousSave = saveQueues.get(fileId) || Promise.resolve();

    const nextSave = previousSave
        .catch(() => {})
        .then(async () => {
            await File.findByIdAndUpdate(
                fileId,
                {
                    $set:{
                        content:doc.getText("content").toString()
                    },
                    $inc:{
                        revision:1
                    }
                }
            );
        });

    saveQueues.set(fileId,nextSave);

    try
    {
        await nextSave;
    }
    finally
    {
        if(saveQueues.get(fileId) === nextSave)
            saveQueues.delete(fileId);
    }
}

function removeSocketAwareness(socket,fileId)
{
    if(!fileId)
        return;

    const awareness = awarenessInstances.get(fileId);

    if(!awareness)
        return;

    const clients = [];

    awareness.getStates().forEach((state,clientId) => {
        if(state?.user?.sessionId === socket.id)
            clients.push(clientId);
    });

    if(clients.length === 0)
        return;

    removeAwarenessStates(
        awareness,
        clients,
        socket
    );

    socket.to(fileRoom(fileId)).emit(
        "file:awareness-update",
        {
            update:Array.from(
                encodeAwarenessUpdate(awareness,clients)
            )
        }
    );
}

function attachCollaborationSockets(httpServer)
{
    const io = new Server(httpServer,{
        cors:corsOptions,
        allowRequest:(request,callback) => {
            callback(null,isAllowedOrigin(request.headers.origin));
        }
    });

    io.use((socket,next) => {
        try
        {
            const token = socket.handshake.auth?.token;

            if(!token)
                return next(new Error("Authentication required"));

            const decoded = jwt.verify(
                token,
                process.env.JWT_SECRET
            );

            socket.userId = String(decoded.userId);

            next();
        }
        catch
        {
            next(new Error("Invalid or expired token"));
        }
    });

    io.on("connection",socket => {

        socket.on("project:join",async (projectId,acknowledge = () => {}) => {
            try
            {
                if(!projectId)
                {
                    return acknowledge({
                        error:"Project ID is required"
                    });
                }

                await verifyProjectAccess(
                    projectId,
                    socket.userId
                );

                if(socket.activeProjectRoom)
                    socket.leave(socket.activeProjectRoom);

                const room = projectRoom(String(projectId));

                socket.activeProjectRoom = room;
                socket.join(room);

                acknowledge({
                    ok:true
                });
            }
            catch(error)
            {
                acknowledge({
                    error:error.message || "Unable to join project"
                });
            }
        });

        socket.on("file:join",async (fileId,acknowledge = () => {}) => {
            try
            {
                if(!fileId)
                {
                    return acknowledge({
                        error:"File ID is required"
                    });
                }

                const file = await verifyFileAccess(
                    fileId,
                    socket.userId
                );

                if(socket.activeFileRoom)
                {
                    const previousFileId = socket.activeFileId;

                    removeSocketAwareness(
                        socket,
                        previousFileId
                    );

                    socket.leave(socket.activeFileRoom);
                }

                const user = await User.findById(
                    socket.userId
                ).select("username");

                if(!user)
                {
                    return acknowledge({
                        error:"User not found"
                    });
                }

                const doc = await getDocument(String(fileId));
                const awareness = await getAwareness(String(fileId));

                const room = fileRoom(String(fileId));

                socket.activeFileRoom = room;
                socket.activeFileId = String(fileId);
                socket.join(room);

                const awarenessClients = Array.from(
                    awareness.getStates().keys()
                );

                acknowledge({
                    update:Array.from(
                        Y.encodeStateAsUpdate(doc)
                    ),
                    awarenessUpdate:Array.from(
                        encodeAwarenessUpdate(
                            awareness,
                            awarenessClients
                        )
                    ),
                    user:{
                        userId:socket.userId,
                        username:user.username
                    },
                    revision:file.revision || 0
                });
            }
            catch(error)
            {
                acknowledge({
                    error:error.message || "Unable to join file"
                });
            }
        });

        socket.on("file:y-update",async (data = {},acknowledge = () => {}) => {
            try
            {
                const { fileId,update } = data;

                if(!fileId || socket.activeFileRoom !== fileRoom(String(fileId)))
                {
                    return acknowledge({
                        error:"Join this file before editing"
                    });
                }

                if(
                    !Array.isArray(update) ||
                    update.length > 5000000 ||
                    update.some(byte =>
                        !Number.isInteger(byte) ||
                        byte < 0 ||
                        byte > 255
                    )
                )
                {
                    return acknowledge({
                        error:"Invalid Yjs update"
                    });
                }

                await verifyFileAccess(
                    fileId,
                    socket.userId
                );

                const doc = documents.get(String(fileId));

                if(!doc)
                {
                    return acknowledge({
                        error:"Document is not initialized"
                    });
                }

                Y.applyUpdate(
                    doc,
                    new Uint8Array(update)
                );

                socket.to(fileRoom(String(fileId))).emit(
                    "file:y-update",
                    {
                        fileId,
                        update
                    }
                );

                scheduleSave(String(fileId),doc);

                acknowledge({
                    ok:true
                });
            }
            catch(error)
            {
                acknowledge({
                    error:error.message || "Unable to synchronize changes"
                });
            }
        });

        socket.on("file:awareness-update",async (data = {},acknowledge = () => {}) => {
            try
            {
                const { fileId,update } = data;

                if(
                    !fileId ||
                    socket.activeFileRoom !== fileRoom(String(fileId))
                )
                {
                    return acknowledge({
                        error:"Join this file before sending presence updates"
                    });
                }

                if(
                    !Array.isArray(update) ||
                    update.length > 100000 ||
                    update.some(byte =>
                        !Number.isInteger(byte) ||
                        byte < 0 ||
                        byte > 255
                    )
                )
                {
                    return acknowledge({
                        error:"Invalid awareness update"
                    });
                }

                await verifyFileAccess(
                    fileId,
                    socket.userId
                );

                const awareness = awarenessInstances.get(String(fileId));

                if(!awareness)
                {
                    return acknowledge({
                        error:"Awareness is not initialized"
                    });
                }

                applyAwarenessUpdate(
                    awareness,
                    new Uint8Array(update),
                    socket
                );

                socket.to(fileRoom(String(fileId))).emit(
                    "file:awareness-update",
                    { update }
                );

                acknowledge({
                    ok:true
                });
            }
            catch(error)
            {
                acknowledge({
                    error:error.message || "Unable to synchronize presence"
                });
            }
        });

        socket.on("disconnect",() => {
            removeSocketAwareness(
                socket,
                socket.activeFileId
            );

            socket.activeFileRoom = null;
            socket.activeFileId = null;
            socket.activeProjectRoom = null;
        });
    });

    async function flushPendingSaves()
    {
        const fileIds = Array.from(documents.keys());
        const results = await Promise.allSettled(
            fileIds.map(fileId => flushSave(fileId))
        );
        const failures = results.filter(result => result.status === "rejected");

        for(const result of failures)
            console.error("Unable to flush a collaborative document during shutdown:",result.reason?.message || result.reason);

        if(failures.length > 0)
            throw new Error(`${failures.length} collaborative document(s) could not be saved during shutdown`);

        for(const awareness of awarenessInstances.values())
            awareness.destroy();

        for(const doc of documents.values())
            doc.destroy();

        awarenessInstances.clear();
        documents.clear();
    }

    return {
        io,
        flushPendingSaves
    };
}

module.exports = attachCollaborationSockets;
