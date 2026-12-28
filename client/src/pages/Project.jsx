
import { useEffect, useState, useCallback, useRef } from "react";
import { io } from "socket.io-client";
import Editor from "@monaco-editor/react";
import { Link, useParams } from "react-router-dom";

function Project()
{
    const { projectId } = useParams();

    const [files,setFiles] = useState([]);
    const [selectedFile,setSelectedFile] = useState(null);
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

    const socketRef = useRef(null);
    const changeTimerRef = useRef(null);
    const applyingRemoteRef = useRef(false);

    const activeFileId = selectedFile?._id;

    const getHeaders = () => ({
        Authorization:`Bearer ${localStorage.getItem("token")}`
    });

    const clearExecution = () => {
        setOutput("");
        setExecutionError("");
        setExitCode(null);
    };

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

        const token = localStorage.getItem("token");

        if(!token)
            return;

        const fileId = activeFileId;

        const socket = io("http://localhost:5000", {
            auth:{ token }
        });

        socketRef.current = socket;

        socket.on("connect", () => {
            setCollaborationStatus("Connected");

            socket.emit("file:join", fileId, (result) => {
                if(result?.error)
                {
                    setCollaborationStatus(result.error);
                    return;
                }

                if(typeof result?.content === "string")
                {
                    applyingRemoteRef.current = true;

                    setContent(result.content);
                    setDirty(false);

                    setFiles((previousFiles) =>
                        previousFiles.map((file) =>
                            file._id === fileId
                                ? { ...file, content:result.content }
                                : file
                        )
                    );

                    setSelectedFile((previousFile) =>
                        previousFile?._id === fileId
                            ? { ...previousFile, content:result.content }
                            : previousFile
                    );

                    window.setTimeout(() => {
                        applyingRemoteRef.current = false;
                    },0);
                }
            });
        });

        socket.on("connect_error", () => {
            setCollaborationStatus("Live collaboration unavailable");
        });

        socket.on("disconnect", () => {
            setCollaborationStatus("Disconnected");
        });

        socket.on("file:changed", (change) => {
            if(change.fileId !== fileId)
                return;

            applyingRemoteRef.current = true;

            setContent(change.content);
            setDirty(false);

            setFiles((previousFiles) =>
                previousFiles.map((file) =>
                    file._id === fileId
                        ? { ...file, content:change.content }
                        : file
                )
            );

            setSelectedFile((previousFile) =>
                previousFile?._id === fileId
                    ? { ...previousFile, content:change.content }
                    : previousFile
            );

            window.setTimeout(() => {
                applyingRemoteRef.current = false;
            },0);
        });

        return () => {
            if(changeTimerRef.current)
            {
                window.clearTimeout(changeTimerRef.current);
                changeTimerRef.current = null;
            }

            socket.disconnect();

            if(socketRef.current === socket)
                socketRef.current = null;
        };
    },[activeFileId]);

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

            setFiles((previousFiles) => [
                ...previousFiles,
                data.file
            ]);

            setSelectedFile(data.file);
            setContent(data.file.content || "");
            setDirty(false);
            setMessage("File created successfully");
            clearExecution();
        }
        catch
        {
            setMessage("Unable to connect to server");
        }
    };

    const openFile = (file) => {
        if(dirty)
        {
            if(!window.confirm("Discard unsaved changes and open another file?"))
                return;
        }

        setSelectedFile(file);
        setContent(file.content || "");
        setDirty(false);
        setMessage("");
        clearExecution();
    };

    const saveFile = useCallback(async () => {
        if(!selectedFile || !dirty || saving)
            return;

        setSaving(true);
        setMessage("Saving...");

        try
        {
            const response = await fetch(
                `http://localhost:5000/api/files/${selectedFile._id}`,
                {
                    method:"PUT",
                    headers:{
                        ...getHeaders(),
                        "Content-Type":"application/json"
                    },
                    body:JSON.stringify({ content })
                }
            );

            const data = await response.json();

            if(!response.ok)
            {
                setMessage(data.message || "Unable to save file");
                return;
            }

            setFiles((previousFiles) =>
                previousFiles.map((file) =>
                    file._id === selectedFile._id ? data.file : file
                )
            );

            setSelectedFile(data.file);
            setDirty(false);
            setMessage("All changes saved");
        }
        catch
        {
            setMessage("Unable to connect to server");
        }
        finally
        {
            setSaving(false);
        }
    },[selectedFile,content,dirty,saving]);

    useEffect(() => {
        if(!dirty || !selectedFile)
            return;

        const timeout = setTimeout(() => {
            saveFile();
        },5000);

        return () => clearTimeout(timeout);
    },[content,dirty,selectedFile,saveFile]);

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

            setFiles((previousFiles) =>
                previousFiles.map((file) =>
                    file._id === selectedFile._id ? data.file : file
                )
            );

            setSelectedFile(data.file);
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

        if(dirty)
        {
            setMessage("Save or discard your unsaved changes before deleting this file.");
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

            setFiles((previousFiles) =>
                previousFiles.filter((file) => file._id !== selectedFile._id)
            );

            setSelectedFile(null);
            setContent("");
            setDirty(false);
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
                        code:content,
                        language:selectedFile.language,
                        input
                    })
                }
            );

            const data = await response.json();

            setOutput(data.output || "");
            setExecutionError(
                data.message || data.error || ""
            );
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
                <Link to="/dashboard" className="logo">CodeWeave</Link>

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
                        {saving ? "Saving..." : "Save File"}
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
                            ) : files.map((file) => (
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
                            {selectedFile ? (
                                <>
                                    <div className="ide-editor-header">
                                        <div>
                                            <span className="ide-file-indicator"></span>
                                            <span>{selectedFile.name}</span>
                                        </div>

                                        <span className="ide-language">
                                            {saving
                                                ? "Saving..."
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
                                            onChange={(value) => {
                                                const nextContent = value ?? "";

                                                setContent(nextContent);
                                                setDirty(true);
                                                setMessage("Unsaved changes");
                                                clearExecution();

                                                if(
                                                    !applyingRemoteRef.current &&
                                                    socketRef.current?.connected
                                                )
                                                {
                                                    if(changeTimerRef.current)
                                                    {
                                                        window.clearTimeout(changeTimerRef.current);
                                                    }

                                                    changeTimerRef.current = window.setTimeout(() => {
                                                        socketRef.current?.emit(
                                                            "file:change",
                                                            {
                                                                fileId:activeFileId,
                                                                content:nextContent
                                                            },
                                                            (result) => {
                                                                if(result?.error)
                                                                    setCollaborationStatus(result.error);
                                                            }
                                                        );
                                                    },120);
                                                }
                                            }}
                                            theme="vs-dark"
                                            options={{
                                                minimap:{ enabled:false },
                                                fontSize:14,
                                                automaticLayout:true,
                                                scrollBeyondLastLine:false,
                                                padding:{ top:14 },
                                                lineNumbers:"on",
                                                renderLineHighlight:"all",
                                                fontFamily:"'JetBrains Mono', monospace"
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
                                            onChange={(event) => setInput(event.target.value)}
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
                                            {output || (running
                                                ? "Executing your program..."
                                                : "Program output will appear here.")}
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
