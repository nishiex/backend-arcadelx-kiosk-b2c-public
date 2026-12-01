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


/**
 * @openapi
 * /api/auth/register:
 *   post:
 *     summary: Register a new organization
 *     description: Creates an organization and its owner. Requires an authenticated OWNER or ADMIN with permission to create organizations.
 *     tags: [Auth]
 *     security:
 *       - cookieAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - orgName
 *               - orgType
 *               - ownerName
 *               - ownerEmail
 *               - ownerContact
 *               - state
 *               - city
 *               - pincode
 *               - address
 *             properties:
 *               orgName:
 *                 type: string
 *               orgType:
 *                 type: string
 *                 enum: [DISTRIBUTOR, PARTNER]
 *               ownerName:
 *                 type: string
 *               ownerEmail:
 *                 type: string
 *                 format: email
 *               ownerContact:
 *                 type: string
 *                 example: "9876543210"
 *               state:
 *                 type: string
 *               city:
 *                 type: string
 *               pincode:
 *                 type: integer
 *                 example: 400001
 *               address:
 *                 type: string
 *               inviteCode:
 *                 type: string
 *                 description: Required when orgType is DISTRIBUTOR
 *               gstNumber:
 *                 type: string
 *               phone:
 *                 type: string
 *               country:
 *                 type: string
 *     responses:
 *       201:
 *         description: Organization created successfully
 *       400:
 *         description: Invalid registration data or invite code
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Insufficient organization permissions
 *       409:
 *         description: Email or contact already exists
 */
router.post(
  "/register",
  requireAuth,
  loadMembership,
  requireCanCreateOrganization,
  requireRole("OWNER", "ADMIN"),
  registerOrganization,
);


/**
 * @openapi
 * /api/auth/organizations/{organizationId}/credentials/retry:
 *   post:
 *     summary: Retry sending organization credentials
 *     tags: [Auth]
 *     security:
 *       - cookieAuth: []
 *     parameters:
 *       - in: path
 *         name: organizationId
 *         required: true
 *         schema:
 *           type: string
 *         description: Organization ID
 *     responses:
 *       200:
 *         description: Credentials delivered
 *       202:
 *         description: Credentials remain queued
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Insufficient permissions
 */
router.post(
  "/organizations/:organizationId/credentials/retry",
  requireAuth,
  loadMembership,
  requireCanCreateOrganization,
  requireRole("OWNER", "ADMIN"),
  retryOrganizationCredentials,
);


/**
 * @openapi
 * /api/auth/join:
 *   post:
 *     summary: Join an organization using an invitation code
 *     description: Creates a user account and membership using a valid organization invitation.
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, email, password, inviteCode]
 *             properties:
 *               name:
 *                 type: string
 *               email:
 *                 type: string
 *                 format: email
 *               password:
 *                 type: string
 *                 format: password
 *               inviteCode:
 *                 type: string
 *     responses:
 *       201:
 *         description: Account created and organization joined
 *       400:
 *         description: Invalid or expired invitation
 *       403:
 *         description: Organization does not allow this join operation
 *       409:
 *         description: User already exists
 */
router.post("/join", joinOrganization);



/**
 * @openapi
 * /api/auth/login:
 *   post:
 *     summary: Log in with email and password
 *     description: |
 *       Authenticates a user using email and password.
 *       On successful login, the backend sets HTTP-only access_token
 *       and refresh_token cookies.
 *
 *       The tokens are not returned in the login response JSON.
 *       The browser stores the cookies and sends them automatically
 *       when calling protected endpoints.
 *     tags:
 *       - Auth
 *     requestBody:
 *       required: true
 *       description: Login credentials
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - email
 *               - password
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *                 description: Registered account email
 *                 example: your-test-account@example.com
 *               password:
 *                 type: string
 *                 format: password
 *                 description: Account password
 *                 example: YourTestPassword123!
 *           example:
 *             email: your-test-account@example.com
 *             password: YourTestPassword123!
 *     responses:
 *       200:
 *         description: Login successful. Authentication cookies are set.
 *         headers:
 *           Set-Cookie:
 *             description: HTTP-only access and refresh cookies
 *             schema:
 *               type: string
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               description: Standard API response containing user information
 *       400:
 *         description: Invalid request data
 *       401:
 *         description: Invalid email or password
 */
