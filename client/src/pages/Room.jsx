
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { API_BASE_URL } from "../services/apiConfig";

function Room()
{
    const { roomId } = useParams();

    const [room,setRoom] = useState(null);
    const [projects,setProjects] = useState([]);
    const [message,setMessage] = useState("");
    const [loading,setLoading] = useState(true);

    useEffect(() => {
        let cancelled = false;

        const fetchRoomData = async () => {
            setLoading(true);
            setMessage("");
            setRoom(null);
            setProjects([]);

            try
            {
                const token = localStorage.getItem("token");

                if(!token)
                {
                    window.location.href = "/login";
                    return;
                }

                const headers = {
                    Authorization:`Bearer ${token}`
                };

                const roomResponse = await fetch(
                    `${API_BASE_URL}/rooms/${roomId}`,
                    { headers }
                );

                const roomData = await roomResponse.json();

                if(!roomResponse.ok)
                {
                    if(!cancelled)
                        setMessage(roomData.message || "Unable to load room");

                    return;
                }

                if(cancelled)
                    return;

                setRoom(roomData.room);

                const projectResponse = await fetch(
                    `${API_BASE_URL}/projects/${roomId}`,
                    { headers }
                );

                const projectData = await projectResponse.json();

                if(!projectResponse.ok)
                {
                    if(!cancelled)
                        setMessage(projectData.message || "Unable to load projects");

                    return;
                }

                if(!cancelled)
                    setProjects(projectData.projects || []);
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

        fetchRoomData();

        return () => {
            cancelled = true;
        };
    },[roomId]);

    const createProject = async () => {
        const name = prompt("Enter project name");

        if(!name || !name.trim())
            return;

        try
        {
            const token = localStorage.getItem("token");

            if(!token)
            {
                window.location.href = "/login";
                return;
            }

            const response = await fetch(
                `${API_BASE_URL}/projects`,
                {
                    method:"POST",
                    headers:{
                        "Content-Type":"application/json",
                        Authorization:`Bearer ${token}`
                    },
                    body:JSON.stringify({
                        roomId,
                        name:name.trim()
                    })
                }
            );

            const data = await response.json();

            if(!response.ok)
            {
                setMessage(data.message || "Unable to create project");
                return;
            }

            setProjects((previousProjects) => [
                ...previousProjects,
                data.project
            ]);

            setMessage("Project created successfully");
        }
        catch
        {
            setMessage("Unable to connect to server");
        }
    };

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

            <main className="dashboard-content">
                <Link to="/dashboard">
                    ← Back to Dashboard
                </Link>

                {loading ? (
                    <p>Loading room...</p>
                ) : !room ? (
                    <p>{message || "Room not found"}</p>
                ) : (
                    <>
                        <h1>{room.name}</h1>
                        <p>Room ID: {room.roomId}</p>

                        <div className="dashboard-actions">
                            <button onClick={createProject}>
                                Create Project
                            </button>
                        </div>

                        {message && <p>{message}</p>}

                        <h2>Projects</h2>

                        {projects.length === 0 ? (
                            <p>No projects in this room yet.</p>
                        ) : (
                            <div className="room-list">
                                {projects.map((project) => (
                                    <Link
                                        to={`/projects/${project._id}`}
                                        className="room-card"
                                        key={project._id}
                                    >
                                        <h3>{project.name}</h3>

                                        <p>
                                            Created: {new Date(
                                                project.createdAt
                                            ).toLocaleDateString()}
                                        </p>

                                        <p>Open project →</p>
                                    </Link>
                                ))}
                            </div>
                        )}
                    </>
                )}
            </main>
        </div>
    );
}

export default Room;
