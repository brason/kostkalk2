import { z } from "zod";
import {
  DIET_ANALYSIS_COMPONENT_ROLES,
  DIET_ANALYSIS_ENTRY_TYPES,
  DIET_ANALYSIS_LOOKUP_TYPES,
  DIET_ANALYSIS_MEALS,
  DIET_ANALYSIS_QUANTITY_BASIS,
  DIET_ANALYSIS_UNITS,
  type DietAnalysisExtractionPayload,
  type DietAnalysisMealBlock,
  type DietAnalysisMealComponent,
  type DietAnalysisMealEntry,
  type DietAnalysisServingStructure,
} from "./diet-analysis-types";

const MAX_MEALS = 12;
const MAX_ENTRIES_PER_MEAL = 24;
const MAX_COMPONENTS_PER_ENTRY = 10;
const MAX_ASSIGNMENTS_PER_ENTRY = 12;
const MAX_WARNINGS = 20;

const shortStringSchema = z.string();
const mediumStringSchema = z.string();
const longStringSchema = z.string();
const nullableShortStringSchema = z.string().nullable();
const nullableFiniteNumberSchema = z.number().nullable();

const mealSchema = z.enum(DIET_ANALYSIS_MEALS);
const entryTypeSchema = z.enum(DIET_ANALYSIS_ENTRY_TYPES);
const componentRoleSchema = z.enum(DIET_ANALYSIS_COMPONENT_ROLES);
const quantityBasisSchema = z.enum(DIET_ANALYSIS_QUANTITY_BASIS);
const unitSchema = z.enum(DIET_ANALYSIS_UNITS);
const lookupTypeSchema = z.enum(DIET_ANALYSIS_LOOKUP_TYPES);

const qualifiersSchema = z.array(shortStringSchema);

const servingAssignmentSchema = z.object({
  component_id: shortStringSchema,
  count: z.number(),
});

const servingStructureSchema = z.object({
  mode: z.enum(["none", "counted_components"]),
  total_count: z.number().nullable().optional(),
  count_unit: unitSchema.nullable().optional(),
  count_unit_text: nullableShortStringSchema.optional(),
  assignments: z.array(servingAssignmentSchema).optional(),
});

const componentSchema = z.object({
  component_id: shortStringSchema,
  role: componentRoleSchema,
  mention_text: mediumStringSchema,
  base_food: shortStringSchema,
  qualifiers: qualifiersSchema,
  preparation: nullableShortStringSchema.optional(),
  brand: nullableShortStringSchema.optional(),
  quantity: z.number(),
  unit: unitSchema,
  unit_text: nullableShortStringSchema.optional(),
  quantity_basis: quantityBasisSchema,
  confidence: z.number().nullable().optional(),
  needs_confirmation: z.boolean().optional(),
});

const entrySchema = z.object({
  entry_id: shortStringSchema,
  entry_type: entryTypeSchema,
  mention_text: mediumStringSchema,
  base_food: shortStringSchema,
  qualifiers: qualifiersSchema,
  preparation: nullableShortStringSchema.optional(),
  brand: nullableShortStringSchema.optional(),
  quantity: z.number(),
  unit: unitSchema,
  unit_text: nullableShortStringSchema.optional(),
  quantity_basis: quantityBasisSchema,
  confidence: z.number().nullable().optional(),
  needs_confirmation: z.boolean().optional(),
  components: z.array(componentSchema).optional(),
  serving_structure: servingStructureSchema.nullable().optional(),
});

const mealBlockSchema = z.object({
  meal_id: shortStringSchema,
  day: z.number(),
  meal: mealSchema,
  source_span_text: longStringSchema,
  entries: z.array(entrySchema),
});

export const dietAnalysisExtractionPayloadSchema = z.object({
  analysis_version: z.literal("v3"),
  meals: z.array(mealBlockSchema),
  source_text_summary: mediumStringSchema.optional(),
  global_warnings: z.array(mediumStringSchema).optional(),
});

