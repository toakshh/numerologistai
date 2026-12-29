/** Turns a provider's error into something an admin can act on, without repeating any key. */
export function explain(e, { id = "", model = "" } = {}) {
  const said = `${e?.name ?? ""} ${e?.message ?? ""}`, status = e?.status;
  if (/SERVICE_BLOCKED|method \S+ are blocked/i.test(said)) return "Google says this key isn't allowed to use the Gemini API. Allow the Gemini API for it in Google Cloud, or make a new key at aistudio.google.com/apikey.";
  if (/leaked/i.test(said)) return "The provider has switched this key off because it was found in public. Make a new one.";
  if (status === 401 || /api key not valid|invalid (api|auth|x-api)[- ]?key|incorrect api key/i.test(said)) return "The key was refused. Check that all of it was copied, then save it again.";
  if (status === 402 || /insufficient|credit balance|no credit/i.test(said)) return "The key is right, but the account has no credit left.";
  if (status === 429) return "The provider says there's no quota or credit left, or too many requests.";
  if (status === 403) return `The provider refused this key. It may not be allowed to use ${id === "gemini" ? "the Gemini API" : "these models"}, or billing isn't set up.`;
  if (status === 404) return model ? `This account can't use ${model}, or it doesn't exist.` : "That model or address wasn't found.";
  if (status) return `The provider answered with an error (${status}).`;
  return /timeout|abort/i.test(said) ? "It took too long to answer." : "Couldn't reach it. Check the address.";
}
