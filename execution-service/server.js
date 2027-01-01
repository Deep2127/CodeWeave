
const express = require("express");
const { execFile } = require("child_process");
const fs = require("fs/promises");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
require("dotenv").config({ path:path.resolve(__dirname,"..",".env") });

const app = express();
const PORT = process.env.EXECUTION_PORT || 5001;
const HOST = process.env.EXECUTION_HOST || "127.0.0.1";

const EXECUTION_TIMEOUT = 10000;
const MAX_CODE_SIZE = 64000;
const MAX_INPUT_SIZE = 10000;
const MAX_CONCURRENT_EXECUTIONS = Number(process.env.MAX_CONCURRENT_EXECUTIONS || 2);
let activeExecutions = 0;

if(!Number.isInteger(MAX_CONCURRENT_EXECUTIONS) || MAX_CONCURRENT_EXECUTIONS < 1)
    throw new Error("MAX_CONCURRENT_EXECUTIONS must be a positive integer");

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

app.use(express.json({ limit:"128kb" }));

function requireServiceToken(req,res,next)
{
    const expectedToken = process.env.EXECUTION_SERVICE_TOKEN;

    if(!expectedToken && process.env.NODE_ENV !== "production")
        return next();

    const authorization = req.get("authorization") || "";
    const suppliedToken = authorization.startsWith("Bearer ")
        ? authorization.slice(7)
        : "";
    const expectedBuffer = Buffer.from(expectedToken || "");
    const suppliedBuffer = Buffer.from(suppliedToken);

    if(
        expectedBuffer.length === 0 ||
        expectedBuffer.length !== suppliedBuffer.length ||
        !crypto.timingSafeEqual(expectedBuffer,suppliedBuffer)
    )
    {
        return res.status(401).json({
            message:"Unauthorized"
        });
    }

    return next();
}

const languageConfig = {
    c:{
        image:"gcc:14",
        filename:"main.c",
        command:"if gcc -std=c17 -O2 -pipe /workspace/main.c -o /tmp/program; then exec /tmp/program; else printf '\\n__CODEWEAVE_COMPILE_ERROR__\\n' >&2; exit 125; fi"
    },
    cpp:{
        image:"gcc:14",
        filename:"main.cpp",
        command:"if g++ -std=c++17 -O2 -pipe /workspace/main.cpp -o /tmp/program; then exec /tmp/program; else printf '\\n__CODEWEAVE_COMPILE_ERROR__\\n' >&2; exit 125; fi"
    },
    python:{
        image:"python:3.13-alpine",
        filename:"main.py",
        command:"exec python /workspace/main.py"
    },
    javascript:{
        image:"node:22-alpine",
        filename:"main.js",
        command:"exec node /workspace/main.js"
    },
    java:{
        image:"eclipse-temurin:21-jdk",
        filename:"Main.java",
        command:"if javac -d /tmp /workspace/Main.java; then exec java -cp /tmp Main; else printf '\\n__CODEWEAVE_COMPILE_ERROR__\\n' >&2; exit 125; fi"
    }
};

app.get("/",(req,res) =>
{
    res.json({
        message:"CodeWeave execution service is running",
        supportedLanguages:Object.keys(languageConfig)
    });
});

