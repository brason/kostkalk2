import type { FoodRecord } from "./food-types";

const MISENCODED_AE_PATTERN = /\u00c3\u00a6/g;
const MISENCODED_O_PATTERN = /\u00c3\u00b8/g;
const MISENCODED_A_PATTERN = /\u00c3\u00a5/g;

export const normalizeFoodSearchText = (value: string): string => {
  return String(value || "")
    .toLowerCase()
    .replace(MISENCODED_AE_PATTERN, "ae")
    .replace(MISENCODED_O_PATTERN, "o")
    .replace(MISENCODED_A_PATTERN, "a")
    .replace(/\u00e6/g, "ae")
    .replace(/\u00f8/g, "o")
    .replace(/\u00e5/g, "a")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " og ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
};

export const collapseFoodSearchText = (value: string): string => (
  normalizeFoodSearchText(value).replace(/\s+/g, "")
);

const stripFoodSearchDecorators = (value: string): string => (
  String(value || "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
);

const buildDescriptorSearchVariants = (value: string): string[] => {
  const normalized = normalizeFoodSearchText(value);
  if (!normalized) return [];

  const variants = new Set<string>([normalized]);
  const simplified = normalized
    .split(" ")
    .map((token) => (token.endsWith("t") && token.length > 4 ? token.slice(0, -1) : token))
    .join(" ")
    .trim();

  if (simplified) variants.add(simplified);
  return Array.from(variants);
};

export const buildFoodSearchAliases = (foodName: string, rawKeywords: unknown): string[] => {
  const aliasSet = new Set<string>();
  const baseName = stripFoodSearchDecorators(foodName);
  const commaParts = baseName.split(",").map((part) => part.trim()).filter(Boolean);
  const head = commaParts[0] || baseName;
  const descriptorParts = commaParts.slice(1).map((part) => stripFoodSearchDecorators(part)).filter(Boolean);

  const addVariant = (value: string) => {
    const trimmed = String(value || "").trim();
    if (!trimmed) return;

    aliasSet.add(trimmed);

    const normalized = normalizeFoodSearchText(trimmed);
    if (!normalized) return;

    aliasSet.add(normalized);

    const collapsed = normalized.replace(/\s+/g, "");
    if (collapsed.length >= 3) aliasSet.add(collapsed);
  };

  addVariant(baseName);
  addVariant(baseName.replace(/,/g, " "));

  if (head && descriptorParts.length > 0) {
    const descriptorPhrase = descriptorParts.join(" ").trim();
    addVariant(`${descriptorPhrase} ${head}`);

    const firstDescriptor = descriptorParts[0];
    addVariant(`${firstDescriptor} ${head}`);

    for (const descriptorVariant of buildDescriptorSearchVariants(firstDescriptor)) {
      addVariant(`${descriptorVariant} ${head}`);
    }
  }

  const keywordValues = Array.isArray(rawKeywords) ? rawKeywords : [];
  for (const keywordValue of keywordValues) {
    const keyword = String(keywordValue || "").trim();
    if (!keyword) continue;
    addVariant(keyword);
    if (head) addVariant(`${keyword} ${head}`);
  }

  return Array.from(aliasSet);
};

export const getFoodSearchIdentity = (food: FoodRecord | null | undefined): string => (
  String(food?.id || food?.foodId || food?.name || food?.brand || "").trim()
);

export const buildSearchQueryVariants = (query: string): string[] => {
  const normalized = normalizeFoodSearchText(query);
  if (!normalized) return [];

  const variants = new Set<string>([normalized]);
  const collapsed = normalized.replace(/\s+/g, "");
  if (collapsed.length >= 3) variants.add(collapsed);

  return Array.from(variants);
};
