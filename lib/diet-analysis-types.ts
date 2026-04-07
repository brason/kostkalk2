import type { CoreMealType, FoodRecord } from "./food-types";

export const DIET_ANALYSIS_MEALS = [
  "Frokost",
  "Lunsj",
  "Middag",
  "Kveldsmat",
  "Mellommåltid/Snacks",
] as const;

export const DIET_ANALYSIS_ENTRY_TYPES = [
  "simple_food",
  "drink",
  "bread_plate",
  "mixed_dish",
  "side_group",
  "condiment_group",
] as const;

export const DIET_ANALYSIS_COMPONENT_ROLES = [
  "ingredient",
  "bread_base",
  "topping",
  "garnish",
  "side",
  "condiment",
  "drink_addition",
] as const;

export const DIET_ANALYSIS_UNITS = [
  "gram",
  "dl",
  "ml",
  "liter",
  "tsk",
  "ss",
  "kopp",
  "glass",
  "skive",
  "stk",
  "beger",
  "bolle",
  "porsjon",
  "bit",
  "filet",
  "other",
] as const;

export const DIET_ANALYSIS_LOOKUP_TYPES = ["food", "mixed_dish", "drink"] as const;
export const DIET_ANALYSIS_QUANTITY_BASIS = ["direct", "inferred", "unknown"] as const;

export type DietAnalysisMeal = (typeof DIET_ANALYSIS_MEALS)[number];
export type DietAnalysisEntryType = (typeof DIET_ANALYSIS_ENTRY_TYPES)[number];
export type DietAnalysisComponentRole = (typeof DIET_ANALYSIS_COMPONENT_ROLES)[number];
export type DietAnalysisUnit = (typeof DIET_ANALYSIS_UNITS)[number];
export type DietAnalysisLookupType = (typeof DIET_ANALYSIS_LOOKUP_TYPES)[number];
export type DietAnalysisQuantityBasis = (typeof DIET_ANALYSIS_QUANTITY_BASIS)[number];
export type DietAnalysisResolutionStatus = "matched" | "review" | "unresolved";
export type DietAnalysisRunStatus = "running" | "completed" | "failed";
export type DietAnalysisNormalizationStatus = "not_started" | "normalized" | "failed_extraction" | "failed_normalization" | "completed";
export type DietAnalysisRowType = "simple_food" | "drink" | "bread_base" | "bread_topping" | "mixed_dish" | "side" | "condiment";
export type DietAnalysisNormalizationMethod =
  | "entry_direct"
  | "mixed_dish_direct"
  | "split_group_component"
  | "bread_plate_base"
  | "bread_plate_assignment"
  | "bread_plate_component"
  | "component_direct";

export type DietAnalysisImagePayload = {
  mimeType: string;
  data: string;
  name?: string;
};

export type DietAnalysisMealComponent = {
  component_id: string;
  role: DietAnalysisComponentRole;
  mention_text: string;
  base_food: string;
  qualifiers: string[];
  preparation: string | null;
  brand: string | null;
  quantity: number | null;
  unit: DietAnalysisUnit | null;
  unit_text: string | null;
  quantity_basis: DietAnalysisQuantityBasis;
  confidence: number | null;
  needs_confirmation: boolean;
};

export type DietAnalysisServingAssignment = {
  component_id: string;
  count: number;
};

export type DietAnalysisServingStructure = {
  mode: "none" | "counted_components";
  total_count: number | null;
  count_unit: DietAnalysisUnit | null;
  count_unit_text: string | null;
  assignments: DietAnalysisServingAssignment[];
};

export type DietAnalysisMealEntry = {
  entry_id: string;
  entry_type: DietAnalysisEntryType;
  mention_text: string;
  base_food: string;
  qualifiers: string[];
  preparation: string | null;
  brand: string | null;
  quantity: number | null;
  unit: DietAnalysisUnit | null;
  unit_text: string | null;
  quantity_basis: DietAnalysisQuantityBasis;
  confidence: number | null;
  needs_confirmation: boolean;
  components?: DietAnalysisMealComponent[];
  serving_structure?: DietAnalysisServingStructure | null;
};

