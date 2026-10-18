
const express = require("express");
const { execFile } = require("child_process");
const fs = require("fs/promises");
const os = require("os");
const path = require("path");

const app = express();
const PORT = process.env.EXECUTION_PORT || 5001;

app.use(express.json({ limit:"64kb" }));

app.get("/",(req,res) =>
{
    res.json({
        message:"CodeWeave execution service is running"
    });
});

app.post("/execute",async (req,res) =>
{
    const { code, language, input = "" } = req.body;

    if(language !== "cpp")
    {
        return res.status(400).json({
            message:"Only C++ execution is supported currently"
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

    let hostDir;

    try
    {
        hostDir = await fs.mkdtemp(
            path.join(os.tmpdir(),"codeweave-")
        );

        await fs.writeFile(
            path.join(hostDir,"main.cpp"),
            code,
            "utf8"
        );

        const dockerArgs = [
            "run",
            "--rm",
            "-i",
            "--network=none",
            "--memory=128m",
            "--cpus=0.5",
            "--pids-limit=64",
            "--read-only",
            "--cap-drop=ALL",
            "--security-opt=no-new-privileges",
            "--user=65534:65534",
            "--tmpfs=/tmp:rw,exec,nosuid,nodev,size=32m,mode=1777",
            "--mount",
            `type=bind,src=${hostDir},dst=/workspace,readonly`,
            "gcc:14",
            "sh",
            "-c",
            "g++ -std=c++17 -O2 -pipe /workspace/main.cpp -o /tmp/program && /tmp/program"
        ];

        const result = await new Promise((resolve) =>
        {
            const child = execFile(
                "docker",
                dockerArgs,
                {
                    timeout:10000,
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
            child.stdin.end(input);
        });

        if(result.error?.killed || result.error?.code === "ETIMEDOUT")
        {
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
            output:result.stdout,
            error:result.stderr,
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
    console.log(`Execution service running on port ${PORT}`);
});
