import { describe, it, beforeEach } from "vitest";
import fc from "fast-check";
import { profileStore, type Profile } from "../lib/profileStore";

// Input profile (no id/updatedAt yet): save() assigns those.
type ProfileInput = Omit<Profile, "id" | "updatedAt">;

// --- generators that stay inside the VALID profile input space ---

// Non-empty after trim, length <= 120. Replacing whitespace guarantees the
// trimmed value keeps its length and is never empty.
const textField = fc
  .string({ minLength: 1, maxLength: 120 })
  .map((s) => s.replace(/\s/g, "x"));

// Real calendar date strictly in the past, formatted as YYYY-MM-DD.
const pastDob = fc
  .date({ min: new Date("1900-01-01"), max: new Date("2020-01-01") })
  .map((d) => d.toISOString().slice(0, 10));

const optionalText = fc.option(textField, { nil: undefined });

const validProfile: fc.Arbitrary<ProfileInput> = fc.record({
  fullName: textField,
  dob: pastDob,
  nickname: optionalText,
  gender: optionalText,
  country: optionalText,
  occupation: optionalText,
  relationshipStatus: optionalText,
  focusArea: optionalText,
});

function toSaveInput(p: ProfileInput): Profile {
  return { ...p, id: "", updatedAt: 0 };
}

describe("Property 5: Profile persistence round-trip (Requirements 9.1, 9.2)", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("get(save(p).id) returns an equal profile and save leaves other profiles unchanged", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(validProfile, { maxLength: 5 }),
        validProfile,
        async (existing, incoming) => {
          // Isolate every iteration.
          localStorage.clear();

          // Seed pre-existing profiles, recording the saved snapshots.
          const seeded: Profile[] = [];
          for (const e of existing) {
            seeded.push(await profileStore.save(toSaveInput(e)));
          }

          // Save the new profile.
          const saved = await profileStore.save(toSaveInput(incoming));

          // Round-trip: it is retrievable by id and equals the saved record.
          const fetched = await profileStore.get(saved.id);
          if (JSON.stringify(fetched) !== JSON.stringify(saved)) {
            throw new Error(
              `round-trip mismatch: ${JSON.stringify(fetched)} !== ${JSON.stringify(saved)}`
            );
          }

          // Pre-existing profiles are untouched by the new save.
          for (const prior of seeded) {
            const after = await profileStore.get(prior.id);
            if (JSON.stringify(after) !== JSON.stringify(prior)) {
              throw new Error(
                `pre-existing profile mutated: ${JSON.stringify(after)} !== ${JSON.stringify(prior)}`
              );
            }
          }
        }
      ),
      { numRuns: 200 }
    );
  });
});