export type DietAnalysisMealBlock = {
  meal_id: string;
  day: number;
  meal: DietAnalysisMeal;
  source_span_text: string;
  entries: DietAnalysisMealEntry[];
};

export type DietAnalysisExtractionPayload = {
  analysis_version: "v3";
  meals: DietAnalysisMealBlock[];
  source_text_summary?: string;
  global_warnings?: string[];
};

export type ResolverFoodRecord = {
  food_id: string;
  canonical_name: string;
  normalized_name: string;
  food_group_id: string | null;
  edible_part_percent: number | null;
  kcal: number | null;
  protein: number | null;
  fat: number | null;
  carbs: number | null;
  fiber: number | null;
  water: number | null;
  salt: number | null;
  canonical_tokens: string[];
  descriptor_tokens: string[];
  canonical_search_text: string;
  portions_json: Array<Record<string, unknown>>;
  nutrients_json: Record<string, unknown>;
  source_import_id: string | null;
  created_at?: string;
  updated_at?: string;
};

export type DietAnalysisCandidate = {
  rank: number;
  food_id: string;
  food_name: string;
  score: number;
  match_features: {
    base_food_overlap: number;
    qualifier_overlap_count: number;
    preparation_match: boolean;
    unmatched_tokens: string[];
  };
};

export type DietAnalysisNormalizedRow = {
  row_id: string;
  row_type: DietAnalysisRowType;
  lookup_type: DietAnalysisLookupType;
  day: number;
  meal: DietAnalysisMeal;
  mention_text: string;
  base_food: string;
  qualifiers: string[];
  preparation: string | null;
  brand: string | null;
  quantity: number | null;
  unit: DietAnalysisUnit | null;
  unit_text: string | null;
  quantity_basis: DietAnalysisQuantityBasis;
  confidence: number | null;
  needs_confirmation: boolean;
  explicit_components?: DietAnalysisMealComponent[];
  source_meal_id: string;
  source_entry_id: string;
  source_component_id: string | null;
  source_component_index: number | null;
  normalization_method: DietAnalysisNormalizationMethod;
};

export type DietAnalysisResolvedRow = DietAnalysisNormalizedRow & {
  resolution_status: DietAnalysisResolutionStatus;
  selected_food_id: string | null;
  selected_food_name: string | null;
  selected_food: FoodRecord | null;
  resolver_confidence: number;
  review_reasons: string[];
  matching_method: string;
  candidates: DietAnalysisCandidate[];
};

export type DietAnalysisRunRecord = {
  id: string;
  status: DietAnalysisRunStatus;
  input_text: string | null;
  images_json: DietAnalysisImagePayload[];
  model_name: string;
  raw_response_text: string | null;
  raw_extraction_json: DietAnalysisExtractionPayload | null;
  item_count: number;
  meal_count: number;
  entry_count: number;
  row_count: number;
  normalization_status: DietAnalysisNormalizationStatus;
  extraction_warnings_json: string[];
  normalization_warnings_json: string[];
  error_message: string | null;
  created_at: string;
  completed_at: string | null;
  updated_at: string;
};

export type DietAnalysisSummary = {
  run_id: string;
  status: DietAnalysisRunStatus;
  row_count: number;
  matched_count: number;
  review_count: number;
  unresolved_count: number;
};

export type DietAnalysisDebug = {
  meal_count: number;
  entry_count: number;
  normalized_row_count: number;
  extraction_warnings: string[];
  normalization_warnings: string[];
};

export type DietAnalysisResponse = {
  run: DietAnalysisRunRecord;
  rows: DietAnalysisResolvedRow[];
  summary: DietAnalysisSummary;
  debug: DietAnalysisDebug;
};

export type DietAnalysisNormalizationResult = {
  rows: DietAnalysisNormalizedRow[];
  warnings: string[];
};

export function isDietAnalysisMeal(value: unknown): value is DietAnalysisMeal {
  return DIET_ANALYSIS_MEALS.includes(value as DietAnalysisMeal);
}

export function toCoreMealType(value: DietAnalysisMeal): CoreMealType {
  return value;
}