export const dietAnalysisExtractionJsonSchema = z.toJSONSchema(dietAnalysisExtractionPayloadSchema);

export const dietAnalysisRefinementSchema = z.object({
  refinements: z.array(z.object({
    row_id: z.string(),
    suggested_food_id: z.string().nullable(),
    suggested_quantity: z.number().nullable(),
    suggested_unit: unitSchema.nullable(),
    rationale: z.string().optional(),
  })),
});

export const dietAnalysisRefinementJsonSchema = z.toJSONSchema(dietAnalysisRefinementSchema);

function normalizeUnit(value: z.infer<typeof unitSchema> | null | undefined): z.infer<typeof unitSchema> | null {
  return value ?? null;
}

function sanitizeRequiredString(value: string, maxLength: number): string | null {
  const trimmed = value.trim().slice(0, maxLength);
  return trimmed.length > 0 ? trimmed : null;
}

function sanitizeOptionalString(value: string | null | undefined, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().slice(0, maxLength);
  return trimmed.length > 0 ? trimmed : null;
}

function sanitizeNullableNumber(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  return value;
}

function sanitizeConfidence(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(1, value));
}

function sanitizeQualifiers(values: string[]): string[] {
  return values
    .map((value) => sanitizeRequiredString(value, 80))
    .filter((value): value is string => Boolean(value))
    .slice(0, 12);
}

function normalizeServingStructure(value: z.infer<typeof servingStructureSchema> | null | undefined): DietAnalysisServingStructure | null {
  if (!value) return null;
  return {
    mode: value.mode,
    total_count: typeof value.total_count === "number" && Number.isInteger(value.total_count)
      ? Math.max(1, Math.min(24, value.total_count))
      : null,
    count_unit: normalizeUnit(value.count_unit),
    count_unit_text: value.count_unit === "other" ? sanitizeOptionalString(value.count_unit_text, 80) : null,
    assignments: (value.assignments ?? [])
      .map((assignment) => ({
        component_id: sanitizeRequiredString(assignment.component_id, 80),
        count: Number.isInteger(assignment.count) ? Math.max(1, Math.min(24, assignment.count)) : null,
      }))
      .filter((assignment): assignment is { component_id: string; count: number } => Boolean(assignment.component_id) && typeof assignment.count === "number")
      .slice(0, MAX_ASSIGNMENTS_PER_ENTRY),
  };
}

function normalizeComponent(value: z.infer<typeof componentSchema>): DietAnalysisMealComponent {
  const componentId = sanitizeRequiredString(value.component_id, 80);
  const mentionText = sanitizeRequiredString(value.mention_text, 180);
  const baseFood = sanitizeRequiredString(value.base_food, 80);
  if (!componentId || !mentionText || !baseFood) {
    throw new Error("Ugyldig komponent i meal graph.");
  }

  const unit = value.unit || "other";
  return {
    component_id: componentId,
    role: value.role,
    mention_text: mentionText,
    base_food: baseFood,
    qualifiers: sanitizeQualifiers(value.qualifiers),
    preparation: sanitizeOptionalString(value.preparation, 80),
    brand: sanitizeOptionalString(value.brand, 80),
    quantity: typeof value.quantity === 'number' ? value.quantity : 1,
    unit,
    unit_text: unit === "other" ? sanitizeOptionalString(value.unit_text, 80) : null,
    quantity_basis: value.quantity_basis,
    confidence: sanitizeConfidence(value.confidence),
    needs_confirmation: Boolean(value.needs_confirmation),
  };
}

