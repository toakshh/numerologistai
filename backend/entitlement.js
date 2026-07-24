// Entitlement gating (payment stubbed). Free blocks are granted; everything
// else (paid, or missing/invalid tier) is locked until a payment integration
// replaces this check. Keep this signature stable so callers don't change.
export function checkEntitlement(block) {
  if (block && block.tier === "free") {
    return { granted: true, reason: "free" };
  }
  return { granted: false, reason: "locked" };
}
