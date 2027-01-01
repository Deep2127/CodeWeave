
import react from "@vitejs/plugin-react";
import { defineConfig,loadEnv } from "vite";
import { fileURLToPath } from "node:url";

const monacoEditorApi = fileURLToPath(
    new URL(
        "./node_modules/monaco-editor/esm/vs/editor/editor.api.js",
        import.meta.url
    )
);

export default defineConfig(({ mode }) => {
    const environment = loadEnv(mode,fileURLToPath(new URL(".",import.meta.url)),"VITE_");

    if(mode === "production" && !environment.VITE_API_URL?.trim())
    {
        throw new Error("VITE_API_URL must be set for production builds");
    }

    return {
        plugins:[react()],
        resolve:{
            alias:[
                {
                    find:"monaco-editor/esm/vs/editor/editor.api.js",
                    replacement:monacoEditorApi
                }
            ]
        },
        optimizeDeps:{
            exclude:["y-monaco"]
        }
    };
});
