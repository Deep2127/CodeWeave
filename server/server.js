
const express = require("express");
const http = require("http");
const cors = require("cors");
const fetch = global.fetch;
const mongoose = require("mongoose");
const path = require("path");
require("dotenv").config({ path:path.resolve(__dirname,"..",".env") });

const connectDB = require("./config/db");
const { corsOptions } = require("./config/cors");
const authRoutes = require("./routes/authRoutes");
const roomRoutes = require("./routes/roomRoutes");
const projectRoutes = require("./routes/projectRoutes");
const fileRoutes = require("./routes/fileRoutes");
const authMiddleware = require("./middleware/authMiddleware");
const attachCollaborationSockets = require("./sockets/collaborationSocket");

const app = express();
const httpServer = http.createServer(app);
const { io,flushPendingSaves } = attachCollaborationSockets(httpServer);

app.set("io",io);

app.use(cors(corsOptions));
app.use(express.json({ limit:"128kb" }));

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
    const { code,language,input = "" } = req.body;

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
            message:"Unsupported programming language",
            status:"failed",
            errorType:"validation"
        });
    }

    if(typeof code !== "string" || code.trim().length === 0)
    {
        return res.status(400).json({
            message:"Code is required",
            status:"failed",
            errorType:"validation"
        });
    }

    if(typeof input !== "string" || input.length > 10000)
    {
        return res.status(400).json({
            message:"Input must be text no longer than 10000 characters",
            status:"failed",
            errorType:"validation"
        });
    }

    const executionServiceUrl = (
        process.env.EXECUTION_SERVICE_URL || "http://127.0.0.1:5001"
    ).replace(/\/+$/,"" );
    const timeoutMs = Number(process.env.EXECUTION_PROXY_TIMEOUT_MS || 15000);
    const controller = new AbortController();
    const timeout = setTimeout(() =>
    {
        controller.abort();
    },timeoutMs);

    try
    {
        const headers = {
            "Content-Type":"application/json"
        };

        if(process.env.EXECUTION_SERVICE_TOKEN)
            headers.Authorization = `Bearer ${process.env.EXECUTION_SERVICE_TOKEN}`;

        const executionResponse = await fetch(
            `${executionServiceUrl}/execute`,
            {
                method:"POST",
                headers,
                body:JSON.stringify({
                    code,
                    language,
                    input
                }),
                signal:controller.signal
            }
        );

        const responseText = await executionResponse.text();

        let result;

        try
        {
            result = JSON.parse(responseText);
        }
        catch
        {
            console.error("Invalid response from execution service:",responseText);

            return res.status(502).json({
                stdout:"",
                stderr:"",
                output:"",
                error:"Invalid response from execution service.",
                message:"The execution service returned an invalid response.",
                errorType:"execution_service",
                status:"failed",
                timedOut:false,
                exitCode:1
            });
        }

        return res.status(executionResponse.status).json(result);
    }
    catch(error)
    {
        if(error.name === "AbortError")
        {
            return res.status(408).json({
                stdout:"",
                stderr:"",
                output:"",
                error:"Execution request timed out.",
                message:"The execution service did not respond within 15 seconds.",
                errorType:"timeout",
                status:"timed_out",
                timedOut:true,
                exitCode:124
            });
        }

        console.error("Code execution request failed:",error.message);

        return res.status(502).json({
            stdout:"",
            stderr:"",
            output:"",
                error:"Unable to connect to the execution service.",
                message:"Check that EXECUTION_SERVICE_URL is reachable.",
            errorType:"execution_service",
            status:"failed",
            timedOut:false,
            exitCode:1
        });
    }
    finally
    {
        clearTimeout(timeout);
    }
});

function validateEnvironment()
{
    if(!process.env.MONGODB_URI)
        throw new Error("MONGODB_URI must be set");

    if(
        !process.env.JWT_SECRET ||
        Buffer.byteLength(process.env.JWT_SECRET,"utf8") < 32 ||
        process.env.JWT_SECRET.startsWith("replace-")
    )
    {
        throw new Error("JWT_SECRET must be a non-placeholder value of at least 32 bytes");
    }

    if(
        process.env.NODE_ENV === "production" &&
        (
            !process.env.EXECUTION_SERVICE_TOKEN ||
            Buffer.byteLength(process.env.EXECUTION_SERVICE_TOKEN,"utf8") < 32 ||
            process.env.EXECUTION_SERVICE_TOKEN.startsWith("replace-")
        )
    )
    {
        throw new Error("EXECUTION_SERVICE_TOKEN must be a non-placeholder value of at least 32 bytes in production");
    }

    const timeoutMs = Number(process.env.EXECUTION_PROXY_TIMEOUT_MS || 15000);

    if(!Number.isInteger(timeoutMs) || timeoutMs < 1000)
        throw new Error("EXECUTION_PROXY_TIMEOUT_MS must be an integer of at least 1000");

    const executionServiceUrl = process.env.EXECUTION_SERVICE_URL || "http://127.0.0.1:5001";
    const parsedExecutionUrl = new URL(executionServiceUrl);

    if(!["http:","https:"].includes(parsedExecutionUrl.protocol))
        throw new Error("EXECUTION_SERVICE_URL must use HTTP or HTTPS");
}

async function startServer()
{
    validateEnvironment();
    await connectDB();

    const port = Number(process.env.PORT || 5000);

    if(!Number.isInteger(port) || port < 1 || port > 65535)
        throw new Error("PORT must be a valid TCP port");

    await new Promise((resolve,reject) => {
        const onError = error => {
            httpServer.off("listening",onListening);
            reject(error);
        };
        const onListening = () => {
            httpServer.off("error",onError);
            resolve();
        };

        httpServer.once("error",onError);
        httpServer.once("listening",onListening);
        httpServer.listen(port);
    });

    console.log(`Server running on port ${port}`);
}

let shuttingDown = false;

async function shutdown(signal)
{
    if(shuttingDown)
        return;

    shuttingDown = true;
    console.log(`Received ${signal}; shutting down`);

    const forceExitTimer = setTimeout(() => {
        console.error("Graceful shutdown timed out");
        process.exit(1);
    },10000);
    forceExitTimer.unref();

    try
    {
        await new Promise(resolve => io.close(resolve));
        await flushPendingSaves();
        await mongoose.disconnect();
        clearTimeout(forceExitTimer);
        console.log("Shutdown complete");
    }
    catch(error)
    {
        console.error("Graceful shutdown failed:",error.message);
        process.exitCode = 1;
    }
}

process.once("SIGINT",() => shutdown("SIGINT"));
process.once("SIGTERM",() => shutdown("SIGTERM"));

startServer().catch(error => {
    console.error("Server startup failed:",error.message);
    process.exitCode = 1;
});
