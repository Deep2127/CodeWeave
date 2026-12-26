
const express = require("express");
const { execFile } = require("child_process");
const fs = require("fs/promises");
const os = require("os");
const path = require("path");
const crypto = require("crypto");

const app = express();
const PORT = process.env.EXECUTION_PORT || 5001;

const EXECUTION_TIMEOUT = 10000;
const MAX_CODE_SIZE = 64000;
const MAX_INPUT_SIZE = 10000;

app.use(express.json({ limit:"128kb" }));

const languageConfig = {
    c:{
        image:"gcc:14",
        filename:"main.c",
        command:"gcc -std=c17 -O2 -pipe /workspace/main.c -o /tmp/program && /tmp/program"
    },
    cpp:{
        image:"gcc:14",
        filename:"main.cpp",
        command:"g++ -std=c++17 -O2 -pipe /workspace/main.cpp -o /tmp/program && /tmp/program"
    },
    python:{
        image:"python:3.13-alpine",
        filename:"main.py",
        command:"python /workspace/main.py"
    },
    javascript:{
        image:"node:22-alpine",
        filename:"main.js",
        command:"node /workspace/main.js"
    },
    java:{
        image:"eclipse-temurin:21-jdk",
        filename:"Main.java",
        command:"javac -d /tmp /workspace/Main.java && java -cp /tmp Main"
    }
};

app.get("/",(req,res) =>
{
    res.json({
        message:"CodeWeave execution service is running",
        supportedLanguages:Object.keys(languageConfig)
    });
});

app.post("/execute",async (req,res) =>
{
    const { code, language, input = "" } = req.body;

    if(!languageConfig[language])
    {
        return res.status(400).json({
            message:"Unsupported language",
            supportedLanguages:Object.keys(languageConfig)
        });
    }

    if(typeof code !== "string" || code.trim().length === 0)
    {
        return res.status(400).json({
            message:"Code is required"
        });
    }

    if(Buffer.byteLength(code,"utf8") > MAX_CODE_SIZE)
    {
        return res.status(400).json({
            message:"Code exceeds the 64KB limit"
        });
    }

    if(typeof input !== "string" || input.length > MAX_INPUT_SIZE)
    {
        return res.status(400).json({
            message:"Input must be text no longer than 10000 characters"
        });
    }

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

        const stdinData = input.length > 0 && !input.endsWith("\n")
            ? input + "\n"
            : input;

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
                        stdout,
                        stderr
                    });
                }
            );

            child.stdin.on("error",() => {});
            child.stdin.end(stdinData);
        });

        if(result.error?.killed || result.error?.code === "ETIMEDOUT")
        {
            execFile(
                "docker",
                ["kill",containerName],
                { windowsHide:true },
                () => {}
            );

            return res.status(408).json({
                output:result.stdout || "",
                error:"Execution timed out",
                exitCode:124
            });
        }

        if(result.error)
        {
            return res.json({
                output:result.stdout || "",
                error:result.stderr || result.error.message,
                exitCode:typeof result.error.code === "number"
                    ? result.error.code
                    : 1
            });
        }

        return res.json({
            output:result.stdout || "",
            error:result.stderr || "",
            exitCode:0
        });
    }
    catch(error)
    {
        console.error("Execution service error:",error);

        return res.status(500).json({
            message:"Execution service failed"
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
    }
});

app.listen(PORT,"127.0.0.1",() =>
{
    console.log("Execution service running on port " + PORT);
});
