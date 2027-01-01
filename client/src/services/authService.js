
import { API_BASE_URL } from "./apiConfig";

export const registerUser = async (userData) => {
    const response = await fetch(`${API_BASE_URL}/auth/register`,{
        method:"POST",
        headers:{
            "Content-Type":"application/json"
        },
        body:JSON.stringify(userData)
    });

    return response.json();
};

export const loginUser = async (userData) => {
    const response = await fetch(`${API_BASE_URL}/auth/login`,{
        method:"POST",
        headers:{
            "Content-Type":"application/json"
        },
        body:JSON.stringify(userData)
    });

    return response.json();
};

export const googleLoginUser = async (credential) => {
    const response = await fetch(`${API_BASE_URL}/auth/google`,{
        method:"POST",
        headers:{
            "Content-Type":"application/json"
        },
        body:JSON.stringify({ credential })
    });

    return response.json();
};
