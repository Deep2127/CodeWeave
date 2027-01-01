# CodeWeave

CodeWeave is a browser based collaborative code editor. The React/Vite client uses the Express and Socket.IO API, MongoDB stores application records and file contents, and a private execution service runs submitted code in constrained Docker containers.

## Local development

Requirements: Node.js 20.19 or newer (or 22.12 or newer), npm, Docker, and MongoDB.

1. Copy `.env.example` to `.env` and set `MONGODB_URI` and a random `JWT_SECRET` with at least 32 bytes. Leave the execution token empty for local development if both services run on this machine.
2. Install the API dependencies with `npm ci` from this directory.
3. Install the execution service dependencies with `npm ci --prefix execution-service`.
4. In one terminal, run `npm start` for the API.
5. In a second terminal, run `npm start --prefix execution-service` for the execution service.
6. Copy `client/.env.example` to `client/.env`, then run `npm ci` and `npm run dev` from `client`.

The execution service binds to `127.0.0.1` by default. Docker downloads the language images on the first execution.

## Deployment layout

- Deploy `client` as a Vite static site. For Vercel, use `client` as the project root and `dist` as the build output. Set `VITE_API_URL` to the public HTTPS origin of the API. `client/vercel.json` keeps browser routes working on refresh.
- Run the API and execution service as separate Node processes on the same VM. Keep `EXECUTION_HOST=127.0.0.1` and `EXECUTION_SERVICE_URL=http://127.0.0.1:5001`; do not expose port 5001 through the VM firewall or reverse proxy.
- Use MongoDB Atlas or another managed MongoDB service for `MONGODB_URI`.
- Set `NODE_ENV=production`, `CORS_ORIGINS` to the exact frontend origins, `JWT_SECRET` to a unique random value of at least 32 bytes, and `EXECUTION_SERVICE_TOKEN` to a separate random value of at least 32 bytes. Set the same execution token for both Node processes.
- Set `VITE_API_URL` in the frontend host's build environment and rebuild the client after changing it.

The Socket.IO/Yjs document cache lives in API process memory. Run one API instance until a shared Yjs persistence and Socket.IO adapter are added. The API flushes pending document saves when it receives `SIGINT` or `SIGTERM`.

The execution service accepts at most `MAX_CONCURRENT_EXECUTIONS` jobs at once (default `2`) and returns HTTP 429 when busy. It keeps the current Docker memory, CPU, process, filesystem, and network restrictions.

Room invite codes now use 128 random bits. Before opening registration to broad public traffic, add rate limits to the login and registration routes.

## Environment variables

| Variable | Used by | Purpose |
| --- | --- | --- |
| `MONGODB_URI` | API | MongoDB connection string |
| `JWT_SECRET` | API | Signs and verifies login tokens |
| `CORS_ORIGINS` | API | Comma separated exact frontend origins |
| `PORT` | API | API port, default `5000` |
| `EXECUTION_SERVICE_URL` | API | Execution service base URL, default `http://127.0.0.1:5001` |
| `EXECUTION_SERVICE_TOKEN` | Both services | Shared bearer token for API to execution service calls |
| `EXECUTION_PROXY_TIMEOUT_MS` | API | Maximum wait for execution service, default `15000` |
| `EXECUTION_HOST` | Execution service | Bind address, default `127.0.0.1` |
| `EXECUTION_PORT` | Execution service | Service port, default `5001` |
| `MAX_CONCURRENT_EXECUTIONS` | Execution service | Concurrent Docker job limit, default `2` |
| `VITE_API_URL` | Client build | Public API origin, required for production builds |
