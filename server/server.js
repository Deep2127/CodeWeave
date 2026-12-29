
const express = require("express");
const http = require("http");
const cors = require("cors");
const fetch = global.fetch;
require("dotenv").config();

const connectDB = require("./config/db");
const authRoutes = require("./routes/authRoutes");
const roomRoutes = require("./routes/roomRoutes");
const projectRoutes = require("./routes/projectRoutes");
const fileRoutes = require("./routes/fileRoutes");
const authMiddleware = require("./middleware/authMiddleware");
const attachCollaborationSockets = require("./sockets/collaborationSocket");

const app = express();
const httpServer = http.createServer(app);

const io = attachCollaborationSockets(httpServer);

app.set("io",io);

app.use(cors());
app.use(express.json({ limit:"64kb" }));

app.use("/api/auth",authRoutes);
app.use("/api/rooms",roomRoutes);
app.use("/api/projects",projectRoutes);
app.use("/api/files",fileRoutes);

app.get("/",(req,res) =>
{
    res.json({
        message:"CodeWeave API is running"
    });
});

app.post("/api/execute",authMiddleware,async (req,res) =>
{
    const { code, language, input = "" } = req.body;

    const supportedLanguages = [
        "c",
        "cpp",
        "java",
        "python",
        "javascript"
    ];

    if(!supportedLanguages.includes(language))
    {
        return res.status(400).json({
            message:"Unsupported programming language"
        });
    }

    if(typeof code !== "string" || code.length === 0)
    {
        return res.status(400).json({
            message:"Code is required"
        });
    }

    if(typeof input !== "string" || input.length > 10000)
    {
        return res.status(400).json({
            message:"Input must be text no longer than 10000 characters"
        });
    }

    try
    {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(),12000);

        let executionResponse;

        try
        {
            executionResponse = await fetch(
                "http://127.0.0.1:5001/execute",
                {
                    method:"POST",
                    headers:{
                        "Content-Type":"application/json"
                    },
                    body:JSON.stringify({
                        code,
                        language,
                        input
                    }),
                    signal:controller.signal
                }
            );
        }
        finally
        {
            clearTimeout(timeout);
        }

        const result = await executionResponse.json();

        return res.status(executionResponse.status).json(result);
    }
    catch(error)
    {
        if(error.name === "AbortError")
        {
            return res.status(408).json({
                message:"Code execution timed out"
            });
        }

        console.error("Code execution request failed:",error.message);

        return res.status(502).json({
            message:"Unable to reach the execution service. Make sure it is running on port 5001."
        });
    }
});

const PORT = process.env.PORT || 5000;

connectDB();

httpServer.listen(PORT,() =>
{
    console.log(`Server running on port ${PORT}`);
});
