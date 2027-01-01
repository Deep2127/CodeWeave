
const rateLimiters = new Map();

function createRateLimiter({ maxAttempts, windowMs, message })
{
    const attempts = new Map();

    return (req,res,next) => {
        const now = Date.now();
        const key = req.ip || req.socket.remoteAddress || "unknown";

        let record = attempts.get(key);

        if(!record || now >= record.resetAt)
        {
            record = {
                count:0,
                resetAt:now + windowMs
            };
        }

        if(record.count >= maxAttempts)
        {
            const retryAfter = Math.max(
                1,
                Math.ceil((record.resetAt - now) / 1000)
            );

            res.set("Retry-After",String(retryAfter));

            return res.status(429).json({
                message,
                retryAfter
            });
        }

        record.count++;
        attempts.set(key,record);

        if(attempts.size > 10000)
        {
            for(const [storedKey,storedRecord] of attempts)
            {
                if(now >= storedRecord.resetAt)
                    attempts.delete(storedKey);
            }
        }

        next();
    };
}

const loginRateLimit = createRateLimiter({
    maxAttempts:10,
    windowMs:15 * 60 * 1000,
    message:"Too many login attempts. Please try again later."
});

const registerRateLimit = createRateLimiter({
    maxAttempts:5,
    windowMs:60 * 60 * 1000,
    message:"Too many registration attempts. Please try again later."
});

module.exports = {
    loginRateLimit,
    registerRateLimit
};
