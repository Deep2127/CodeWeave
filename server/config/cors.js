const DEVELOPMENT_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173"
];

function normalizeOrigin(value)
{
    const trimmed = value.trim();

    if(!trimmed)
        return null;

    let parsed;

    try
    {
        parsed = new URL(trimmed);
    }
    catch
    {
        throw new Error(`Invalid origin in CORS_ORIGINS: ${trimmed}`);
    }

    if(
        !["http:","https:"].includes(parsed.protocol) ||
        parsed.pathname !== "/" ||
        parsed.search ||
        parsed.hash
    )
    {
        throw new Error(`CORS_ORIGINS entries must be HTTP(S) origins: ${trimmed}`);
    }

    return parsed.origin;
}

const configuredOrigins = process.env.CORS_ORIGINS?.trim();

if(process.env.NODE_ENV === "production" && !configuredOrigins)
{
    throw new Error("CORS_ORIGINS must be set in production");
}

const allowedOrigins = new Set(
    (configuredOrigins ? configuredOrigins.split(",") : DEVELOPMENT_ORIGINS)
        .map(normalizeOrigin)
        .filter(Boolean)
);

function isAllowedOrigin(origin)
{
    return !origin || allowedOrigins.has(origin);
}

const corsOptions = {
    origin(origin,callback)
    {
        callback(null,isAllowedOrigin(origin));
    }
};

module.exports = {
    allowedOrigins,
    corsOptions,
    isAllowedOrigin
};
