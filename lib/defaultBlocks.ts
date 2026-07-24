// Public block catalog types and the bundled default catalog used as an
// offline / timeout fallback for the landing page. Mirrors the backend
// DEFAULT_BLOCKS but omits the server-only promptFragment field.

import { API_BASE_URL } from "@/lib/config";

export type BlockTier = "free" | "paid";

export interface BlockConfig {
  id: string;
  title: string;
  description: string;
  icon: string;
  tier: BlockTier;
  price: number;
  currency: string;
  order: number;
  enabled: boolean;
}

// Bundled default catalog (8 free blocks) mirroring the backend defaults.
export const DEFAULT_BLOCKS: BlockConfig[] = [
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
  },
];

export interface CatalogResult {
  blocks: BlockConfig[];
  usedFallback: boolean; // true when bundled defaults are shown
}

// Client-side cache so the grid renders instantly on revisits.
let cachedCatalog: CatalogResult | null = null;

const CATALOG_TIMEOUT_MS = 5000;

// Fetch the public catalog with a 5s timeout. On failure or timeout, fall back
// to the bundled default catalog and flag that default content is being shown.
export async function fetchCatalog(forceRefresh = false): Promise<CatalogResult> {
  if (cachedCatalog && !forceRefresh) return cachedCatalog;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CATALOG_TIMEOUT_MS);

  try {
    const res = await fetch(`${API_BASE_URL}/api/blocks`, {
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`catalog request failed: ${res.status}`);
    const data = await res.json();
    const blocks: BlockConfig[] = Array.isArray(data?.blocks) ? data.blocks : [];
    cachedCatalog = { blocks, usedFallback: false };
    return cachedCatalog;
  } catch {
    return { blocks: DEFAULT_BLOCKS, usedFallback: true };
  } finally {
    clearTimeout(timer);
  }
}
