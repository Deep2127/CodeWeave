
const express = require("express");

const {
    register,
    login,
    googleLogin,
    getMe
} = require("../controllers/authController");

const protect = require("../middleware/authMiddleware");

const {
    loginRateLimit,
    registerRateLimit
} = require("../middleware/authRateLimit");

const router = express.Router();

router.post("/register",registerRateLimit,register);
router.post("/login",loginRateLimit,login);
router.post("/google",loginRateLimit,googleLogin);
router.get("/me",protect,getMe);

module.exports = router;
