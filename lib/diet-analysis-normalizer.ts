import type {
  DietAnalysisExtractionPayload,
  DietAnalysisLookupType,
  DietAnalysisMealBlock,
  DietAnalysisMealComponent,
  DietAnalysisMealEntry,
  DietAnalysisNormalizedRow,
  DietAnalysisNormalizationMethod,
  DietAnalysisNormalizationResult,
  DietAnalysisRowType,
  DietAnalysisUnit,
} from "./diet-analysis-types";

function createRowId(meal: DietAnalysisMealBlock, entry: DietAnalysisMealEntry, suffix: string): string {
  return `${meal.meal_id}:${entry.entry_id}:${suffix}`;
}

function inferLookupTypeFromRowType(rowType: DietAnalysisRowType): DietAnalysisLookupType {
  if (rowType === "drink") return "drink";
  if (rowType === "mixed_dish") return "mixed_dish";
  return "food";
}

function inheritedQuantity(
  component: DietAnalysisMealComponent | null,
  entry: DietAnalysisMealEntry,
): Pick<DietAnalysisNormalizedRow, "quantity" | "unit" | "unit_text" | "quantity_basis" | "confidence" | "needs_confirmation"> {
  return {
    quantity: component?.quantity ?? entry.quantity ?? null,
    unit: component?.unit ?? entry.unit ?? null,
    unit_text: component?.unit_text ?? entry.unit_text ?? null,
    quantity_basis: component?.quantity_basis ?? entry.quantity_basis,
    confidence: component?.confidence ?? entry.confidence ?? null,
    needs_confirmation: Boolean(component?.needs_confirmation ?? entry.needs_confirmation),
  };
}

function buildNormalizedRow(args: {
  meal: DietAnalysisMealBlock;
  entry: DietAnalysisMealEntry;
  rowType: DietAnalysisRowType;
  normalizationMethod: DietAnalysisNormalizationMethod;
  mentionText: string;
  baseFood: string;
  qualifiers?: string[];
  preparation?: string | null;
  brand?: string | null;
  quantity?: number | null;
  unit?: DietAnalysisUnit | null;
  unitText?: string | null;
  quantityBasis?: DietAnalysisNormalizedRow["quantity_basis"];
  confidence?: number | null;
  needsConfirmation?: boolean;
  explicitComponents?: DietAnalysisMealComponent[];
  sourceComponentId?: string | null;
  sourceComponentIndex?: number | null;
  rowIdSuffix: string;
}): DietAnalysisNormalizedRow {
  return {
    row_id: createRowId(args.meal, args.entry, args.rowIdSuffix),
    row_type: args.rowType,
    lookup_type: inferLookupTypeFromRowType(args.rowType),
    day: args.meal.day,
    meal: args.meal.meal,
    mention_text: args.mentionText,
    base_food: args.baseFood,
    qualifiers: args.qualifiers ?? [],
    preparation: args.preparation ?? null,
    brand: args.brand ?? null,
    quantity: args.quantity ?? null,
    unit: args.unit ?? null,
    unit_text: args.unitText ?? null,
    quantity_basis: args.quantityBasis ?? args.entry.quantity_basis,
    confidence: args.confidence ?? args.entry.confidence ?? null,
    needs_confirmation: args.needsConfirmation ?? args.entry.needs_confirmation,
    ...(args.explicitComponents?.length ? { explicit_components: args.explicitComponents } : {}),
    source_meal_id: args.meal.meal_id,
    source_entry_id: args.entry.entry_id,
    source_component_id: args.sourceComponentId ?? null,
    source_component_index: args.sourceComponentIndex ?? null,
    normalization_method: args.normalizationMethod,
  };
}

function normalizeDirectEntry(meal: DietAnalysisMealBlock, entry: DietAnalysisMealEntry, rowType: DietAnalysisRowType): DietAnalysisNormalizedRow {
  return buildNormalizedRow({
    meal,
    entry,
    rowType,
    normalizationMethod: rowType === "mixed_dish" ? "mixed_dish_direct" : "entry_direct",
    mentionText: entry.mention_text,
    baseFood: entry.base_food,
    qualifiers: entry.qualifiers,
    preparation: entry.preparation,
    brand: entry.brand,
    quantity: entry.quantity,
    unit: entry.unit,
    unitText: entry.unit_text,
    quantityBasis: entry.quantity_basis,
    confidence: entry.confidence,
    needsConfirmation: entry.needs_confirmation,
    explicitComponents: entry.components,
    rowIdSuffix: "direct",
  });
}

function normalizeGroupedComponents(
  meal: DietAnalysisMealBlock,
  entry: DietAnalysisMealEntry,
  rowType: DietAnalysisRowType,
): DietAnalysisNormalizationResult {
  const components = entry.components ?? [];
  if (components.length === 0) {
    return {
      rows: [normalizeDirectEntry(meal, entry, rowType)],
      warnings: [`${entry.entry_id}: Mangler komponenter for ${entry.entry_type}; beholdt gruppen som én rad.`],
    };
  }

  return {
    rows: components.map((component, index) => {
      const inherited = inheritedQuantity(component, entry);
      return buildNormalizedRow({
        meal,
        entry,
        rowType,
        normalizationMethod: "split_group_component",
        mentionText: component.mention_text,
        baseFood: component.base_food,
        qualifiers: component.qualifiers,
        preparation: component.preparation,
        brand: component.brand,
        quantity: inherited.quantity,
        unit: inherited.unit,
        unitText: inherited.unit_text,
        quantityBasis: inherited.quantity_basis,
        confidence: inherited.confidence,
        needsConfirmation: inherited.needs_confirmation || entry.components!.length > 1,
        sourceComponentId: component.component_id,
        sourceComponentIndex: index,
        rowIdSuffix: `component-${index + 1}`,
      });
    }),
    warnings: [],
  };
}

