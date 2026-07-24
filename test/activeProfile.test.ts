import { describe, it, beforeEach } from "vitest";
import fc from "fast-check";
import { profileStore, type Profile } from "../lib/profileStore";

// Input profile (no id/updatedAt yet): save() assigns those.
type ProfileInput = Omit<Profile, "id" | "updatedAt">;

// Non-empty after trim, length <= 120 so save() always accepts it.
const textField = fc
  .string({ minLength: 1, maxLength: 120 })
  .map((s) => s.replace(/\s/g, "x"));

const pastDob = fc
  .date({ min: new Date("1900-01-01"), max: new Date("2020-01-01") })
  .map((d) => d.toISOString().slice(0, 10));

const validProfile: fc.Arbitrary<ProfileInput> = fc.record({
  fullName: textField,
  dob: pastDob,
});

function toSaveInput(p: ProfileInput): Profile {
  return { ...p, id: "", updatedAt: 0 };
}

// One step in a random sequence of store operations.
type Op =
  | { kind: "save"; profile: ProfileInput }
  | { kind: "setActive"; useExisting: boolean; randomId: string }
  | { kind: "remove"; useExisting: boolean; randomId: string };

const op: fc.Arbitrary<Op> = fc.oneof(
  validProfile.map((profile) => ({ kind: "save" as const, profile })),
  fc.record({ useExisting: fc.boolean(), randomId: fc.string() }).map((r) => ({
    kind: "setActive" as const,
    ...r,
  })),
  fc.record({ useExisting: fc.boolean(), randomId: fc.string() }).map((r) => ({
    kind: "remove" as const,
    ...r,
  }))
);

// Pick an id from existing profiles when asked, else fall back to a random id.
function pickId(ids: string[], useExisting: boolean, randomId: string): string {
  if (useExisting && ids.length > 0) {
    return ids[randomId.length % ids.length];
  }
  return randomId;
}

// getActiveId() must be null or reference a profile currently in list().
async function assertInvariant() {
  const activeId = await profileStore.getActiveId();
  if (activeId === null) return;
  const ids = (await profileStore.list()).map((p) => p.id);
  if (!ids.includes(activeId)) {
    throw new Error(
      `active id ${activeId} does not reference an existing profile (list: ${JSON.stringify(ids)})`
    );
  }
}

describe("Property 6: Single active profile invariant (Requirements 10.1, 10.2, 10.6)", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("getActiveId() is always null or references an existing profile across random operation sequences", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(op, { maxLength: 20 }), async (ops) => {
        localStorage.clear();

        for (const current of ops) {
          const ids = (await profileStore.list()).map((p) => p.id);

          if (current.kind === "save") {
            await profileStore.save(toSaveInput(current.profile));
          } else if (current.kind === "setActive") {
            await profileStore.setActiveId(
              pickId(ids, current.useExisting, current.randomId)
            );
          } else {
            const id = pickId(ids, current.useExisting, current.randomId);
            try {
              await profileStore.remove(id);
            } catch (e) {
              // remove() throws "Profile not found" for unknown ids; ignore.
              if ((e as Error).message !== "Profile not found") throw e;
            }
          }

          await assertInvariant();
        }

        // Final invariant check.
        await assertInvariant();
      }),
      { numRuns: 200 }
    );
  });
});
