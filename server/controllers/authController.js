const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/User");

const register = async (req, res) => {
    try {
        const { username, email, password } = req.body;

        if(
            typeof username !== "string" ||
            typeof email !== "string" ||
            typeof password !== "string"
        ) {
            return res.status(400).json({
                message: "Username, email, and password are required"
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
                message: "Use a 3–32 character username, a valid email address, and a password of 8–72 bytes"
            });
        }

        const existingUser = await User.findOne({
            $or: [{ username:normalizedUsername }, { email:normalizedEmail }]
        });

        if (existingUser) {
            return res.status(409).json({
                message: "Username or email already exists"
            });
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        const user = await User.create({
            username:normalizedUsername,
            email:normalizedEmail,
            password: hashedPassword
        });

        res.status(201).json({
            message: "User registered successfully",
            user: {
                id: user._id,
                username: user.username,
                email: user.email
            }
        });
    } catch (error) {
        if(error.code === 11000)
        {
            return res.status(409).json({
                message: "Username or email already exists"
            });
        }

        res.status(500).json({
            message: "Server error"
        });
    }
};

const login = async (req, res) => {
    try {
        const { email, password } = req.body;

        if(
            typeof email !== "string" ||
            typeof password !== "string" ||
            email.trim().length > 254 ||
            Buffer.byteLength(password,"utf8") > 72
        )
        {
            return res.status(400).json({
                message: "Email and password are required"
            });
        }

        const user = await User.findOne({ email:email.trim().toLowerCase() });

        if (!user || !(await bcrypt.compare(password, user.password))) {
            return res.status(401).json({
                message: "Invalid email or password"
            });
        }

        const token = jwt.sign(
            { userId: user._id },
            process.env.JWT_SECRET,
            { expiresIn: "1d" }
        );

        res.json({
            message: "Login successful",
            token,
            user: {
                id: user._id,
                username: user.username,
                email: user.email
            }
        });
    } catch (error) {
        res.status(500).json({
            message: "Server error"
        });
    }
};

const getMe = async (req, res) => {
    try {
        const user = await User.findById(req.userId).select("-password");

        if (!user) {
            return res.status(404).json({
                message: "User not found"
            });
        }

        res.json(user);
    } catch (error) {
        res.status(500).json({
            message: "Server error"
        });
    }
};

module.exports = {register,login,getMe};