function normalizeBreadPlate(meal: DietAnalysisMealBlock, entry: DietAnalysisMealEntry): DietAnalysisNormalizationResult {
  const rows: DietAnalysisNormalizedRow[] = [];
  const warnings: string[] = [];
  const components = entry.components ?? [];
  const breadBase = components.find((component) => component.role === "bread_base");
  const toppings = components.filter((component) => component.role === "topping");
  const garnish = components.filter((component) => component.role === "garnish");
  const assignments = new Map((entry.serving_structure?.assignments ?? []).map((assignment) => [assignment.component_id, assignment.count]));
  const totalCount = breadBase?.quantity
    ?? entry.serving_structure?.total_count
    ?? entry.quantity
    ?? null;
  const countUnit = breadBase?.unit
    ?? entry.serving_structure?.count_unit
    ?? entry.unit
    ?? "skive";
  const countUnitText = breadBase?.unit_text
    ?? entry.serving_structure?.count_unit_text
    ?? entry.unit_text
    ?? null;

  rows.push(buildNormalizedRow({
    meal,
    entry,
    rowType: "bread_base",
    normalizationMethod: "bread_plate_base",
    mentionText: breadBase?.mention_text ?? entry.mention_text,
    baseFood: breadBase?.base_food ?? entry.base_food,
    qualifiers: breadBase?.qualifiers ?? entry.qualifiers,
    preparation: breadBase?.preparation ?? entry.preparation,
    brand: breadBase?.brand ?? entry.brand,
    quantity: totalCount,
    unit: countUnit,
    unitText: countUnitText,
    quantityBasis: breadBase?.quantity_basis ?? entry.quantity_basis,
    confidence: breadBase?.confidence ?? entry.confidence ?? null,
    needsConfirmation: Boolean(entry.needs_confirmation || totalCount == null),
    sourceComponentId: breadBase?.component_id ?? null,
    sourceComponentIndex: breadBase ? components.indexOf(breadBase) : null,
    rowIdSuffix: "bread-base",
  }));

  for (const [index, topping] of toppings.entries()) {
    const assignedCount = assignments.get(topping.component_id);
    const quantity = topping.quantity ?? assignedCount ?? null;
    const quantityBasis = topping.quantity != null || assignedCount != null
      ? topping.quantity_basis
      : "inferred";
    rows.push(buildNormalizedRow({
      meal,
      entry,
      rowType: "bread_topping",
      normalizationMethod: assignedCount != null ? "bread_plate_assignment" : "bread_plate_component",
      mentionText: topping.mention_text,
      baseFood: topping.base_food,
      qualifiers: topping.qualifiers,
      preparation: topping.preparation,
      brand: topping.brand,
      quantity,
      unit: topping.unit ?? countUnit,
      unitText: topping.unit_text ?? countUnitText,
      quantityBasis,
      confidence: topping.confidence ?? entry.confidence ?? null,
      needsConfirmation: Boolean(topping.needs_confirmation || assignedCount == null),
      sourceComponentId: topping.component_id,
      sourceComponentIndex: components.indexOf(topping),
      rowIdSuffix: `topping-${index + 1}`,
    }));

    if (assignedCount == null) {
      warnings.push(`${entry.entry_id}: Brødpålegg ${topping.component_id} manglet eksplisitt fordeling; raden markeres for kontroll.`);
    }
  }

  for (const [index, component] of garnish.entries()) {
    const inherited = inheritedQuantity(component, entry);
    rows.push(buildNormalizedRow({
      meal,
      entry,
      rowType: "condiment",
      normalizationMethod: "bread_plate_component",
      mentionText: component.mention_text,
      baseFood: component.base_food,
      qualifiers: component.qualifiers,
      preparation: component.preparation,
      brand: component.brand,
      quantity: inherited.quantity,
      unit: inherited.unit,
      unitText: inherited.unit_text,
      quantityBasis: inherited.quantity_basis,
      confidence: inherited.confidence,
      needsConfirmation: true,
      sourceComponentId: component.component_id,
      sourceComponentIndex: components.indexOf(component),
      rowIdSuffix: `garnish-${index + 1}`,
    }));
  }

  return { rows, warnings };
}

function normalizeEntry(meal: DietAnalysisMealBlock, entry: DietAnalysisMealEntry): DietAnalysisNormalizationResult {
  switch (entry.entry_type) {
    case "simple_food":
      return { rows: [normalizeDirectEntry(meal, entry, "simple_food")], warnings: [] };
    case "drink":
      return { rows: [normalizeDirectEntry(meal, entry, "drink")], warnings: [] };
    case "mixed_dish":
      return { rows: [normalizeDirectEntry(meal, entry, "mixed_dish")], warnings: [] };
    case "side_group":
      return normalizeGroupedComponents(meal, entry, "side");
    case "condiment_group":
      return normalizeGroupedComponents(meal, entry, "condiment");
    case "bread_plate":
      return normalizeBreadPlate(meal, entry);
    default:
      return {
        rows: [normalizeDirectEntry(meal, entry, "simple_food")],
        warnings: [`${entry.entry_id}: Ukjent entry_type; behandlet som enkel matvare.`],
      };
  }
}

export function normalizeDietAnalysisExtraction(payload: DietAnalysisExtractionPayload): DietAnalysisNormalizationResult {
  const rows: DietAnalysisNormalizedRow[] = [];
  const warnings: string[] = [];

  for (const meal of payload.meals) {
    for (const entry of meal.entries) {
      const normalized = normalizeEntry(meal, entry);
      rows.push(...normalized.rows);
      warnings.push(...normalized.warnings);
    }
  }

  return {
    rows,
    warnings,
  };
}