app.post("/execute",requireServiceToken,async (req,res) =>
{
    const { code,language,input = "" } = req.body;

    if(!languageConfig[language])
    {
        return res.status(400).json({
            message:"Unsupported language",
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

    if(Buffer.byteLength(code,"utf8") > MAX_CODE_SIZE)
    {
        return res.status(400).json({
            message:"Code exceeds the 64KB limit",
            status:"failed",
            errorType:"validation"
        });
    }

    if(typeof input !== "string" || input.length > MAX_INPUT_SIZE)
    {
        return res.status(400).json({
            message:"Input must be text no longer than 10000 characters",
            status:"failed",
            errorType:"validation"
        });
    }

    if(activeExecutions >= MAX_CONCURRENT_EXECUTIONS)
    {
        res.set("Retry-After","3");
        return res.status(429).json({
            message:"Execution service is busy. Try again shortly.",
            status:"failed",
            errorType:"capacity"
        });
    }

    activeExecutions++;

    const config = languageConfig[language];

    let hostDir;
    let containerName;

    try
    {
        hostDir = await fs.mkdtemp(
            path.join(os.tmpdir(),"codeweave-")
        );

        await fs.writeFile(
            path.join(hostDir,config.filename),
            code,
            "utf8"
        );

        containerName = "codeweave-" + crypto.randomUUID();

        const dockerArgs = [
            "run",
            "--rm",
            "-i",
            "--name",
            containerName,
            "--network=none",
            "--memory=128m",
            "--memory-swap=128m",
            "--cpus=0.5",
            "--pids-limit=64",
            "--read-only",
            "--cap-drop=ALL",
            "--security-opt=no-new-privileges",
            "--user=65534:65534",
            "--tmpfs=/tmp:rw,exec,nosuid,nodev,size=32m,mode=1777",
            "--mount",
            "type=bind,src=" + hostDir + ",dst=/workspace,readonly",
            config.image,
            "sh",
            "-c",
            config.command
        ];

        const result = await new Promise((resolve) =>
        {
            const child = execFile(
                "docker",
                dockerArgs,
                {
                    timeout:EXECUTION_TIMEOUT,
                    maxBuffer:1024*1024,
                    windowsHide:true
                },
                (error,stdout,stderr) =>
                {
                    resolve({
                        error,
                        stdout:stdout || "",
                        stderr:stderr || ""
                    });
                }
            );

            child.stdin.on("error",() => {});
            child.stdin.end(input);
        });

        const compileMarker = "__CODEWEAVE_COMPILE_ERROR__";

        const compilationFailed =
            result.stderr.includes(compileMarker);

        const stderr = result.stderr
            .replace(compileMarker,"")
            .trim();

        if(result.error?.killed || result.error?.code === "ETIMEDOUT")
        {
            execFile(
                "docker",
                ["kill",containerName],
                { windowsHide:true },
                () => {}
            );

            return res.status(408).json({
                stdout:result.stdout,
                stderr,
                output:result.stdout,
                error:"Execution timed out after 10 seconds.",
                message:"Execution timed out after 10 seconds.",
                errorType:"timeout",
                status:"timed_out",
                timedOut:true,
                exitCode:124
            });
        }

        if(compilationFailed)
        {
            return res.json({
                stdout:result.stdout,
                stderr,
                output:result.stdout,
                error:stderr,
                message:"Compilation failed. Check the compiler diagnostics.",
                errorType:"compilation",
                status:"compilation_error",
                timedOut:false,
                exitCode:1
            });
        }

        if(result.error)
        {
            const exitCode = typeof result.error.code === "number"
                ? result.error.code
                : 1;

            const runtimeMessage = result.error.signal
                ? `Program terminated by signal ${result.error.signal}.`
                : `Program exited with code ${exitCode}.`;

            return res.json({
                stdout:result.stdout,
                stderr,
                output:result.stdout,
                error:stderr,
                message:runtimeMessage,
                errorType:"runtime",
                status:"runtime_error",
                timedOut:false,
                exitCode
            });
        }

        return res.json({
            stdout:result.stdout,
            stderr,
            output:result.stdout,
            error:stderr,
            message:"Execution completed successfully.",
            errorType:null,
            status:"success",
            timedOut:false,
            exitCode:0
        });
    }
    catch(error)
    {
        console.error("Execution service error:",error);

        return res.status(500).json({
            stdout:"",
            stderr:"",
            output:"",
            error:"Execution service failed.",
            message:"The execution service encountered an internal error.",
            errorType:"execution_service",
            status:"failed",
            timedOut:false,
            exitCode:1
        });
    }
    finally
    {
        if(hostDir)
        {
            await fs.rm(hostDir,{
                recursive:true,
                force:true
            }).catch(() => {});
        }

        activeExecutions--;
    }
});

app.listen(PORT,HOST,() =>
{
    console.log(`Execution service running on ${HOST}:${PORT}`);
});
