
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

const IDLE_TIMEOUT = 60000;

const fileRoom = fileId => `file:${fileId}`;
const projectRoom = projectId => `project:${projectId}`;

const documents = new Map();
const documentInitializations = new Map();
const awarenessInstances = new Map();
const saveTimers = new Map();
const saveQueues = new Map();
const idleCleanupTimers = new Map();
const evictionTasks = new Map();
const deletingFiles = new Set();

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
    if(deletingFiles.has(fileId))
        throw new Error("File is being deleted");

    const eviction = evictionTasks.get(fileId);

    if(eviction)
    {
        await eviction;
        return getDocument(fileId);
    }

    if(documents.has(fileId))
        return documents.get(fileId);

    if(documentInitializations.has(fileId))
        return documentInitializations.get(fileId);

    const initialization = (async () => {
        try
        {
            const file = await File.findById(fileId);

            if(!file || deletingFiles.has(fileId))
                throw new Error("File not found or is being deleted");

            const doc = new Y.Doc();

            doc.getText("content").insert(
                0,
                file.content || ""
            );

            documents.set(fileId,doc);

            return doc;
        }
        finally
        {
            documentInitializations.delete(fileId);
        }
    })();

    documentInitializations.set(fileId,initialization);

    return initialization;
}

async function getAwareness(fileId)
{
    if(deletingFiles.has(fileId))
        throw new Error("File is being deleted");

    const eviction = evictionTasks.get(fileId);

    if(eviction)
    {
        await eviction;
        return getAwareness(fileId);
    }

    if(awarenessInstances.has(fileId))
        return awarenessInstances.get(fileId);

    const doc = await getDocument(fileId);

    if(deletingFiles.has(fileId))
        throw new Error("File is being deleted");

    if(awarenessInstances.has(fileId))
        return awarenessInstances.get(fileId);

    const awareness = new Awareness(doc);
    awarenessInstances.set(fileId,awareness);

    return awareness;
}

