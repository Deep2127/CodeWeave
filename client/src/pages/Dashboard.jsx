
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

function Dashboard()
{
    const [rooms,setRooms] = useState([]);
    const [message,setMessage] = useState("");

    useEffect(() => {
        const fetchRooms = async () => {
            try
            {
                const token = localStorage.getItem("token");

                if(!token)
                {
                    window.location.href = "/login";
                    return;
                }

                const response = await fetch(
                    "http://localhost:5000/api/rooms",
                    {
                        headers:{
                            Authorization:`Bearer ${token}`
                        }
                    }
                );

                const data = await response.json();

                if(response.ok)
                    setRooms(data.rooms);
                else
                    setMessage(data.message);
            }
            catch(error)
            {
                setMessage("Unable to connect to server");
            }
        };

        fetchRooms();
    },[]);

    const createRoom = async () => {
        const name = prompt("Enter room name");

        if(!name || !name.trim())
            return;

        try
        {
            const token = localStorage.getItem("token");

            const response = await fetch(
                "http://localhost:5000/api/rooms",
                {
                    method:"POST",
                    headers:{
                        "Content-Type":"application/json",
                        Authorization:`Bearer ${token}`
                    },
                    body:JSON.stringify({ name:name.trim() })
                }
            );

            const data = await response.json();

            if(response.ok)
            {
                setRooms((previousRooms) => [
                    ...previousRooms,
                    {
                        roomId:data.room.roomId,
                        name:data.room.name,
                        role:"owner",
                        createdAt:data.room.createdAt
                    }
                ]);

                setMessage("Room created successfully");
            }
            else
                setMessage(data.message);
        }
        catch(error)
        {
            setMessage("Unable to connect to server");
        }
    };

    const joinRoom = async () => {
        const roomId = prompt("Enter room ID");

        if(!roomId || !roomId.trim())
            return;

        try
        {
            const token = localStorage.getItem("token");

            const response = await fetch(
                `http://localhost:5000/api/rooms/${encodeURIComponent(roomId.trim())}/join`,
                {
                    method:"POST",
                    headers:{
                        Authorization:`Bearer ${token}`
                    }
                }
            );

            const data = await response.json();

            if(response.ok)
            {
                setRooms((previousRooms) => [
                    ...previousRooms,
                    {
                        roomId:data.room.roomId,
                        name:data.room.name,
                        role:"member",
                        createdAt:data.room.createdAt
                    }
                ]);

                setMessage("Joined room successfully");
            }
            else
                setMessage(data.message);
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
                <h1>Your Rooms</h1>

                {message && <p>{message}</p>}

                {rooms.length === 0 ? (
                    <p>You haven't joined any rooms yet.</p>
                ) : (
                    <div className="room-list">
                        {rooms.map((room) => (
                            <Link
                                to={`/rooms/${room.roomId}`}
                                className="room-card"
                                key={room.roomId}
                            >
                                <h2>{room.name}</h2>
                                <p>Room ID: {room.roomId}</p>
                                <p>Role: {room.role}</p>
                            </Link>
                        ))}
                    </div>
                )}

                <div className="dashboard-actions">
                    <button onClick={createRoom}>
                        Create Room
                    </button>

                    <button onClick={joinRoom}>
                        Join Room
                    </button>
                </div>
            </main>
        </div>
    );
}

export default Dashboard;
