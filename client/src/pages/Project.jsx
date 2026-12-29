
    import { useEffect, useState, useCallback, useRef } from "react";
    import { io } from "socket.io-client";
    import Editor from "@monaco-editor/react";
    import * as Y from "yjs";
    import {
        Awareness,
        applyAwarenessUpdate,
        encodeAwarenessUpdate
    } from "y-protocols/awareness";
    import { MonacoBinding } from "y-monaco";
    import { Link, useParams } from "react-router-dom";

    function updateRemoteCursorStyles(awareness,localSocketId)
    {
        if(typeof document === "undefined")
            return;

        let styleElement = document.getElementById("codeweave-remote-cursor-styles");

        if(!styleElement)
        {
            styleElement = document.createElement("style");
            styleElement.id = "codeweave-remote-cursor-styles";
            document.head.appendChild(styleElement);
        }

        const rules = [];

        awareness.getStates().forEach((state,clientId) => {
            const user = state?.user;

            if(!user || user.sessionId === localSocketId)
                return;

            const safeClientId = Number(clientId);

            if(!Number.isSafeInteger(safeClientId))
                return;

            const color = /^#[0-9a-fA-F]{6}$/.test(user.color || "")
                ? user.color
                : "#61afef";

            const username = String(user.name || "Collaborator").slice(0,40);
            const selector = `.yRemoteSelectionHead-${safeClientId}`;

            rules.push(`
                ${selector}
                {
                    border-left-color:${color} !important;
                    border-top-color:${color} !important;
                    border-bottom-color:${color} !important;
                }

                ${selector}::before
                {
                    content:${JSON.stringify(username)};
                    position:absolute;
                    left:-2px;
                    bottom:100%;
                    z-index:1000;
                    display:block;
                    width:max-content;
                    max-width:180px;
                    overflow:hidden;
                    padding:3px 7px;
                    border-radius:5px 5px 5px 0;
                    background:${color};
                    color:#ffffff;
                    font-family:Inter,sans-serif;
                    font-size:11px;
                    font-weight:600;
                    line-height:16px;
                    white-space:nowrap;
                    text-overflow:ellipsis;
                    pointer-events:none;
                }

                .yRemoteSelection-${safeClientId}
                {
                    background-color:${color}40 !important;
                }
            `);
        });

        styleElement.textContent = rules.join("\n");
    }

    function getUserColor(userId)
    {
        const colors = [
            "#e06c75",
            "#61afef",
            "#98c379",
            "#c678dd",
            "#e5c07b",
            "#56b6c2",
            "#d19a66",
            "#be5046"
        ];

        let hash = 0;

        for(let i = 0;i < String(userId).length;i++)
        {
            hash = String(userId).charCodeAt(i) + ((hash << 5) - hash);
        }

        return colors[Math.abs(hash) % colors.length];
    }

    function Project()
    {
        const { projectId } = useParams();

        const [files,setFiles] = useState([]);
        const [selectedFile,setSelectedFile] = useState(null);
        const [openTabs,setOpenTabs] = useState([]);
        const [content,setContent] = useState("");
        const [message,setMessage] = useState("");
        const [loading,setLoading] = useState(true);
        const [saving,setSaving] = useState(false);
        const [dirty,setDirty] = useState(false);
        const [input,setInput] = useState("");
        const [output,setOutput] = useState("");
        const [executionError,setExecutionError] = useState("");
        const [running,setRunning] = useState(false);
        const [exitCode,setExitCode] = useState(null);
        const [collaborationStatus,setCollaborationStatus] = useState("Connecting...");
        const [collaborators,setCollaborators] = useState([]);

        const socketRef = useRef(null);
        const projectSocketRef = useRef(null);
        const docRef = useRef(null);
        const awarenessRef = useRef(null);
        const bindingRef = useRef(null);
        const editorRef = useRef(null);
        const modelRef = useRef(null);
        const joinedRef = useRef(false);
        const applyingRemoteRef = useRef(false);
        const dirtyRef = useRef(false);
        const saveTimerRef = useRef(null);
        const savePendingRef = useRef(false);
        const activeFileIdRef = useRef(null);

        const activeFileId = selectedFile?._id;

        const getHeaders = () => ({
            Authorization:`Bearer ${localStorage.getItem("token")}`
        });

        const clearExecution = () => {
            setOutput("");
            setExecutionError("");
            setExitCode(null);
        };

        const updateDirty = (value) => {
            dirtyRef.current = value;
            setDirty(value);
        };

        const updateFileContent = (fileId,newContent) => {
            setFiles(previousFiles =>
                previousFiles.map(file =>
                    file._id === fileId
                        ? { ...file,content:newContent }
                        : file
                )
            );

            setSelectedFile(previousFile =>
                previousFile?._id === fileId
                    ? { ...previousFile,content:newContent }
                    : previousFile
            );
        };

        const upsertFile = (newFile) => {
            if(!newFile?._id)
                return;

            setFiles(previousFiles => {
                const exists = previousFiles.some(
                    file => file._id === newFile._id
                );

                if(exists)
                {
                    return previousFiles.map(file =>
                        file._id === newFile._id
                            ? { ...file,...newFile }
                            : file
                    );
                }

                return [...previousFiles,newFile];
            });
        };

        const updateCollaborators = useCallback((awareness) => {
            if(!awareness)
                return;

            const users = [];

            awareness.getStates().forEach((state,clientId) => {
                if(!state.user)
                    return;

                users.push({
                    clientId,
                    username:state.user.name,
                    color:state.user.color,
                    isSelf:state.user.sessionId === socketRef.current?.id
                });
            });

            setCollaborators(users);
            updateRemoteCursorStyles(awareness,socketRef.current?.id);
        },[]);

        const disposeBinding = () => {
            if(bindingRef.current)
            {
                bindingRef.current.destroy();
                bindingRef.current = null;
            }

            if(modelRef.current)
                modelRef.current = null;
        };

        const flushSave = useCallback(() => {
            const socket = socketRef.current;
            const fileId = activeFileIdRef.current;

            if(!socket?.connected || !fileId || !joinedRef.current)
                return;

            savePendingRef.current = false;
            setSaving(false);
            setMessage("All changes synchronized");
        },[]);

        const scheduleSave = useCallback(() => {
            savePendingRef.current = true;
            setSaving(true);
            setMessage("Synchronizing...");

            if(saveTimerRef.current)
                clearTimeout(saveTimerRef.current);

            saveTimerRef.current = setTimeout(() => {
                flushSave();
            },700);
        },[flushSave]);

        const attachBinding = useCallback(() => {
            const doc = docRef.current;
            const awareness = awarenessRef.current;
            const editor = editorRef.current;

            if(!doc || !awareness || !editor || !joinedRef.current)
                return;

            disposeBinding();

            const model = editor.getModel();

            if(!model)
                return;

            modelRef.current = model;

            bindingRef.current = new MonacoBinding(
                doc.getText("content"),
                model,
                new Set([editor]),
                awareness
            );
        },[]);

        useEffect(() => {
            const token = localStorage.getItem("token");

            if(!token)
            {
                window.location.href = "/login";
                return;
            }

            const socket = io("http://localhost:5000",{
                auth:{ token }
            });

            projectSocketRef.current = socket;

            socket.on("connect",() => {
                if(projectSocketRef.current !== socket)
                    return;

                socket.emit("project:join",String(projectId),result => {
                    if(projectSocketRef.current !== socket)
                        return;

                    if(result?.error)
                    {
                        setMessage(result.error);
                        return;
                    }

                    setMessage("Project file synchronization active");
                });
            });

            socket.on("file:created",data => {
                if(projectSocketRef.current !== socket)
                    return;

                if(!data?.file || String(data.file.projectId) !== String(projectId))
                    return;

                upsertFile(data.file);
                setMessage(`${data.file.name} was created by a collaborator`);
            });

            socket.on("file:renamed",data => {
                if(projectSocketRef.current !== socket)
                    return;

                if(!data?.file || String(data.file.projectId) !== String(projectId))
                    return;

                upsertFile(data.file);

                setSelectedFile(previousFile =>
                    previousFile?._id === data.file._id
                        ? { ...previousFile,...data.file }
                        : previousFile
                );

                setMessage(`File renamed to ${data.file.name}`);
            });

            socket.on("file:deleted",data => {
                if(projectSocketRef.current !== socket || !data?.fileId)
                    return;

                const deletedFileId = String(data.fileId);

                setFiles(previousFiles =>
                    previousFiles.filter(
                        file => String(file._id) !== deletedFileId
                    )
                );

                setOpenTabs(previousTabs =>
                    previousTabs.filter(file => String(file._id) !== deletedFileId)
                );

                setSelectedFile(previousFile => {
                    if(String(previousFile?._id) !== deletedFileId)
                        return previousFile;

                    setContent("");
                    updateDirty(false);
                    clearExecution();

                    return null;
                });

                if(activeFileIdRef.current === deletedFileId)
                {
                    joinedRef.current = false;

                    if(saveTimerRef.current)
                    {
                        clearTimeout(saveTimerRef.current);
                        saveTimerRef.current = null;
                    }

                    disposeBinding();

                    if(awarenessRef.current)
                    {
                        awarenessRef.current.destroy();
                        awarenessRef.current = null;
                    }

                    if(socketRef.current)
                    {
                        socketRef.current.disconnect();
                        socketRef.current = null;
                    }

                    if(docRef.current)
                    {
                        docRef.current.destroy();
                        docRef.current = null;
                    }

                    activeFileIdRef.current = null;
                    setCollaborators([]);
                }

                setMessage("A collaborator deleted a file");
            });

            socket.on("connect_error",error => {
                console.error("Project socket connection failed:",error.message);
            });

            return () => {
                socket.removeAllListeners();
                socket.disconnect();

                if(projectSocketRef.current === socket)
                    projectSocketRef.current = null;
            };
        },[projectId]);

        useEffect(() => {
            let cancelled = false;

            const fetchFiles = async () => {
                try
                {
                    const token = localStorage.getItem("token");

                    if(!token)
                    {
                        window.location.href = "/login";
                        return;
                    }

                    const response = await fetch(
                        `http://localhost:5000/api/files/${projectId}`,
                        { headers:getHeaders() }
                    );

                    const data = await response.json();

                    if(!response.ok)
                    {
                        if(!cancelled)
                            setMessage(data.message || "Unable to load files");

                        return;
                    }

                    if(!cancelled)
                        setFiles(data.files || []);
                }
                catch
                {
                    if(!cancelled)
                        setMessage("Unable to connect to server");
                }
                finally
                {
                    if(!cancelled)
                        setLoading(false);
                }
            };

            fetchFiles();

            return () => {
                cancelled = true;
            };
        },[projectId]);

        useEffect(() => {
            if(!activeFileId)
                return;

            const fileId = String(activeFileId);
            const token = localStorage.getItem("token");

            activeFileIdRef.current = fileId;
            joinedRef.current = false;

            if(saveTimerRef.current)
            {
                clearTimeout(saveTimerRef.current);
                saveTimerRef.current = null;
            }

            disposeBinding();

            if(awarenessRef.current)
            {
                awarenessRef.current.destroy();
                awarenessRef.current = null;
            }

            if(socketRef.current)
            {
                socketRef.current.disconnect();
                socketRef.current = null;
            }

            if(docRef.current)
            {
                docRef.current.destroy();
                docRef.current = null;
            }

            setCollaborators([]);
            updateRemoteCursorStyles(awarenessRef.current || { getStates:() => new Map() },null);

            if(!token)
            {
                setCollaborationStatus("Please log in to collaborate");
                return;
            }

            const doc = new Y.Doc();
            const awareness = new Awareness(doc);

            docRef.current = doc;
            awarenessRef.current = awareness;

            const socket = io("http://localhost:5000",{
                auth:{ token }
            });

            socketRef.current = socket;

            const handleDocumentUpdate = (update,origin) => {
                if(origin === socket)
                    return;

                if(!joinedRef.current || socketRef.current !== socket)
                    return;

                socket.emit("file:y-update",{
                    fileId,
                    update:Array.from(update)
                },result => {
                    if(socketRef.current !== socket)
                        return;

                    if(result?.error)
                    {
                        setCollaborationStatus(result.error);
                        setMessage("Unable to synchronize changes");
                        return;
                    }

                    scheduleSave();
                });
            };

            const handleAwarenessUpdate = ({ added,updated,removed },origin) => {
                updateCollaborators(awareness);

                if(origin === socket || !joinedRef.current)
                    return;

                const changedClients = [
                    ...added,
                    ...updated,
                    ...removed
                ];

                if(changedClients.length === 0)
                    return;

                const update = encodeAwarenessUpdate(
                    awareness,
                    changedClients
                );

                socket.emit("file:awareness-update",{
                    fileId,
                    update:Array.from(update)
                },result => {
                    if(result?.error && socketRef.current === socket)
                        console.error("Awareness synchronization failed:",result.error);
                });
            };

            const handleRemoteAwareness = (data) => {
                if(socketRef.current !== socket || !joinedRef.current)
                    return;

                try
                {
                    applyAwarenessUpdate(
                        awareness,
                        new Uint8Array(data.update),
                        socket
                    );
                }
                catch(error)
                {
                    console.error("Unable to apply awareness update:",error);
                }
            };

            doc.on("update",handleDocumentUpdate);
            awareness.on("update",handleAwarenessUpdate);

            socket.on("file:y-update",data => {
                if(socketRef.current !== socket || !joinedRef.current)
                    return;

                if(data.fileId !== fileId)
                    return;

                try
                {
                    Y.applyUpdate(
                        doc,
                        new Uint8Array(data.update),
                        socket
                    );

                    const remoteContent = doc.getText("content").toString();

                    applyingRemoteRef.current = true;
                    setContent(remoteContent);
                    updateFileContent(fileId,remoteContent);

                    queueMicrotask(() => {
                        applyingRemoteRef.current = false;
                    });
                }
                catch(error)
                {
                    console.error("Unable to apply Yjs update:",error);
                }
            });

            socket.on("file:awareness-update",handleRemoteAwareness);

            socket.on("connect",() => {
                if(socketRef.current !== socket)
                    return;

                setCollaborationStatus("Connected");
                setMessage("Joining collaborative document...");

                socket.emit("file:join",fileId,result => {
                    if(socketRef.current !== socket)
                        return;

                    if(result?.error)
                    {
                        setCollaborationStatus(result.error);
                        setMessage(result.error);
                        return;
                    }

                    try
                    {
                        applyingRemoteRef.current = true;

                        Y.applyUpdate(
                            doc,
                            new Uint8Array(result.update),
                            socket
                        );

                        if(result.awarenessUpdate?.length)
                        {
                            applyAwarenessUpdate(
                                awareness,
                                new Uint8Array(result.awarenessUpdate),
                                socket
                            );
                        }

                        joinedRef.current = true;

                        awareness.setLocalStateField("user",{
                            name:result.user.username,
                            color:getUserColor(result.user.userId),
                            sessionId:socket.id
                        });

                        const initialContent = doc.getText("content").toString();

                        setContent(initialContent);
                        updateFileContent(fileId,initialContent);
                        updateDirty(false);

                        setCollaborationStatus("Connected");
                        setMessage("Live collaboration active");

                        updateCollaborators(awareness);
                        attachBinding();

                        queueMicrotask(() => {
                            applyingRemoteRef.current = false;
                        });
                    }
                    catch(error)
                    {
                        console.error("Document initialization failed:",error);
                        setMessage("Unable to initialize collaborative document");
                    }
                });
            });

            socket.on("connect_error",() => {
                setCollaborationStatus("Live collaboration unavailable");
            });

            socket.on("disconnect",() => {
                joinedRef.current = false;
                setCollaborationStatus("Disconnected");
                setCollaborators([]);
            });

            return () => {
                joinedRef.current = false;

                if(saveTimerRef.current)
                {
                    clearTimeout(saveTimerRef.current);
                    saveTimerRef.current = null;
                }

                socket.removeAllListeners();
                doc.off("update",handleDocumentUpdate);
                awareness.off("update",handleAwarenessUpdate);

                disposeBinding();

                awareness.destroy();
                doc.destroy();
                updateRemoteCursorStyles({ getStates:() => new Map() },null);

                socket.disconnect();

                if(socketRef.current === socket)
                    socketRef.current = null;

                if(awarenessRef.current === awareness)
                    awarenessRef.current = null;

                if(docRef.current === doc)
                    docRef.current = null;

                activeFileIdRef.current = null;
            };
        },[
            activeFileId,
            attachBinding,
            scheduleSave,
            updateCollaborators
        ]);

        const createFile = async () => {
            const name = prompt("Enter file name, including extension");

            if(!name || !name.trim())
                return;

            const extension = name.trim().split(".").pop().toLowerCase();

            const languages = {
                c:"c",
                h:"c",
                cpp:"cpp",
                cc:"cpp",
                cxx:"cpp",
                hpp:"cpp",
                java:"java",
                py:"python",
                js:"javascript",
                jsx:"javascript",
                ts:"typescript",
                tsx:"typescript",
                html:"html",
                css:"css",
                json:"json",
                txt:"plaintext"
            };

            try
            {
                const response = await fetch(
                    "http://localhost:5000/api/files",
                    {
                        method:"POST",
                        headers:{
                            ...getHeaders(),
                            "Content-Type":"application/json"
                        },
                        body:JSON.stringify({
                            projectId,
                            name:name.trim(),
                            language:languages[extension] || "plaintext"
                        })
                    }
                );

                const data = await response.json();

                if(!response.ok)
                {
                    setMessage(data.message || "Unable to create file");
                    return;
                }

                upsertFile(data.file);

                setSelectedFile(data.file);
                setOpenTabs(previousTabs =>
                    previousTabs.some(file => file._id === data.file._id)
                        ? previousTabs.map(file => file._id === data.file._id ? data.file : file)
                        : [...previousTabs,data.file]
                );
                setContent(data.file.content || "");
                updateDirty(false);
                setMessage("File created successfully");
                clearExecution();
            }
            catch
            {
                setMessage("Unable to connect to server");
            }
        };

        const openFile = (file) => {
            setOpenTabs(previousTabs =>
                previousTabs.some(tab => tab._id === file._id)
                    ? previousTabs
                    : [...previousTabs,file]
            );

            setSelectedFile(file);
            setContent(file.content || "");
            updateDirty(false);
            setMessage("");
            clearExecution();
        };

        const closeTab = (fileId) => {
            const tabIndex = openTabs.findIndex(file => file._id === fileId);

            if(tabIndex === -1)
                return;

            const remainingTabs = openTabs.filter(file => file._id !== fileId);
            setOpenTabs(remainingTabs);

            if(selectedFile?._id !== fileId)
                return;

            const nextFile = remainingTabs[Math.max(0,tabIndex - 1)] || remainingTabs[0] || null;

            setSelectedFile(nextFile);
            setContent(nextFile?.content || "");
            updateDirty(false);
            clearExecution();
            setMessage("");
        };

        const saveFile = useCallback(() => {
            if(!selectedFile || !joinedRef.current)
                return;

            flushSave();
        },[selectedFile,flushSave]);

        const renameFile = async () => {
            if(!selectedFile)
                return;

            const name = prompt("Enter new file name",selectedFile.name);

            if(!name || !name.trim() || name.trim() === selectedFile.name)
                return;

            try
            {
                const response = await fetch(
                    `http://localhost:5000/api/files/${selectedFile._id}/rename`,
                    {
                        method:"PATCH",
                        headers:{
                            ...getHeaders(),
                            "Content-Type":"application/json"
                        },
                        body:JSON.stringify({ name:name.trim() })
                    }
                );

                const data = await response.json();

                if(!response.ok)
                {
                    setMessage(data.message || "Unable to rename file");
                    return;
                }

                upsertFile(data.file);
                setSelectedFile(data.file);
                setOpenTabs(previousTabs =>
                    previousTabs.map(file => file._id === data.file._id ? data.file : file)
                );
                setMessage("File renamed successfully");
            }
            catch
            {
                setMessage("Unable to connect to server");
            }
        };

        const deleteFile = async () => {
            if(!selectedFile)
                return;

            if(dirtyRef.current || saving)
            {
                setMessage("Wait for synchronization before deleting this file.");
                return;
            }

            if(!window.confirm(`Delete ${selectedFile.name}? This cannot be undone.`))
                return;

            try
            {
                const response = await fetch(
                    `http://localhost:5000/api/files/${selectedFile._id}`,
                    {
                        method:"DELETE",
                        headers:getHeaders()
                    }
                );

                const data = await response.json();

                if(!response.ok)
                {
                    setMessage(data.message || "Unable to delete file");
                    return;
                }

                setFiles(previousFiles =>
                    previousFiles.filter(file => file._id !== selectedFile._id)
                );
                setOpenTabs(previousTabs =>
                    previousTabs.filter(file => file._id !== selectedFile._id)
                );

                setSelectedFile(null);
                setContent("");
                updateDirty(false);
                setMessage("File deleted successfully");
                clearExecution();
            }
            catch
            {
                setMessage("Unable to connect to server");
            }
        };

        const runCode = async () => {
            if(!selectedFile)
                return;

            const supportedLanguages = [
                "c",
                "cpp",
                "java",
                "python",
                "javascript"
            ];

            if(!supportedLanguages.includes(selectedFile.language))
            {
                setExecutionError("Execution is not supported for this file type.");
                setOutput("");
                setExitCode(null);
                return;
            }

            const latestContent = docRef.current
                ? docRef.current.getText("content").toString()
                : content;

            setRunning(true);
            setOutput("");
            setExecutionError("");
            setExitCode(null);
            setMessage("Running code...");

            try
            {
                const response = await fetch(
                    "http://localhost:5000/api/execute",
                    {
                        method:"POST",
                        headers:{
                            ...getHeaders(),
                            "Content-Type":"application/json"
                        },
                        body:JSON.stringify({
                            code:latestContent,
                            language:selectedFile.language,
                            input
                        })
                    }
                );

                const data = await response.json();

                setOutput(data.output || "");
                setExecutionError(data.message || data.error || "");
                setExitCode(data.exitCode ?? null);

                if(!response.ok)
                {
                    setMessage(
                        data.exitCode === 124 || response.status === 408
                            ? "Execution timed out"
                            : "Execution failed"
                    );

                    return;
                }

                setMessage(
                    data.exitCode === 0
                        ? "Execution completed"
                        : "Execution finished with errors"
                );
            }
            catch
            {
                setExecutionError(
                    "Unable to reach the backend. Check that the backend and execution service are running."
                );

                setMessage("Execution failed");
            }
            finally
            {
                setRunning(false);
            }
        };

        const getEditorLanguage = (language) => {
            const languages = {
                cpp:"cpp",
                c:"c",
                java:"java",
                python:"python",
                javascript:"javascript",
                typescript:"typescript",
                html:"html",
                css:"css",
                json:"json",
                plaintext:"plaintext"
            };

            return languages[language] || "plaintext";
        };

        const displayedCollaborationStatus = !activeFileId
            ? "Select a file to collaborate"
            : !localStorage.getItem("token")
                ? "Please log in to collaborate"
                : collaborationStatus;

        return (
            <div className="dashboard">
                <header className="dashboard-header">
                    <Link to="/dashboard" className="logo">
                        CodeWeave
                    </Link>

                    <button
                        onClick={() => {
                            localStorage.removeItem("token");
                            window.location.href = "/login";
                        }}
                    >
                        Logout
                    </button>
                </header>

                <main className="dashboard-content ide-page">
                    <div className="ide-page-heading">
                        <div>
                            <Link to="/dashboard" className="ide-back-link">
                                ← Back to Dashboard
                            </Link>

                            <h1>Code Editor</h1>

                            <p className="ide-project-id">
                                Project ID: {projectId}
                            </p>
                        </div>
                    </div>

                    <div className="dashboard-actions ide-toolbar">
                        <button onClick={createFile} className="ide-primary-button">
                            + Create File
                        </button>

                        <button
                            onClick={saveFile}
                            disabled={!selectedFile || !dirty || saving}
                        >
                            {saving ? "Synchronizing..." : "Save File"}
                        </button>

                        <button onClick={renameFile} disabled={!selectedFile}>
                            Rename File
                        </button>

                        <button onClick={deleteFile} disabled={!selectedFile}>
                            Delete File
                        </button>

                        <button
                            onClick={runCode}
                            disabled={!selectedFile || running}
                            className="ide-run-button"
                        >
                            {running ? "Running..." : "▶ Run Code"}
                        </button>
                    </div>

                    <div className="ide-status-bar">
                        <div className="ide-collaboration">
                            <span className={`ide-status-dot ${
                                collaborationStatus === "Connected" ? "connected" : ""
                            }`}></span>

                            Live collaboration: {displayedCollaborationStatus}
                        </div>

                        {message && (
                            <span className="ide-message" aria-live="polite">
                                {message}
                            </span>
                        )}
                    </div>

                    {activeFileId && (
                        <div className="ide-collaborators">
                            <span className="ide-collaborators-label">
                                Online ({collaborators.length})
                            </span>

                            {collaborators.map(user => (
                                <span
                                    key={user.clientId}
                                    className="ide-collaborator"
                                    title={user.isSelf ? `${user.username} (You)` : user.username}
                                    style={{
                                        borderColor:user.color
                                    }}
                                >
                                    <span
                                        className="ide-collaborator-dot"
                                        style={{
                                            backgroundColor:user.color
                                        }}
                                    ></span>

                                    {user.username}

                                    {user.isSelf ? " (You)" : ""}
                                </span>
                            ))}
                        </div>
                    )}

                    {loading ? (
                        <div className="ide-loading">
                            Loading files...
                        </div>
                    ) : (
                        <div className="ide-layout">
                            <aside className="ide-sidebar">
                                <div className="ide-sidebar-heading">
                                    <h3>Explorer</h3>
                                    <span>{files.length} files</span>
                                </div>

                                {files.length === 0 ? (
                                    <p className="ide-empty">No files yet.</p>
                                ) : files.map(file => (
                                    <button
                                        key={file._id}
                                        onClick={() => openFile(file)}
                                        className={`ide-file ${
                                            selectedFile?._id === file._id ? "active" : ""
                                        }`}
                                    >
                                        <span className="ide-file-icon">
                                            {{
                                                c:"C",
                                                h:"C",
                                                cpp:"C++",
                                                cc:"C++",
                                                cxx:"C++",
                                                hpp:"C++",
                                                java:"JAVA",
                                                py:"PY",
                                                js:"JS"
                                            }[file.name.split(".").pop().toLowerCase()] || "FILE"}
                                        </span>

                                        {file.name}
                                    </button>
                                ))}
                            </aside>

                            <section className="ide-main">
                                {openTabs.length > 0 && (
                                    <div className="ide-tab-bar">
                                        {openTabs.map(file => (
                                            <div
                                                key={file._id}
                                                className={`ide-tab ${selectedFile?._id === file._id ? "active" : ""}`}
                                            >
                                                <button
                                                    className="ide-tab-select"
                                                    onClick={() => openFile(file)}
                                                    title={file.name}
                                                >
                                                    {file.name}
                                                </button>
                                                <button
                                                    className="ide-tab-close"
                                                    onClick={() => closeTab(file._id)}
                                                    aria-label={`Close ${file.name}`}
                                                    title={`Close ${file.name}`}
                                                >
                                                    ×
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                )}

                                {selectedFile ? (
                                    <>
                                        <div className="ide-editor-header">
                                            <div>
                                                <span className="ide-file-indicator"></span>
                                                <span>{selectedFile.name}</span>
                                            </div>

                                            <span className="ide-language">
                                                {saving
                                                    ? "Synchronizing..."
                                                    : dirty
                                                        ? "Unsaved changes"
                                                        : selectedFile.language}
                                            </span>
                                        </div>

                                        <div className="ide-editor">
                                            <Editor
                                                height="52vh"
                                                language={getEditorLanguage(selectedFile.language)}
                                                value={content}
                                                onMount={(editor,monaco) => {
                                                    editorRef.current = editor;

                                                    monaco.editor.defineTheme("codeweave-dark",{
                                                        base:"vs-dark",
                                                        inherit:true,
                                                        rules:[],
                                                        colors:{
                                                            "editor.selectionBackground":"#264F78",
                                                            "editor.inactiveSelectionBackground":"#3A3D41",
                                                            "editor.selectionHighlightBackground":"#264F7850",
                                                            "editor.wordHighlightBackground":"#00000000",
                                                            "editor.wordHighlightStrongBackground":"#00000000"
                                                        }
                                                    });

                                                    monaco.editor.setTheme("codeweave-dark");

                                                    if(joinedRef.current)
                                                        attachBinding();
                                                }}
                                                onChange={(value) => {
                                                    const nextContent = value ?? "";

                                                    if(applyingRemoteRef.current)
                                                        return;

                                                    setContent(nextContent);
                                                    updateDirty(true);
                                                    clearExecution();
                                                }}
                                                theme="codeweave-dark"
                                                options={{
                                                    minimap:{ enabled:false },
                                                    fontSize:14,
                                                    automaticLayout:true,
                                                    scrollBeyondLastLine:false,
                                                    padding:{ top:14 },
                                                    lineNumbers:"on",
                                                    renderLineHighlight:"all",
                                                    fontFamily:"'JetBrains Mono', monospace",
                                                    readOnly:!joinedRef.current
                                                }}
                                            />
                                        </div>

                                        <div className="ide-console">
                                            <div className="ide-console-heading">
                                                <h3>
                                                    Program Input <span>(stdin)</span>
                                                </h3>
                                            </div>

                                            <textarea
                                                value={input}
                                                onChange={event => setInput(event.target.value)}
                                                placeholder={"Enter input for your program here...\nExample:\n5"}
                                                rows={3}
                                                className="ide-input"
                                            />

                                            <div className="ide-output-heading">
                                                <h3>Terminal Output</h3>

                                                {exitCode !== null && (
                                                    <span className={`ide-exit-code ${
                                                        exitCode === 0 ? "success" : "error"
                                                    }`}>
                                                        Exit code: {exitCode}
                                                    </span>
                                                )}
                                            </div>

                                            <pre className="ide-output">
                                                {output || (
                                                    running
                                                        ? "Executing your program..."
                                                        : "Program output will appear here."
                                                )}
                                            </pre>

                                            {executionError && (
                                                <div className="ide-error">
                                                    <h4>Errors / Diagnostics</h4>
                                                    <pre>{executionError}</pre>
                                                </div>
                                            )}
                                        </div>
                                    </>
                                ) : (
                                    <div className="ide-placeholder">
                                        <div className="ide-placeholder-icon">
                                            {"</>"}
                                        </div>

                                        <h3>No file selected</h3>

                                        <p>
                                            Select a file from the explorer to start coding.
                                        </p>
                                    </div>
                                )}
                            </section>
                        </div>
                    )}
                </main>
            </div>
        );
    }

    export default Project;
