
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { GoogleLogin } from "@react-oauth/google";
import {
    registerUser,
    googleLoginUser
} from "../services/authService";

function Register()
{
    const [username,setUsername] = useState("");
    const [email,setEmail] = useState("");
    const [password,setPassword] = useState("");
    const [message,setMessage] = useState("");
    const [loading,setLoading] = useState(false);

    const navigate = useNavigate();

    const handleGoogleSuccess = async (response) => {
        try
        {
            setLoading(true);
            setMessage("");

            const data = await googleLoginUser(response.credential);

            if(data.token)
            {
                localStorage.setItem("token",data.token);
                navigate("/dashboard",{ replace:true });
            }
            else
                setMessage(data.message || "Google registration failed");
        }
        catch
        {
            setMessage("Unable to connect to server");
        }
        finally
        {
            setLoading(false);
        }
    };

    const handleSubmit = async (event) => {
        event.preventDefault();

        try
        {
            setLoading(true);
            setMessage("");

            const data = await registerUser({
                username,
                email,
                password
            });

            if(data.user)
            {
                setMessage("Registration successful. You can now log in.");
                setUsername("");
                setEmail("");
                setPassword("");
            }
            else
                setMessage(data.message || "Registration failed");
        }
        catch
        {
            setMessage("Unable to connect to server");
        }
        finally
        {
            setLoading(false);
        }
    };

    return (
        <div className="auth-page">
            <div className="auth-card">
                <h1>Create your account</h1>
                <p>Join CodeWeave and start coding together.</p>

                <div className="google-auth">
                    <GoogleLogin
                        onSuccess={handleGoogleSuccess}
                        onError={() => setMessage("Google registration was unsuccessful")}
                        useOneTap={false}
                    />
                </div>

                <p className="auth-divider">OR</p>

                <form onSubmit={handleSubmit}>
                    <input
                        type="text"
                        placeholder="Username"
                        value={username}
                        onChange={(event) => setUsername(event.target.value)}
                        required
                    />

                    <input
                        type="email"
                        placeholder="Email"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        required
                    />

                    <input
                        type="password"
                        placeholder="Password"
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        required
                    />

                    <button type="submit" disabled={loading}>
                        {loading ? "Please wait..." : "Register"}
                    </button>
                </form>

                {message && <p>{message}</p>}
            </div>
        </div>
    );
}

export default Register;
