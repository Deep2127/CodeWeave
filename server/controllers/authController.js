
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const { OAuth2Client } = require("google-auth-library");
const User = require("../models/User");

const googleClient = new OAuth2Client();

const generateToken = (user) => {
    return jwt.sign(
        { userId:user._id },
        process.env.JWT_SECRET,
        { expiresIn:"1d" }
    );
};

const generateUsername = async (name,email) => {
    let base = String(name || email.split("@")[0])
        .toLowerCase()
        .replace(/[^a-z0-9_]/g,"")
        .slice(0,24);

    if(base.length < 3)
        base = "user" + base;

    let username = base;

    while(await User.exists({ username }))
    {
        username = `${base.slice(0,20)}${crypto.randomBytes(3).toString("hex")}`;
    }

    return username;
};

const register = async (req,res) => {
    try
    {
        const { username,email,password } = req.body;

        if(
            typeof username !== "string" ||
            typeof email !== "string" ||
            typeof password !== "string"
        )
        {
            return res.status(400).json({
                message:"Username, email, and password are required"
            });
        }

        const normalizedUsername = username.trim();
        const normalizedEmail = email.trim().toLowerCase();
        const passwordBytes = Buffer.byteLength(password,"utf8");

        if(
            normalizedUsername.length < 3 ||
            normalizedUsername.length > 32 ||
            normalizedEmail.length > 254 ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) ||
            passwordBytes < 8 ||
            passwordBytes > 72
        )
        {
            return res.status(400).json({
                message:"Use a 3–32 character username, a valid email address, and a password of 8–72 bytes"
            });
        }

        const existingUser = await User.findOne({
            $or:[
                { username:normalizedUsername },
                { email:normalizedEmail }
            ]
        });

        if(existingUser)
        {
            return res.status(409).json({
                message:"Username or email already exists"
            });
        }

        const hashedPassword = await bcrypt.hash(password,10);

        const user = await User.create({
            username:normalizedUsername,
            email:normalizedEmail,
            password:hashedPassword
        });

        res.status(201).json({
            message:"User registered successfully",
            user:{
                id:user._id,
                username:user.username,
                email:user.email
            }
        });
    }
    catch(error)
    {
        if(error.code === 11000)
        {
            return res.status(409).json({
                message:"Username or email already exists"
            });
        }

        console.error("Registration error:",error);

        res.status(500).json({
            message:"Server error"
        });
    }
};

const login = async (req,res) => {
    try
    {
        const { email,password } = req.body;

        if(
            typeof email !== "string" ||
            typeof password !== "string" ||
            email.trim().length > 254 ||
            Buffer.byteLength(password,"utf8") > 72
        )
        {
            return res.status(400).json({
                message:"Email and password are required"
            });
        }

        const user = await User.findOne({
            email:email.trim().toLowerCase()
        }).select("+password");

        if(
            !user ||
            !user.password ||
            !(await bcrypt.compare(password,user.password))
        )
        {
            return res.status(401).json({
                message:"Invalid email or password"
            });
        }

        const token = generateToken(user);

        res.json({
            message:"Login successful",
            token,
            user:{
                id:user._id,
                username:user.username,
                email:user.email
            }
        });
    }
    catch(error)
    {
        console.error("Login error:",error);

        res.status(500).json({
            message:"Server error"
        });
    }
};

const googleLogin = async (req,res) => {
    try
    {
        const { credential } = req.body;

        if(typeof credential !== "string" || !credential)
        {
            return res.status(400).json({
                message:"Google credential is required"
            });
        }

        const clientId = process.env.GOOGLE_CLIENT_ID;

        if(!clientId)
        {
            console.error("GOOGLE_CLIENT_ID is not configured");

            return res.status(500).json({
                message:"Google authentication is not configured"
            });
        }

        const ticket = await googleClient.verifyIdToken({
            idToken:credential,
            audience:clientId
        });

        const payload = ticket.getPayload();

        if(
            !payload ||
            !payload.sub ||
            !payload.email ||
            payload.email_verified !== true
        )
        {
            return res.status(401).json({
                message:"Google account verification failed"
            });
        }

        const normalizedEmail = payload.email.trim().toLowerCase();

        let user = await User.findOne({
            googleId:payload.sub
        });

        if(!user)
        {
            user = await User.findOne({
                email:normalizedEmail
            });

            if(user)
            {
                user.googleId = payload.sub;
                await user.save();
            }
            else
            {
                const username = await generateUsername(
                    payload.name,
                    normalizedEmail
                );

                user = await User.create({
                    username,
                    email:normalizedEmail,
                    googleId:payload.sub
                });
            }
        }

        const token = generateToken(user);

        res.json({
            message:"Google login successful",
            token,
            user:{
                id:user._id,
                username:user.username,
                email:user.email
            }
        });
    }
    catch(error)
    {
        if(error.code === 11000)
        {
            return res.status(409).json({
                message:"An account with these details already exists. Please try again."
            });
        }

        console.error("Google authentication error:",error);

        res.status(401).json({
            message:"Google authentication failed. Please try again."
        });
    }
};

const getMe = async (req,res) => {
    try
    {
        const user = await User.findById(req.userId).select("-password");

        if(!user)
        {
            return res.status(404).json({
                message:"User not found"
            });
        }

        res.json(user);
    }
    catch(error)
    {
        res.status(500).json({
            message:"Server error"
        });
    }
};

module.exports = {
    register,
    login,
    googleLogin,
    getMe
};