router.post("/login", login);


/**
 * @openapi
 * /api/auth/phone/send-otp:
 *   post:
 *     summary: Send a phone verification OTP
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [phone]
 *             properties:
 *               phone:
 *                 type: string
 *                 example: "9876543210"
 *     responses:
 *       200:
 *         description: OTP request processed
 *       400:
 *         description: Invalid phone number
 */
router.post("/phone/send-otp", sendPhoneOtp);


/**
 * @openapi
 * /api/auth/phone/verify-otp:
 *   post:
 *     summary: Verify a phone number using OTP
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [phone, otp]
 *             properties:
 *               phone:
 *                 type: string
 *               otp:
 *                 type: string
 *                 example: "123456"
 *     responses:
 *       200:
 *         description: Phone verification result
 *       400:
 *         description: Invalid phone number or OTP
 */
router.post("/phone/verify-otp", verifyPhoneOtp);


/**
 * @openapi
 * /api/auth/refresh:
 *   post:
 *     summary: Refresh the authentication session
 *     description: |
 *       Reads the refresh_token HTTP-only cookie, validates and rotates
 *       the refresh token, and sets new access_token and refresh_token cookies.
 *       The response also contains the new access token in its JSON data.
 *     tags: [Auth]
 *     security:
 *       - refreshCookie: []
 *     responses:
 *       200:
 *         description: Token refreshed successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               description: Standard API response containing the new access token.
 *       401:
 *         description: Missing, invalid, revoked, or expired refresh token
 */
router.post("/refresh", refresh);

// Existing refresh cookies are scoped here, so this path receives them too.
/**
 * @openapi
 * /api/auth/refresh/logout:
 *   post:
 *     summary: Log out and clear auth cookies
 *     description: Clears the access, refresh, and session hint cookies. This endpoint is intentionally callable even when the session is expired or the refresh cookie is absent.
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


/**
 * @openapi
 * /api/auth/change-password:
 *   post:
 *     summary: Change the current user's password
 *     tags: [Auth]
 *     security:
 *       - cookieAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, currentPassword, newPassword, confirmPassword]
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *               currentPassword:
 *                 type: string
 *                 format: password
 *               newPassword:
 *                 type: string
 *                 format: password
 *               confirmPassword:
 *                 type: string
 *                 format: password
 *     responses:
 *       200:
 *         description: Password changed successfully
 *       400:
 *         description: Password validation failed
 *       401:
 *         description: Invalid credentials or session
 */
router.post("/change-password", requireAuth, changePassword);



/**
 * @openapi
 * /api/auth/forgot-password:
 *   post:
 *     summary: Request a password reset OTP
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email]
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *     responses:
 *       200:
 *         description: Password reset request processed
 *       400:
 *         description: Invalid email
 */
router.post("/forgot-password", forgotPassword);


/**
 * @openapi
 * /api/auth/verify-reset-otp:
 *   post:
 *     summary: Verify password reset OTP
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, otp]
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *               otp:
 *                 type: string
 *                 example: "123456"
 *     responses:
 *       200:
 *         description: OTP verification result
 *       400:
 *         description: Invalid or expired OTP
 */
router.post("/verify-reset-otp", verifyResetOtp);


/**
 * @openapi
 * /api/auth/reset-password:
 *   post:
 *     summary: Complete password reset
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [resetToken, newPassword, confirmPassword]
 *             properties:
 *               resetToken:
 *                 type: string
 *               newPassword:
 *                 type: string
 *                 format: password
 *               confirmPassword:
 *                 type: string
 *                 format: password
 *     responses:
 *       200:
 *         description: Password reset completed
 *       400:
 *         description: Invalid reset token or password
 */
router.post("/reset-password", completeForgotPassword);

export default router;
