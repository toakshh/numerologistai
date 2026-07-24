// On-device profile persistence. Web uses localStorage; native (Capacitor)
// uses @capacitor/preferences. A single thin async adapter hides the backend
// so callers stay the same on every platform.

export interface Profile {
  id: string;
  fullName: string;
  dob: string; // ISO "YYYY-MM-DD"
  nickname?: string;
  gender?: string;
  country?: string;
  occupation?: string;
  relationshipStatus?: string;
  focusArea?: string;
  updatedAt: number; // epoch ms
}

export interface ProfileStore {
  list(): Promise<Profile[]>;
  get(id: string): Promise<Profile | null>;
  save(profile: Profile): Promise<Profile>;
  remove(id: string): Promise<void>;
  getActiveId(): Promise<string | null>;
  setActiveId(id: string | null): Promise<void>;
}

const PROFILES_KEY = "numerology.profiles";
const ACTIVE_KEY = "numerology.activeProfileId";

// --- storage backend (web localStorage / native Preferences) ---

async function isNative(): Promise<boolean> {
  try {
    const { Capacitor } = await import("@capacitor/core");
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

// In-memory fallback: if the device store throws, we switch to this map for
// the rest of the session, keeping any data already loaded/written. Callers
// read `isUsingMemoryFallback()` to show a dismissible notice.
const memoryStore = new Map<string, string>();
let usingMemoryFallback = false;

export function isUsingMemoryFallback(): boolean {
  return usingMemoryFallback;
}

async function readFromDevice(key: string): Promise<string | null> {
  if (await isNative()) {
    const { Preferences } = await import("@capacitor/preferences");
    const { value } = await Preferences.get({ key });
    return value;
  }
  return localStorage.getItem(key);
}

async function writeToDevice(key: string, value: string): Promise<void> {
  if (await isNative()) {
    const { Preferences } = await import("@capacitor/preferences");
    await Preferences.set({ key, value });
    return;
  }
  localStorage.setItem(key, value);
}

async function readItem(key: string): Promise<string | null> {
  if (usingMemoryFallback) return memoryStore.get(key) ?? null;
  try {
    const value = await readFromDevice(key);
    // Mirror loaded data so it survives a later fallback.
    if (value !== null) memoryStore.set(key, value);
    return value;
  } catch {
    usingMemoryFallback = true;
    return memoryStore.get(key) ?? null;
  }
}

async function writeItem(key: string, value: string): Promise<void> {
  // Always keep the in-memory copy current so data is retained on fallback.
  memoryStore.set(key, value);
  if (usingMemoryFallback) return;
  try {
    await writeToDevice(key, value);
  } catch {
    usingMemoryFallback = true;
  }
}

// --- helpers ---

async function readProfiles(): Promise<Profile[]> {
  const raw = await readItem(PROFILES_KEY);
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : [];
}

async function writeProfiles(profiles: Profile[]): Promise<void> {
  await writeItem(PROFILES_KEY, JSON.stringify(profiles));
}

const OPTIONAL_FIELDS = [
  "nickname",
  "gender",
  "country",
  "occupation",
  "relationshipStatus",
  "focusArea",
] as const;

// Validate dob is a real past calendar date in strict YYYY-MM-DD format.
function isValidPastDob(dob: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) return false;
  const [year, month, day] = dob.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  // Reject overflow (e.g. 2023-02-31 rolls over to March).
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return false;
  }
  return date.getTime() < Date.now();
}

// Throws a field-specific Error when the profile is invalid.
function validateProfile(profile: Profile): void {
  const fullName = profile.fullName?.trim() ?? "";
  if (fullName.length === 0 || fullName.length > 120) {
    throw new Error("fullName is invalid");
  }
  if (!isValidPastDob(profile.dob)) {
    throw new Error("dob is invalid");
  }
  for (const field of OPTIONAL_FIELDS) {
    const value = profile[field];
    if (value === undefined) continue;
    const trimmed = value.trim();
    if (trimmed.length === 0 || trimmed.length > 120) {
      throw new Error(`${field} is invalid`);
    }
  }
}

// --- store ---

export const profileStore: ProfileStore = {
  async list() {
    return readProfiles();
  },

  async get(id) {
    const profiles = await readProfiles();
    return profiles.find((p) => p.id === id) ?? null;
  },

  async save(profile) {
    validateProfile(profile);
    const profiles = await readProfiles();
    const saved: Profile = {
      ...profile,
      id: profile.id || crypto.randomUUID(),
      updatedAt: Date.now(),
    };
    const index = profiles.findIndex((p) => p.id === saved.id);
    if (index === -1) {
      profiles.push(saved);
    } else {
      profiles[index] = saved;
    }
    await writeProfiles(profiles);
    return saved;
  },

  async remove(id) {
    const profiles = await readProfiles();
    if (!profiles.some((p) => p.id === id)) {
      throw new Error("Profile not found");
    }
    await writeProfiles(profiles.filter((p) => p.id !== id));
    if ((await this.getActiveId()) === id) {
      await this.setActiveId(null);
    }
  },

  async getActiveId() {
    const id = await readItem(ACTIVE_KEY);
    if (!id) return null;
    // The active id must reference an existing profile or be null.
    const profiles = await readProfiles();
    return profiles.some((p) => p.id === id) ? id : null;
  },

  async setActiveId(id) {
    await writeItem(ACTIVE_KEY, id ?? "");
  },
};
