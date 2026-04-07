import type { FoodRecord } from "./food-types";
import type { ResolverFoodRecord } from "./diet-analysis-types";
import { getSupabaseServiceRoleClient, isSupabaseServiceRoleConfigured } from "./supabase/server";
import { normalizeFoodSearchText } from "./food-search-text";

const RESOLVER_FOODS_CACHE_TTL_MS = 5 * 60 * 1000;
const PAGE_SIZE = 1000;

type ResolverFoodCatalogCache = {
  loadedAt: number;
  foods: ResolverFoodRecord[];
};

let resolverFoodsCache: ResolverFoodCatalogCache | null = null;
let resolverFoodsPromise: Promise<ResolverFoodRecord[]> | null = null;

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number.parseFloat(value.replace(",", ".").trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];

  return value
    .map((entry) => String(entry || "").trim())
    .filter(Boolean);
}

function toPortionsJson(value: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is Record<string, unknown> => typeof entry === "object" && entry !== null);
}

function toNutrientsJson(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function mapResolverFoodRow(row: Record<string, unknown>): ResolverFoodRecord {
  return {
    food_id: String(row.food_id || "").trim(),
    canonical_name: String(row.canonical_name || "").trim(),
    normalized_name: normalizeFoodSearchText(String(row.normalized_name || row.canonical_name || "")),
    food_group_id: String(row.food_group_id || "").trim() || null,
    edible_part_percent: toFiniteNumber(row.edible_part_percent),
    kcal: toFiniteNumber(row.kcal),
    protein: toFiniteNumber(row.protein),
    fat: toFiniteNumber(row.fat),
    carbs: toFiniteNumber(row.carbs),
    fiber: toFiniteNumber(row.fiber),
    water: toFiniteNumber(row.water),
    salt: toFiniteNumber(row.salt),
    canonical_tokens: toStringArray(row.canonical_tokens),
    descriptor_tokens: toStringArray(row.descriptor_tokens),
    canonical_search_text: String(row.canonical_search_text || "").trim(),
    portions_json: toPortionsJson(row.portions_json),
    nutrients_json: toNutrientsJson(row.nutrients_json),
    source_import_id: String(row.source_import_id || "").trim() || null,
    created_at: String(row.created_at || "").trim() || undefined,
    updated_at: String(row.updated_at || "").trim() || undefined,
  };
}

export function mapResolverFoodToFoodRecord(food: ResolverFoodRecord | null | undefined): FoodRecord | null {
  if (!food) return null;

  return {
    id: food.food_id,
    foodId: food.food_id,
    name: food.canonical_name,
    kcal: food.kcal,
    protein: food.protein,
    fat: food.fat,
    carbs: food.carbs,
    fiber: food.fiber,
    water: food.water,
    salt: food.salt,
    portions: food.portions_json,
  };
}

export async function loadResolverFoodsCatalog(): Promise<ResolverFoodRecord[]> {
  const now = Date.now();
  if (resolverFoodsCache && now - resolverFoodsCache.loadedAt < RESOLVER_FOODS_CACHE_TTL_MS) {
    return resolverFoodsCache.foods;
  }

  if (resolverFoodsPromise) return resolverFoodsPromise;

  resolverFoodsPromise = (async () => {
    if (!isSupabaseServiceRoleConfigured()) {
      throw new Error("Supabase service role er ikke konfigurert for resolver_foods.");
    }

    const supabase = getSupabaseServiceRoleClient();
    if (!supabase) {
      throw new Error("Klarte ikke opprette Supabase-klient for resolver_foods.");
    }

    const rows: ResolverFoodRecord[] = [];

    for (let from = 0; ; from += PAGE_SIZE) {
      const to = from + PAGE_SIZE - 1;
      const { data, error } = await supabase
        .from("resolver_foods")
        .select("*")
        .order("food_id", { ascending: true })
        .range(from, to);

      if (error) throw error;

      const batch = Array.isArray(data) ? data.map((row) => mapResolverFoodRow(row as Record<string, unknown>)) : [];
      rows.push(...batch);
      if (batch.length < PAGE_SIZE) break;
    }

    resolverFoodsCache = {
      loadedAt: Date.now(),
      foods: rows,
    };
    resolverFoodsPromise = null;
    return rows;
  })().catch((error) => {
    resolverFoodsPromise = null;
    throw error;
  });

  return resolverFoodsPromise;
}