function normalizeEntry(value: z.infer<typeof entrySchema>): DietAnalysisMealEntry {
  const entryId = sanitizeRequiredString(value.entry_id, 80);
  const mentionText = sanitizeRequiredString(value.mention_text, 180);
  const baseFood = sanitizeRequiredString(value.base_food, 80);
  if (!entryId || !mentionText || !baseFood) {
    throw new Error("Ugyldig entry i meal graph.");
  }

  const unit = value.unit || "other";
  return {
    entry_id: entryId,
    entry_type: value.entry_type,
    mention_text: mentionText,
    base_food: baseFood,
    qualifiers: sanitizeQualifiers(value.qualifiers),
    preparation: sanitizeOptionalString(value.preparation, 80),
    brand: sanitizeOptionalString(value.brand, 80),
    quantity: typeof value.quantity === 'number' ? value.quantity : 1,
    unit,
    unit_text: unit === "other" ? sanitizeOptionalString(value.unit_text, 80) : null,
    quantity_basis: value.quantity_basis,
    confidence: sanitizeConfidence(value.confidence),
    needs_confirmation: Boolean(value.needs_confirmation),
    ...(value.components?.length ? { components: value.components.slice(0, MAX_COMPONENTS_PER_ENTRY).map(normalizeComponent) } : {}),
    ...(value.serving_structure ? { serving_structure: normalizeServingStructure(value.serving_structure) } : {}),
  };
}

function normalizeMeal(value: z.infer<typeof mealBlockSchema>): DietAnalysisMealBlock {
  const mealId = sanitizeRequiredString(value.meal_id, 80);
  const sourceSpanText = sanitizeRequiredString(value.source_span_text, 500);
  if (!mealId || !sourceSpanText) {
    throw new Error("Ugyldig meal block i meal graph.");
  }

  return {
    meal_id: mealId,
    day: Number.isInteger(value.day) ? Math.max(1, Math.min(14, value.day)) : 1,
    meal: value.meal,
    source_span_text: sourceSpanText,
    entries: value.entries.slice(0, MAX_ENTRIES_PER_MEAL).map(normalizeEntry),
  };
}

function hasValidOtherUnitUsage(payload: DietAnalysisExtractionPayload): boolean {
  const validateUnit = (unit: string | null, unitText: string | null): boolean => {
    if (unit !== "other") return true;
    return Boolean(unitText && unitText.trim().length > 0);
  };

  return payload.meals.every((meal) => meal.entries.every((entry) => {
    if (!validateUnit(entry.unit, entry.unit_text)) return false;
    return (entry.components ?? []).every((component) => validateUnit(component.unit, component.unit_text));
  }));
}

function hasValidLookupSemantics(payload: DietAnalysisExtractionPayload): boolean {
  return payload.meals.every((meal) => meal.entries.every((entry) => {
    const lookupType = entry.entry_type === "drink"
      ? "drink"
      : entry.entry_type === "mixed_dish"
        ? "mixed_dish"
        : "food";
    return lookupTypeSchema.safeParse(lookupType).success;
  }));
}

export function parseDietAnalysisExtractionPayload(value: unknown): DietAnalysisExtractionPayload | null {
  const parsed = dietAnalysisExtractionPayloadSchema.safeParse(value);
  if (!parsed.success) return null;

  let meals: DietAnalysisMealBlock[];
  try {
    meals = parsed.data.meals.slice(0, MAX_MEALS).map(normalizeMeal);
  } catch {
    return null;
  }

  if (meals.length === 0) return null;

  const payload: DietAnalysisExtractionPayload = {
    analysis_version: "v3",
    meals,
    ...(sanitizeOptionalString(parsed.data.source_text_summary, 180) ? { source_text_summary: sanitizeOptionalString(parsed.data.source_text_summary, 180) ?? undefined } : {}),
    ...(parsed.data.global_warnings?.length
      ? {
        global_warnings: parsed.data.global_warnings
          .map((warning) => sanitizeOptionalString(warning, 180))
          .filter((warning): warning is string => Boolean(warning))
          .slice(0, MAX_WARNINGS),
      }
      : {}),
  };

  if (!hasValidOtherUnitUsage(payload)) return null;
  if (!hasValidLookupSemantics(payload)) return null;

  return payload;
}
