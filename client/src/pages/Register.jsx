import { useState } from "react";
import { registerUser } from "../services/authService";

function Register()
{
    const [username,setUsername]=useState("");
    const [email,setEmail]=useState("");
    const [password,setPassword]=useState("");
    const [message,setMessage]=useState("");

    const handleSubmit = async (event) => {
        event.preventDefault();

        const data = await registerUser({
            username,
            email,
            password
        });

        if(data.user)
        {
            setMessage("Registration successful");
            setUsername("");
            setEmail("");
            setPassword("");
        }
        else
            setMessage(data.message);
    };

    return (
        <div className="auth-page">
            <div className="auth-card">
                <h1>Create your account</h1>
                <p>Join CodeWeave and start coding together.</p>

                <form onSubmit={handleSubmit}>
                    <input
                        type="text"
                        placeholder="Username"
                        value={username}
                        onChange={(event) => setUsername(event.target.value)}
                    />

                    <input
                        type="email"
                        placeholder="Email"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                    />

                    <input
                        type="password"
                        placeholder="Password"
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                    />

                    <button type="submit">
                        Register
                    </button>
                </form>

                {message && <p>{message}</p>}
            </div>
        </div>
    );
}

export default Register;