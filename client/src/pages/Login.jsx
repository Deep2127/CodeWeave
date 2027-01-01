
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { GoogleLogin } from "@react-oauth/google";
import {
    loginUser,
    googleLoginUser
} from "../services/authService";

function Login()
{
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
                setMessage(data.message || "Google login failed");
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
                setMessage(data.message || "Login failed");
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
                <h1>Welcome back</h1>
                <p>Log in to your CodeWeave account.</p>

                <div className="google-auth">
                    <GoogleLogin
                        onSuccess={handleGoogleSuccess}
                        onError={() => setMessage("Google login was unsuccessful")}
                        useOneTap={false}
                    />
                </div>

                <p className="auth-divider">OR</p>

                <form onSubmit={handleSubmit}>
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
                        {loading ? "Please wait..." : "Login"}
                    </button>
                </form>

                {message && <p>{message}</p>}
            </div>
        </div>
    );
}

export default Login;
