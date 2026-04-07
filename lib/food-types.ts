export const CORE_MEAL_TYPES = [
  "Frokost",
  "Lunsj",
  "Middag",
  "Kveldsmat",
  "Mellommåltid/Snacks",
] as const;

export type CoreMealType = (typeof CORE_MEAL_TYPES)[number];

export type PortionOption = {
  name: string;
  weight: number;
};

export type FoodRecord = {
  id?: string | number;
  foodId?: string | number;
  name?: string;
  portions?: Array<Record<string, unknown>>;
  kcal?: number | null;
  protein?: number | null;
  fat?: number | null;
  carbs?: number | null;
  fiber?: number | null;
  water?: number | null;
  salt?: number | null;
  [key: string]: unknown;
};

const ASCII_MEAL_ALIASES: Record<string, CoreMealType> = {
  frokost: "Frokost",
  lunsj: "Lunsj",
  middag: "Middag",
  kveldsmat: "Kveldsmat",
  mellommaltid: "Mellommåltid/Snacks",
  "mellommaltid/snacks": "Mellommåltid/Snacks",
  snacks: "Mellommåltid/Snacks",
};

function normalizeMealLookupValue(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ");
}

export function normalizeCoreMealType(
  value: unknown,
  fallback: CoreMealType = "Middag",
): CoreMealType {
  if (typeof value !== "string") return fallback;

  const trimmed = value.trim();
  if (CORE_MEAL_TYPES.includes(trimmed as CoreMealType)) {
    return trimmed as CoreMealType;
  }

  return ASCII_MEAL_ALIASES[normalizeMealLookupValue(trimmed)] ?? fallback;
}
