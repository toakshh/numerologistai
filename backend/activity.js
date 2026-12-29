// What people do, for the admin's Activity tab: the kind of action and when.
// Never what was said. Kept 30 days, and erased with the account.

import { collection } from "./db.js";
import { id } from "./crypto.js";

/** `ip` is recorded only for account events, where it helps spot a stolen account. */
export const did = (user, type, { detail, ip } = {}) =>
  collection("activity").insertOne({ id: id(), at: Date.now(), userId: user?.id ?? null, email: user?.email ?? null, guest: Boolean(user?.guest), type, ...(detail ? { detail } : {}), ...(ip ? { ip } : {}) }).catch((e) => console.error("activity", e.message));
