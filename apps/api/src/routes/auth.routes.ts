import { Router } from "express";
import {
  registerOrganization,
  joinOrganization,
  login,
  logout,
  refresh,
  getMe,
  changePassword,
  forgotPassword,
  verifyResetOtp,
  completeForgotPassword,
  retryOrganizationCredentials,
} from "../controllers/auth.controller";
import { sendPhoneOtp, verifyPhoneOtp } from "../controllers/phone-verification.controller";
import {
  requireAuth,
  loadMembership,
  requireCanCreateOrganization,
  requireRole,
} from "../middlewares/auth";

const router = Router();
router.post(
  "/register",
  requireAuth,
  loadMembership,
  requireCanCreateOrganization,
  requireRole("OWNER", "ADMIN"),
  registerOrganization,
);
router.post(
  "/organizations/:organizationId/credentials/retry",
  requireAuth,
  loadMembership,
  requireCanCreateOrganization,
  requireRole("OWNER", "ADMIN"),
  retryOrganizationCredentials,
);

router.post("/join", joinOrganization);

/**
 * @openapi
 * /api/auth/login:
 *   post:
 *     summary: Log in with email and password (sets HTTP-only auth cookies)
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, password]
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *               password:
 *                 type: string
 *     responses:
 *       200:
 *         description: Login successful
 *       401:
 *         description: Invalid credentials
 */
router.post("/login", login);

router.post("/phone/send-otp", sendPhoneOtp);
router.post("/phone/verify-otp", verifyPhoneOtp);

/**
 * @openapi
 * /api/auth/refresh:
 *   post:
 *     summary: Refresh access token using refresh_token cookie
 *     tags: [Auth]
 *     responses:
 *       200:
 *         description: Access token refreshed
 *       401:
 *         description: Invalid or missing refresh token
 */
router.post("/refresh", refresh);
// Existing refresh cookies are scoped here, so this path receives them too.
/**
 * @openapi
 * /api/auth/refresh/logout:
 *   post:
 *     summary: Log out and clear auth cookies
 *     tags: [Auth]
 *     responses:
 *       200:
 *         description: Logged out
 */
router.post("/refresh/logout", logout);

/**
 * @openapi
 * /api/auth/me:
 *   get:
 *     summary: Get current authenticated user profile
 *     tags: [Auth]
 *     security:
 *       - cookieAuth: []
 *     responses:
 *       200:
 *         description: Current user info
 *       401:
 *         description: Unauthorized
 */
router.get("/me", requireAuth, getMe);

router.post("/change-password", requireAuth, changePassword);

router.post("/forgot-password", forgotPassword);
router.post("/verify-reset-otp", verifyResetOtp);
router.post("/reset-password", completeForgotPassword);

export default router;
