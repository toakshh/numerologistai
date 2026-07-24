import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STORE_FILE = path.join(__dirname, "blocks.json");

// Bundled default catalog. Each promptFragment scopes the model to one topic.
const DEFAULT_BLOCKS = [
  {
    id: "career",
    title: "Career & Vocation",
    description: "Best-fit work paths, work style, and timing for career moves.",
    icon: "TrendingUp",
    tier: "free",
    price: 0,
    currency: "USD",
    order: 0,
    enabled: true,
    promptFragment:
      "Scope: Answer only about the person's career and vocation. Cover suitable career paths, work style, leadership/entrepreneurial fit, and favorable timing for career decisions, all derived from their numerology. Do not address unrelated topics.",
  },
  {
    id: "gemstones",
    title: "Lucky Gemstones",
    description: "Favorable gemstones and how to use them, by your numbers.",
    icon: "Gem",
    tier: "free",
    price: 0,
    currency: "USD",
    order: 1,
    enabled: true,
    promptFragment:
      "Scope: Answer only about recommended gemstones for this person. Identify favorable gemstones, the reasoning from their dominant numbers/planet, and guidance on wearing them. Do not address unrelated topics.",
  },
  {
    id: "education",
    title: "Education & Learning",
    description: "Study strengths, ideal fields, and learning style guidance.",
    icon: "GraduationCap",
    tier: "free",
    price: 0,
    currency: "USD",
    order: 2,
    enabled: true,
    promptFragment:
      "Scope: Answer only about the person's education and learning. Cover learning strengths, suitable fields of study, and study habits aligned with their numerology. Do not address unrelated topics.",
  },
  {
    id: "marriage",
    title: "Marriage & Relationships",
    description: "Compatibility, marriage timing, and relationship tendencies.",
    icon: "Heart",
    tier: "free",
    price: 0,
    currency: "USD",
    order: 3,
    enabled: true,
    promptFragment:
      "Scope: Answer only about the person's marriage and relationships. Cover romantic tendencies, compatibility, and relationship guidance from their numerology. Do not address unrelated topics.",
  },
  {
    id: "finance",
    title: "Finance & Wealth",
    description: "Money mindset, wealth-building tendencies, and caution periods.",
    icon: "Wallet",
    tier: "free",
    price: 0,
    currency: "USD",
    order: 4,
    enabled: true,
    promptFragment:
      "Scope: Answer only about the person's finances and wealth. Cover money mindset, wealth-building tendencies, financial strengths/risks, and favorable periods, from their numerology. Do not give investment advice and do not address unrelated topics.",
  },
  {
    id: "health",
    title: "Health & Lifestyle",
    description: "Numerology-inspired lifestyle, habits, and wellbeing guidance.",
    icon: "Activity",
    tier: "free",
    price: 0,
    currency: "USD",
    order: 5,
    enabled: true,
    promptFragment:
      "Scope: Answer only about the person's health and lifestyle. Provide numerology-inspired guidance on daily habits, food, and wellbeing. Never claim medical diagnosis or treatment, and do not address unrelated topics.",
  },
  {
    id: "lucky-elements",
    title: "Lucky Elements",
    description: "Lucky numbers, colors, days, and directions for you.",
    icon: "Sparkles",
    tier: "free",
    price: 0,
    currency: "USD",
    order: 6,
    enabled: true,
    promptFragment:
      "Scope: Answer only about the person's lucky elements. Cover lucky numbers, colors, days, and directions derived from their numerology. Do not address unrelated topics.",
  },
  {
    id: "forecasts",
    title: "Forecasts",
    description: "Numerological outlook for the week, month, and year ahead.",
    icon: "CalendarClock",
    tier: "free",
    price: 0,
    currency: "USD",
    order: 7,
    enabled: true,
    promptFragment:
      "Scope: Answer only about the person's forecasts. Provide numerological outlooks for the upcoming week, month, and year. Present forecasts as interpretations rather than certainties, and do not address unrelated topics.",
  },
];

function load() {
  try {
    return JSON.parse(fs.readFileSync(STORE_FILE, "utf8"));
  } catch {
    // Missing or unreadable: seed the file with the default catalog.
    const seed = DEFAULT_BLOCKS.map((b) => ({ ...b }));
    save(seed);
    return seed;
  }
}

function save(blocks) {
  fs.writeFileSync(STORE_FILE, JSON.stringify(blocks, null, 2));
}

let catalog = load();

// Full record including promptFragment, or null when absent.
export function getBlock(blockId) {
  return catalog.find((b) => b.id === blockId) || null;
}

// Enabled blocks only, sorted by order then blockId, with promptFragment omitted.
export function listPublicBlocks() {
  return catalog
    .filter((b) => b.enabled === true)
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map(({ promptFragment, ...rest }) => rest);
}

// Replace the in-memory catalog and persist it. Used by the admin API.
export function setCatalog(blocks) {
  catalog = blocks;
  save(catalog);
}

export function getCatalog() {
  return catalog;
}

const ID_PATTERN = /^[a-z0-9-]+$/;
const CURRENCY_PATTERN = /^[A-Z]{3}$/; // ISO 4217 three-letter alphabetic code

// Validate a block configuration against identity, pricing, and order rules.
// Returns { ok: true } on success, or { ok: false, field, message } naming the
// offending field on failure.
export function validateBlockConfig(block) {
  if (!block || typeof block !== "object") {
    return { ok: false, field: "block", message: "Block configuration is required." };
  }

  const { id, tier, price, currency, order } = block;

  if (typeof id !== "string" || id.length === 0) {
    return { ok: false, field: "id", message: "Block id is required." };
  }
  if (id.length > 64) {
    return { ok: false, field: "id", message: "Block id must be at most 64 characters." };
  }
  if (!ID_PATTERN.test(id)) {
    return { ok: false, field: "id", message: "Block id must match ^[a-z0-9-]+$." };
  }

  if (tier === "free") {
    if (price !== 0) {
      return { ok: false, field: "price", message: "Free-tier blocks must have a price of 0." };
    }
  } else if (tier === "paid") {
    if (!Number.isInteger(price) || price < 1 || price > 999999999) {
      return { ok: false, field: "price", message: "Paid-tier price must be an integer between 1 and 999,999,999." };
    }
    if (typeof currency !== "string" || !CURRENCY_PATTERN.test(currency)) {
      return { ok: false, field: "currency", message: "Paid-tier currency must be a valid ISO 4217 three-letter code." };
    }
  } else {
    return { ok: false, field: "tier", message: 'Block tier must be "free" or "paid".' };
  }

  if (!Number.isInteger(order) || order < 0 || order > 999999) {
    return { ok: false, field: "order", message: "Block order must be an integer between 0 and 999,999." };
  }

  return { ok: true };
}

// Validate then persist a block. Replacing an existing block with the same id is
// an allowed upsert; a new id is appended. Ids stay unique across the catalog.
// On validation failure the stored catalog is left unchanged.
export function upsertBlock(block) {
  const result = validateBlockConfig(block);
  if (!result.ok) return result;

  const next = catalog.filter((b) => b.id !== block.id);
  next.push({ ...block });
  setCatalog(next);
  return { ok: true };
}
