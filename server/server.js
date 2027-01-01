
const express = require("express");
const http = require("http");
const cors = require("cors");
const dotenv = require("dotenv");
const connectDB = require("./config/db");
const { corsOptions } = require("./config/cors");

dotenv.config();

const authRoutes = require("./routes/authRoutes");
const roomRoutes = require("./routes/roomRoutes");
const projectRoutes = require("./routes/projectRoutes");
const fileRoutes = require("./routes/fileRoutes");
const authMiddleware = require("./middleware/authMiddleware");
const attachCollaborationSockets = require("./sockets/collaborationSocket");

const requiredEnvironmentVariables = [
    "MONGODB_URI",
    "JWT_SECRET"
];

for(const variable of requiredEnvironmentVariables)
{
    if(!process.env[variable])
    {
        console.error(`Missing required environment variable: ${variable}`);
        process.exit(1);
    }
}

if(process.env.JWT_SECRET.length < 32)
{
    console.error("JWT_SECRET must be at least 32 characters long");
    process.exit(1);
}

const PORT = Number(process.env.PORT) || 5000;
const EXECUTION_SERVICE_URL = process.env.EXECUTION_SERVICE_URL || "http://127.0.0.1:5001";
const EXECUTION_PROXY_TIMEOUT_MS = Number(process.env.EXECUTION_PROXY_TIMEOUT_MS) || 15000;

const app = express();
const httpServer = http.createServer(app);

app.use(cors(corsOptions));
app.use(express.json({ limit:"64kb" }));

app.get("/",(req,res) => {
    res.json({
        message:"CodeWeave API is running"
    });
});

app.use("/api/auth",authRoutes);
app.use("/api/rooms",roomRoutes);
app.use("/api/projects",projectRoutes);
app.use("/api/files",fileRoutes);

app.post(
    "/api/execute",
    authMiddleware,
    async (req,res) => {
        const controller = new AbortController();

        const timeout = setTimeout(() => {
            controller.abort();
        },EXECUTION_PROXY_TIMEOUT_MS);

        try
        {
            const token = process.env.EXECUTION_SERVICE_TOKEN;

            const headers = {
                "Content-Type":"application/json"
            };

            if(token)
                headers.Authorization = `Bearer ${token}`;

            const response = await fetch(
                `${EXECUTION_SERVICE_URL}/execute`,
                {
                    method:"POST",
                    headers,
                    body:JSON.stringify(req.body),
                    signal:controller.signal
                }
            );

            const result = await response.json();

            res.status(response.status).json(result);
        }
        catch(error)
        {
            if(error.name === "AbortError")
            {
                return res.status(504).json({
                    output:"",
                    error:`Execution service request timed out after ${EXECUTION_PROXY_TIMEOUT_MS}ms`,
                    status:"timeout"
                });
            }

            console.error("Execution proxy failed:",error.message);

            res.status(502).json({
                output:"",
                error:"Execution service is unavailable",
                status:"service_error"
            });
        }
        finally
        {
            clearTimeout(timeout);
        }
    }
);

const {
    io,
    flushPendingSaves,
    cleanupFile
} = attachCollaborationSockets(httpServer);

app.set("io",io);
app.set("cleanupCollaborativeFile",cleanupFile);

let isShuttingDown = false;

async function shutdown(signal)
{
    if(isShuttingDown)
        return;

    isShuttingDown = true;

    console.log(`${signal} received. Shutting down CodeWeave...`);

    const forceExit = setTimeout(() => {
        console.error("Graceful shutdown timed out");
        process.exit(1);
    },10000);

    forceExit.unref();

    try
    {
        await flushPendingSaves();

        await new Promise(resolve => {
            io.close(() => resolve());
        });

        await new Promise(resolve => {
            httpServer.close(() => resolve());
        });

        console.log("CodeWeave shut down successfully");

        clearTimeout(forceExit);
        process.exit(0);
    }
    catch(error)
    {
        console.error("Shutdown failed:",error.message);

        clearTimeout(forceExit);
        process.exit(1);
    }
}

process.on("SIGINT",() => shutdown("SIGINT"));
process.on("SIGTERM",() => shutdown("SIGTERM"));

async function startServer()
{
    try
    {
        await connectDB();

        httpServer.listen(PORT,() => {
            console.log(`Server running on port ${PORT}`);
        });
    }
    catch(error)
    {
        console.error("Failed to start server:",error.message);
        process.exit(1);
    }
}

startServer();
