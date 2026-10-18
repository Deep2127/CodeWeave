
import { useEffect, useState, useCallback } from "react";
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

    const getHeaders = () => ({
        Authorization:`Bearer ${localStorage.getItem("token")}`
    });

    useEffect(() => {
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
                    setMessage(data.message || "Unable to load files");
                    return;
                }

                setFiles(data.files);
            }
            catch(error)
            {
                setMessage("Unable to connect to server");
            }
            finally
            {
                setLoading(false);
            }
        };

        fetchFiles();
    },[projectId]);

    const createFile = async () => {
        const name = prompt("Enter file name, including extension");

        if(!name || !name.trim())
            return;

        const extension = name.trim().split(".").pop().toLowerCase();

        const languages = {
            c:"c", h:"c", cpp:"cpp", cc:"cpp", cxx:"cpp",
            hpp:"cpp", java:"java", py:"python", js:"javascript",
            jsx:"javascript", ts:"typescript", tsx:"typescript",
            html:"html", css:"css", json:"json", txt:"plaintext"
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

            setFiles((previousFiles) => [...previousFiles,data.file]);
            setSelectedFile(data.file);
            setContent(data.file.content || "");
            setDirty(false);
            setMessage("File created successfully");
            clearExecution();
        }
        catch(error)
        {
            setMessage("Unable to connect to server");
        }
    };

    const clearExecution = () => {
        setOutput("");
        setExecutionError("");
        setExitCode(null);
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
        catch(error)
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
        catch(error)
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
        catch(error)
        {
            setMessage("Unable to connect to server");
        }
    };

    const runCode = async () => {
        if(!selectedFile)
            return;

        if(selectedFile.language !== "cpp")
        {
            setExecutionError(
                "Only C++ files are supported by the execution service currently."
            );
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
                        language:"cpp",
                        input
                    })
                }
            );

            const data = await response.json();

            if(!response.ok)
            {
                setExecutionError(
                    data.message || "Code execution failed"
                );
                setMessage("Execution failed");
                return;
            }

            setOutput(data.output || "");
            setExecutionError(data.error || "");
            setExitCode(data.exitCode ?? null);
            setMessage(
                data.exitCode === 0
                    ? "Execution completed"
                    : "Execution finished with errors"
            );
        }
        catch(error)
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
            cpp:"cpp", c:"c", java:"java", python:"python",
            javascript:"javascript", typescript:"typescript",
            html:"html", css:"css", json:"json", plaintext:"plaintext"
        };

        return languages[language] || "plaintext";
    };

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

            <main className="dashboard-content">
                <Link to="/dashboard">← Back to Dashboard</Link>

                <h1>Code Editor</h1>
                <p>Project ID: {projectId}</p>

                <div className="dashboard-actions">
                    <button onClick={createFile}>Create File</button>

                    <button
                        onClick={saveFile}
                        disabled={!selectedFile || !dirty || saving}
                    >
                        {saving ? "Saving..." : "Save File"}
                    </button>

                    <button
                        onClick={renameFile}
                        disabled={!selectedFile}
                    >
                        Rename File
                    </button>

                    <button
                        onClick={deleteFile}
                        disabled={!selectedFile}
                    >
                        Delete File
                    </button>

                    <button
                        onClick={runCode}
                        disabled={!selectedFile || running}
                    >
                        {running ? "Running..." : "▶ Run Code"}
                    </button>
                </div>

                {message && <p>{message}</p>}

                {loading ? (
                    <p>Loading files...</p>
                ) : (
                    <div
                        style={{
                            display:"grid",
                            gridTemplateColumns:"220px minmax(0,1fr)",
                            gap:"16px",
                            marginTop:"20px",
                            minHeight:"450px"
                        }}
                    >
                        <aside
                            style={{
                                background:"#151821",
                                border:"1px solid #343947",
                                borderRadius:"8px",
                                padding:"12px"
                            }}
                        >
                            <h3>Files</h3>

                            {files.length === 0 ? (
                                <p>No files yet.</p>
                            ) : files.map((file) => (
                                <button
                                    key={file._id}
                                    onClick={() => openFile(file)}
                                    style={{
                                        display:"block",
                                        width:"100%",
                                        textAlign:"left",
                                        marginTop:"8px",
                                        padding:"10px",
                                        borderRadius:"5px",
                                        border:"1px solid #343947",
                                        background:selectedFile?._id === file._id
                                            ? "#343947" : "#1c202b",
                                        color:"#ffffff"
                                    }}
                                >
                                    {file.name}
                                </button>
                            ))}
                        </aside>

                        <section
                            style={{
                                minWidth:0,
                                border:"1px solid #343947",
                                borderRadius:"8px",
                                overflow:"hidden"
                            }}
                        >
                            {selectedFile ? (
                                <>
                                    <div
                                        style={{
                                            display:"flex",
                                            justifyContent:"space-between",
                                            alignItems:"center",
                                            padding:"12px",
                                            background:"#151821",
                                            color:"#ffffff"
                                        }}
                                    >
                                        <span>{selectedFile.name}</span>
                                        <span>
                                            {saving ? "Saving..." : dirty
                                                ? "Unsaved changes"
                                                : selectedFile.language}
                                        </span>
                                    </div>

                                    <Editor
                                        height="450px"
                                        language={getEditorLanguage(selectedFile.language)}
                                        value={content}
                                        onChange={(value) => {
                                            setContent(value ?? "");
                                            setDirty(true);
                                            setMessage("Unsaved changes");
                                            clearExecution();
                                        }}
                                        theme="vs-dark"
                                        options={{
                                            minimap:{ enabled:false },
                                            fontSize:14,
                                            automaticLayout:true,
                                            scrollBeyondLastLine:false
                                        }}
                                    />

                                    <div
                                        style={{
                                            padding:"14px",
                                            background:"#151821",
                                            borderTop:"1px solid #343947",
                                            color:"#ffffff"
                                        }}
                                    >
                                        <h3 style={{ marginTop:0 }}>Program Input (stdin)</h3>

                                        <textarea
                                            value={input}
                                            onChange={(event) => setInput(event.target.value)}
                                            placeholder={"Enter input for your program here...\nExample:\n5"}
                                            rows={4}
                                            style={{
                                                boxSizing:"border-box",
                                                width:"100%",
                                                padding:"10px",
                                                resize:"vertical",
                                                background:"#0d1017",
                                                color:"#ffffff",
                                                border:"1px solid #343947",
                                                borderRadius:"5px",
                                                fontFamily:"monospace"
                                            }}
                                        />

                                        <div
                                            style={{
                                                display:"flex",
                                                alignItems:"center",
                                                justifyContent:"space-between",
                                                flexWrap:"wrap",
                                                gap:"10px",
                                                marginTop:"12px"
                                            }}
                                        >
                                            <h3 style={{ margin:0 }}>Output</h3>

                                            <button
                                                onClick={runCode}
                                                disabled={running}
                                            >
                                                {running ? "Running..." : "▶ Run Code"}
                                            </button>
                                        </div>

                                        {exitCode !== null && (
                                            <p>
                                                Exit code: {exitCode}
                                            </p>
                                        )}

                                        <pre
                                            style={{
                                                whiteSpace:"pre-wrap",
                                                overflowWrap:"anywhere",
                                                minHeight:"70px",
                                                maxHeight:"300px",
                                                overflowY:"auto",
                                                padding:"12px",
                                                background:"#0d1017",
                                                border:"1px solid #343947",
                                                borderRadius:"5px",
                                                color:"#d6f5d6"
                                            }}
                                        >
                                            {output || (running
                                                ? "Executing your program..."
                                                : "Program output will appear here.")}
                                        </pre>

                                        {executionError && (
                                            <>
                                                <h4 style={{ color:"#ff8b8b" }}>
                                                    Errors / Diagnostics
                                                </h4>

                                                <pre
                                                    style={{
                                                        whiteSpace:"pre-wrap",
                                                        overflowWrap:"anywhere",
                                                        maxHeight:"250px",
                                                        overflowY:"auto",
                                                        padding:"12px",
                                                        background:"#200f14",
                                                        border:"1px solid #71343e",
                                                        borderRadius:"5px",
                                                        color:"#ffb4b4"
                                                    }}
                                                >
                                                    {executionError}
                                                </pre>
                                            </>
                                        )}
                                    </div>
                                </>
                            ) : (
                                <div style={{ padding:"24px" }}>
                                    Select a file to start editing.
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
