
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { loginUser } from "../services/authService";

function Login()
{
    const [email,setEmail]=useState("");
    const [password,setPassword]=useState("");
    const [message,setMessage]=useState("");
    const navigate=useNavigate();

    const handleSubmit = async (event) =>
    {
        event.preventDefault();

        try
        {
            const data = await loginUser({
                email,
                password
            });

            if(data.token)
            {
                localStorage.setItem("token",data.token);
                navigate("/dashboard",{ replace:true });
            }
            else
                setMessage(data.message);
        }
        catch
        {
            setMessage("Unable to connect to server");
        }
    };

    return (
        <div className="auth-page">
            <div className="auth-card">
                <h1>Welcome back</h1>
                <p>Log in to your CodeWeave account.</p>

                <form onSubmit={handleSubmit}>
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
                        Login
                    </button>
                </form>

                {message && <p>{message}</p>}
            </div>
        </div>
    );
}

export default Login;
