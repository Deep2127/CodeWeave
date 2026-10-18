
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";

function Room()
{
    const { roomId } = useParams();
    const [room,setRoom] = useState(null);
    const [projects,setProjects] = useState([]);
    const [message,setMessage] = useState("");
    const [loading,setLoading] = useState(true);

    const fetchRoomData = async () => {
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
                `http://localhost:5000/api/rooms/${roomId}`,
                { headers }
            );

            const roomData = await roomResponse.json();

            if(!roomResponse.ok)
            {
                setMessage(roomData.message || "Unable to load room");
                return;
            }

            setRoom(roomData.room);

            const projectResponse = await fetch(
                `http://localhost:5000/api/projects/${roomId}`,
                { headers }
            );

            const projectData = await projectResponse.json();

            if(!projectResponse.ok)
            {
                setMessage(projectData.message || "Unable to load projects");
                return;
            }

            setProjects(projectData.projects);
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

    useEffect(() => {
        fetchRoomData();
    },[roomId]);

    const createProject = async () => {
        const name = prompt("Enter project name");

        if(!name || !name.trim())
            return;

        try
        {
            const token = localStorage.getItem("token");

            const response = await fetch(
                "http://localhost:5000/api/projects",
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
        catch(error)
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