function queueSave(fileId,doc)
{
    const previousSave = saveQueues.get(fileId) || Promise.resolve();

    const nextSave = previousSave
        .catch(() => {})
        .then(async () => {
            if(deletingFiles.has(fileId))
                return;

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

    nextSave.finally(() => {
        if(saveQueues.get(fileId) === nextSave)
            saveQueues.delete(fileId);
    });

    return nextSave;
}

function scheduleSave(fileId,doc)
{
    if(deletingFiles.has(fileId))
        return;

    if(saveTimers.has(fileId))
        clearTimeout(saveTimers.get(fileId));

    const timer = setTimeout(() => {
        saveTimers.delete(fileId);

        queueSave(fileId,doc).catch(error => {
            console.error(
                `Yjs persistence failed for ${fileId}:`,
                error.message
            );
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

    if(doc && !deletingFiles.has(fileId))
        await queueSave(fileId,doc);
    else
    {
        const pendingSave = saveQueues.get(fileId);

        if(pendingSave)
            await pendingSave;
    }
}

function cancelIdleCleanup(fileId)
{
    const timer = idleCleanupTimers.get(fileId);

    if(timer)
    {
        clearTimeout(timer);
        idleCleanupTimers.delete(fileId);
    }
}

function scheduleIdleCleanup(io,fileId)
{
    const id = String(fileId);

    if(!id || deletingFiles.has(id))
        return;

    cancelIdleCleanup(id);

    const timer = setTimeout(async () => {
        idleCleanupTimers.delete(id);

        const room = io.sockets.adapter.rooms.get(fileRoom(id));

        if(room && room.size > 0)
            return;

        if(deletingFiles.has(id))
            return;

        const eviction = (async () => {
            try
            {
                const currentRoom = io.sockets.adapter.rooms.get(fileRoom(id));

                if(currentRoom && currentRoom.size > 0)
                    return;

                await flushSave(id);

                const roomAfterSave = io.sockets.adapter.rooms.get(fileRoom(id));

                if(roomAfterSave && roomAfterSave.size > 0)
                    return;

                if(deletingFiles.has(id))
                    return;

                const awareness = awarenessInstances.get(id);

                if(awareness)
                {
                    awareness.destroy();
                    awarenessInstances.delete(id);
                }

                const doc = documents.get(id);

                if(doc)
                {
                    doc.destroy();
                    documents.delete(id);
                }

                saveQueues.delete(id);

                console.log(`Evicted inactive collaborative document: ${id}`);
            }
            catch(error)
            {
                console.error(
                    `Unable to evict inactive document ${id}:`,
                    error.message
                );
            }
        })();

        evictionTasks.set(id,eviction);

        try
        {
            await eviction;
        }
        finally
        {
            if(evictionTasks.get(id) === eviction)
                evictionTasks.delete(id);
        }
    },IDLE_TIMEOUT);

    idleCleanupTimers.set(id,timer);
}

async function cleanupFile(fileId)
{
    const id = String(fileId);

    if(deletingFiles.has(id))
        throw new Error("File cleanup is already in progress");

    deletingFiles.add(id);

    cancelIdleCleanup(id);

    try
    {
        const eviction = evictionTasks.get(id);

        if(eviction)
            await eviction;

        const initialization = documentInitializations.get(id);

        if(initialization)
        {
            try
            {
                await initialization;
            }
            catch
            {
            }
        }

        const timer = saveTimers.get(id);

        if(timer)
        {
            clearTimeout(timer);
            saveTimers.delete(id);
        }

        const pendingSave = saveQueues.get(id);

        if(pendingSave)
            await pendingSave;

        const awareness = awarenessInstances.get(id);

        if(awareness)
        {
            awareness.destroy();
            awarenessInstances.delete(id);
        }

        const doc = documents.get(id);

        if(doc)
        {
            doc.destroy();
            documents.delete(id);
        }

        saveQueues.delete(id);
    }
    catch(error)
    {
        deletingFiles.delete(id);
        throw error;
    }
}

function removeSocketAwareness(socket,fileId)
{
    if(!fileId)
        return;

    const awareness = awarenessInstances.get(String(fileId));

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

    socket.to(fileRoom(String(fileId))).emit(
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

                const id = String(fileId);

                if(deletingFiles.has(id))
                {
                    return acknowledge({
                        error:"File is being deleted"
                    });
                }

                cancelIdleCleanup(id);

                const file = await verifyFileAccess(
                    id,
                    socket.userId
                );

                if(deletingFiles.has(id))
                {
                    return acknowledge({
                        error:"File is being deleted"
                    });
                }

                if(socket.activeFileRoom)
                {
                    const previousFileId = socket.activeFileId;

                    removeSocketAwareness(
                        socket,
                        previousFileId
                    );

                    socket.leave(socket.activeFileRoom);

                    scheduleIdleCleanup(
                        io,
                        previousFileId
                    );

                    socket.activeFileRoom = null;
                    socket.activeFileId = null;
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

                const doc = await getDocument(id);
                const awareness = await getAwareness(id);

                if(deletingFiles.has(id))
                {
                    return acknowledge({
                        error:"File is being deleted"
                    });
                }

                cancelIdleCleanup(id);

                const room = fileRoom(id);

                socket.activeFileRoom = room;
                socket.activeFileId = id;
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
                const id = String(fileId || "");

                if(!id || socket.activeFileRoom !== fileRoom(id))
                {
                    return acknowledge({
                        error:"Join this file before editing"
                    });
                }

                if(deletingFiles.has(id))
                {
                    return acknowledge({
                        error:"File is being deleted"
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
                    id,
                    socket.userId
                );

                if(deletingFiles.has(id))
                {
                    return acknowledge({
                        error:"File is being deleted"
                    });
                }

                const doc = documents.get(id);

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

                socket.to(fileRoom(id)).emit(
                    "file:y-update",
                    {
                        fileId:id,
                        update
                    }
                );

                scheduleSave(id,doc);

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
                const id = String(fileId || "");

                if(
                    !id ||
                    socket.activeFileRoom !== fileRoom(id)
                )
                {
                    return acknowledge({
                        error:"Join this file before sending presence updates"
                    });
                }

                if(deletingFiles.has(id))
                {
                    return acknowledge({
                        error:"File is being deleted"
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
                    id,
                    socket.userId
                );

                if(deletingFiles.has(id))
                {
                    return acknowledge({
                        error:"File is being deleted"
                    });
                }

                const awareness = awarenessInstances.get(id);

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

                socket.to(fileRoom(id)).emit(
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

        socket.on("disconnecting",() => {
            const fileId = socket.activeFileId;

            if(fileId)
            {
                removeSocketAwareness(
                    socket,
                    fileId
                );

                scheduleIdleCleanup(
                    io,
                    fileId
                );
            }
        });

        socket.on("disconnect",() => {
            socket.activeFileRoom = null;
            socket.activeFileId = null;
            socket.activeProjectRoom = null;
        });
    });

    async function flushPendingSaves()
    {
        for(const timer of idleCleanupTimers.values())
            clearTimeout(timer);

        idleCleanupTimers.clear();

        const fileIds = Array.from(documents.keys());

        const results = await Promise.allSettled(
            fileIds.map(fileId => flushSave(fileId))
        );

        const failures = results.filter(result => result.status === "rejected");

        for(const result of failures)
        {
            console.error(
                "Unable to flush a collaborative document during shutdown:",
                result.reason?.message || result.reason
            );
        }

        if(failures.length > 0)
        {
            throw new Error(
                `${failures.length} collaborative document(s) could not be saved during shutdown`
            );
        }

        for(const awareness of awarenessInstances.values())
            awareness.destroy();

        for(const doc of documents.values())
            doc.destroy();

        awarenessInstances.clear();
        documents.clear();
        documentInitializations.clear();
        saveTimers.clear();
        saveQueues.clear();
        evictionTasks.clear();
    }

    return {
        io,
        flushPendingSaves,
        cleanupFile
    };
}

module.exports = attachCollaborationSockets;
