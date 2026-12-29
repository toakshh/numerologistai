// One palm reading. The photos are checked, their fingerprints and skin ridges
// removed, and only then looked at and kept. The originals are never saved.

import { lookAtPalms, photosAllowed } from "./brain/eyes.js";
import { did } from "./activity.js";
import { ready, Stop } from "./conversation.js";
import { collection } from "./db.js";
import { openJpeg } from "./jpeg.js";
import { liftCreases, protectPalm } from "./photo.js";
import { countTokens, metric, refund, remaining, safetyEvent, spend } from "./settings.js";
import { slots, strike } from "./shield.js";
import { addText, getPerson, publicPerson, savePerson, userKey } from "./users.js";

const looking = slots(8); // photos are the heaviest thing the server handles
const WHY = {
  "not-palm": { left: "We couldn't see an open palm in the left photo. Hold your hand open, palm to the camera.", right: "We couldn't see an open palm in the right photo. Hold your hand open, palm to the camera." },
  blurry: { left: "The left photo is a little blurred. Try again in brighter light, and hold still.", right: "The right photo is a little blurred. Try again in brighter light, and hold still." },
  faint: { left: "The lines in the left photo are hard to make out. Daylight from the side helps.", right: "The lines in the right photo are hard to make out. Daylight from the side helps." },
  "same-hand": { left: "Both photos look like the same hand. Take one of each.", right: "Both photos look like the same hand. Take one of each." },
  child: { left: "Palm reading is for adults, and only for your own hands.", right: "Palm reading is for adults, and only for your own hands." },
};

export async function readPalms(user, { personId, left, right, writes, details, device }) {
  const settings = await ready(user);
  if (!settings.palmEnabled) throw new Stop(503, "paused", "Palm reading isn't available right now.");
  const person = await getPerson(user.id, personId);
  if (!person) throw new Stop(404, "person", "That profile no longer exists.");
  if (!person.isSelf) throw new Stop(403, "self", "Palm reading is for adults, and only for your own hands.");
  const photos = [["left", left], ["right", right]].map(([side, text]) => {
    const ok = openJpeg(text);
    if (ok.hostile) strike(user.ip, "file", { path: `palm photo: ${ok.problem}`, who: userKey(user.id) });
    if (ok.problem) throw new Stop(422, "photo", "That photo couldn't be read. Try taking it again.", { side });
    return { side, base64: ok.base64 };
  });
  if (photos[0].base64 === photos[1].base64) throw new Stop(422, "photo", WHY["same-hand"].right, { side: "right" });
  const allowed = await spend(user, "palm");
  if (!allowed.ok) throw new Stop(429, "limit", "That's all the palm readings for today. They come back tomorrow.");
  const key = userKey(user.id);
  const seen = await looking.run(async () => {
    const safe = await Promise.all(photos.map((p) => protectPalm(p.base64)));
    for (const [i, p] of safe.entries()) if (!p?.safe) { await refund(user, "palm"); throw new Stop(422, "photo", "That photo couldn't be read. Try taking it again.", { side: photos[i].side }); }
    for (const [i, p] of safe.entries()) photos[i].base64 = p.base64; // from here on, the original no longer exists
    if (!(await photosAllowed(photos))) { await safetyEvent("refused", key); throw new Stop(422, "photo", "That photo can't be used. Please take one of your open palm."); }
    const lifted = await Promise.all(photos.map(async (p) => ({ side: p.side, base64: await liftCreases(p.base64) })));
    return lookAtPalms(lifted, [settings.palmModel, settings.palmCheckModel], key).catch(async (e) => {
      await refund(user, "palm"); await metric({ errors: 1 });
      console.error("palm", e?.status ?? "", e?.message);
      throw new Stop(502, "model", "The photos couldn't be read just now. Try again in a moment.");
    });
  }, async () => { await refund(user, "palm"); throw new Stop(503, "busy", "Many people are talking with Anka right now. Try again in a moment."); });
  for (const u of seen.usages) await countTokens(u.model, u.usage);
  // An unusable photo isn't a reading. The hourly limit still stops anyone from sending rubbish all day.
  if (seen.problem) await refund(user, "palm");
  if (seen.problem) throw new Stop(422, "photo", WHY[seen.problem][seen.side], { side: seen.side });
  const fresh = await getPerson(user.id, personId);
  const saved = await savePerson(user.id, { ...fresh, palm: { hands: seen.hands, writes, at: Date.now() } }, fresh);
  // New photos take the place of the old ones.
  await forgetPhotos(user.id, personId);
  await addText("palmPhotos", { userId: user.id, personId, device }, { text: "", photos: Object.fromEntries(photos.map((p) => [p.side, { image: p.base64, details: details?.[p.side] ?? {} }])) });
  await metric({ palms: 1 });
  did(user, "read their palms");
  return { person: publicPerson(saved), left: await remaining(user) };
}

export const forgetPhotos = (userId, personId) => collection("palmPhotos").deleteMany({ userId, personId });
