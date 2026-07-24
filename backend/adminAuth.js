import crypto from "crypto";

// Constant-time comparison of the supplied key against ADMIN_SECRET.
// Hashing both to fixed-length digests avoids timingSafeEqual's
// length-mismatch throw and keeps timing independent of mismatch position.
function keysMatch(supplied, secret) {
  const a = crypto.createHash("sha256").update(supplied).digest();
  const b = crypto.createHash("sha256").update(secret).digest();
  return crypto.timingSafeEqual(a, b);
}

export default function adminAuth(req, res, next) {
  const secret = process.env.ADMIN_SECRET;
  const supplied = req.get("x-admin-key");

  if (!secret || typeof supplied !== "string" || !keysMatch(supplied, secret)) {
    return res
      .status(401)
      .json({ error: "Missing or invalid admin key" });
  }

  next();
}
