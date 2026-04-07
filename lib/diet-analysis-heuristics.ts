import { formatMealSectionForAi, splitAnalyzeTextIntoMealSections } from "./analysis-text-coverage";
import type {
  DietAnalysisComponentRole,
  DietAnalysisEntryType,
  DietAnalysisExtractionPayload,
  DietAnalysisMeal,
  DietAnalysisMealBlock,
  DietAnalysisMealComponent,
  DietAnalysisMealEntry,
  DietAnalysisQuantityBasis,
  DietAnalysisServingAssignment,
  DietAnalysisServingStructure,
  DietAnalysisUnit,
} from "./diet-analysis-types";

type ParsedQuantity = {
  quantity: number | null;
  unit: DietAnalysisUnit | null;
  unit_text: string | null;
  quantity_basis: DietAnalysisQuantityBasis;
  remainder: string;
};

const STOPWORDS = new Set([
  "ca",
  "cirka",
  "laget",
  "laget",
  "pa",
  "på",
  "med",
  "og",
  "en",
  "et",
  "litt",
  "par",
  "dryss",
  "liten",
  "lite",
  "mellomstor",
  "stor",
  "medium",
  "kjøpebrød",
  "kjopbrod",
  "kjøpebrod",
]);

const BREAD_WORDS = /(brod|brød|knekkebrod|knekkebrød)/i;
const DRINK_WORDS = /\b(kaffe|te|latte|juice|saft|melk|cappuccino|espresso|drikke)\b/i;
const VEGETABLE_WORDS = /(brokkoli|gulrot|agurk|paprika|paprikaring)/i;

function normalizeText(value: string): string {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/æ/g, "ae")
    .replace(/ø/g, "o")
    .replace(/å/g, "a")
    .replace(/[()]/g, " ")
    .replace(/[^a-z0-9.%/,\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function humanizeNormalized(value: string): string {
  return value
    .replace(/\s+/g, " ")
    .trim();
}

function toNumber(value: string | null | undefined): number | null {
  if (!value) return null;
  const normalized = value.replace(",", ".").trim();
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function splitBulletLines(sectionText: string): string[] {
  return formatMealSectionForAi(sectionText)
    .split(/\n+/)
    .map((line) => line.replace(/^- /, "").trim())
    .filter(Boolean);
}

function uniqueStrings(values: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    if (!trimmed) continue;
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

function createMealId(day: number, meal: DietAnalysisMeal, mealIndex: number): string {
  return `meal-${day}-${mealIndex + 1}-${normalizeText(meal).replace(/\s+/g, "-")}`;
}

function createEntryId(mealId: string, index: number): string {
  return `${mealId}-entry-${index + 1}`;
}

function createComponentId(entryId: string, index: number): string {
  return `${entryId}-component-${index + 1}`;
}

function takeBrandFromParenthetical(text: string): { text: string; brand: string | null } {
  const match = text.match(/\(([^)]+)\)/);
  if (!match) return { text: text.trim(), brand: null };
  const candidate = String(match[1] || "").trim();
  const brand = candidate && /[A-ZÆØÅ][a-zæøå]+(?:\s+[A-ZÆØÅ][a-zæøå]+)*/.test(candidate) ? candidate : null;
  return {
    text: text.replace(match[0], "").replace(/\s+/g, " ").trim(),
    brand,
  };
}

function deriveDescriptor(text: string): {
  mention_text: string;
  base_food: string;
  qualifiers: string[];
  preparation: string | null;
  brand: string | null;
} {
  const mentionText = text.replace(/\s+/g, " ").trim().replace(/[.]+$/, "");
  const parenthetical = takeBrandFromParenthetical(mentionText);
  const normalized = normalizeText(parenthetical.text);
  const qualifiers = new Set<string>();
  let preparation: string | null = null;
  let brand = parenthetical.brand;
  let baseFood = humanizeNormalized(normalized);

  const applyMatch = (pattern: RegExp, descriptor: {
    base_food: string;
    qualifiers?: string[];
    preparation?: string | null;
    brand?: string | null;
  }): boolean => {
    if (!pattern.test(normalized)) return false;
    baseFood = descriptor.base_food;
    for (const qualifier of descriptor.qualifiers ?? []) qualifiers.add(qualifier);
    preparation = descriptor.preparation ?? preparation;
    brand = descriptor.brand ?? brand;
    return true;
  };

  applyMatch(/\bcaffe latte\b|\blatte\b/, { base_food: "latte" });
  applyMatch(/\bsvart kaffe\b/, { base_food: "kaffe", qualifiers: ["svart"] });
  applyMatch(/\bgronn te\b/, { base_food: "te", qualifiers: ["grønn"] });
  applyMatch(/\blettmelk\b/, { base_food: "melk", qualifiers: ["lett"] });
  applyMatch(/\beplejuice\b/, { base_food: "juice", qualifiers: ["eple"] });
  applyMatch(/\bsukkerfri saft\b/, { base_food: "saft", qualifiers: ["sukkerfri"] });
  applyMatch(/\bhavregrot\b/, { base_food: "havregrøt" });
  applyMatch(/\bhavregryn\b/, { base_food: "havregryn" });
  applyMatch(/\bgulost\b/, { base_food: "gulost" });
  applyMatch(/\bkokt skinke\b/, { base_food: "skinke", qualifiers: ["kokt"] });
  applyMatch(/\bovnsbakt leverpostei\b/, { base_food: "leverpostei", qualifiers: ["ovnsbakt"] });
  applyMatch(/\bleverpostei\b/, { base_food: "leverpostei" });
  applyMatch(/\bgrov(e|t)?\s+knekkebrod\b|\bgrov(e|t)?\s+knekkebrød\b|\bgrovknekkebrod\b|\bgrovknekkebrød\b/, { base_food: "knekkebrød", qualifiers: ["grovt"] });
  applyMatch(/\bgrov(e|t)?\s+brod\b|\bgrov(e|t)?\s+brød\b|\bgrovbrod\b|\bgrovbrød\b/, { base_food: "brød", qualifiers: ["grovt"] });
  applyMatch(/\bknekkebrod\b|\bknekkebrød\b/, { base_food: "knekkebrød" });
  applyMatch(/\bbrod\b|\bbrød\b/, { base_food: "brød" });
  applyMatch(/\bhvetebolle\b/, { base_food: "hvetebolle" });
  applyMatch(/\bmelkesjokolade\b/, { base_food: "melkesjokolade" });
  applyMatch(/\blaksefilet\b|\blaks\b/, { base_food: "laks" });
  applyMatch(/\blettromme\b|\blettrømme\b/, { base_food: "rømme", qualifiers: ["lett"] });
  applyMatch(/\bpotet(er)?\b/, { base_food: "potet" });
  applyMatch(/\bbrokkoli\b/, { base_food: "brokkoli" });
  applyMatch(/\bgulrot\b/, { base_food: "gulrot" });
  applyMatch(/\bagurk\b/, { base_food: "agurk" });
  applyMatch(/\bpaprika(ringer)?\b/, { base_food: "paprika" });
  applyMatch(/\bsylteagurk\b/, { base_food: "sylteagurk" });
  applyMatch(/\brosiner\b/, { base_food: "rosiner" });
  applyMatch(/\bkanel\b/, { base_food: "kanel" });
  applyMatch(/\bsukker\b/, { base_food: "sukker" });

  if (/\bstekt\b/.test(normalized)) preparation = "stekt";
  if (/\bkokt\b/.test(normalized) && !qualifiers.has("kokt")) qualifiers.add("kokt");
  if (/\bovnsbakt\b/.test(normalized) && !qualifiers.has("ovnsbakt")) qualifiers.add("ovnsbakt");
  if (/\bgrov(e|t)?\b/.test(normalized) && (baseFood === "brød" || baseFood === "knekkebrød")) qualifiers.add("grovt");

  if (!baseFood) {
    const fallbackTokens = normalized
      .split(/\s+/)
      .filter((token) => token && !STOPWORDS.has(token) && !/^\d/.test(token));
    baseFood = humanizeNormalized(fallbackTokens.slice(-3).join(" "));
  }

  return {
    mention_text: mentionText,
    base_food: baseFood || mentionText,
    qualifiers: uniqueStrings([...qualifiers]),
    preparation,
    brand,
  };
}

function parseLeadingQuantity(text: string): ParsedQuantity {
  const trimmed = text.trim().replace(/[.]+$/, "");
  const sizedDrinkMatch = trimmed.match(/^(\d+(?:[.,]\d+)?)\s+(liten|mellomstor|stor|medium)\s+(.+)$/i);
  if (sizedDrinkMatch) {
    return {
      quantity: toNumber(sizedDrinkMatch[1]),
      unit: null,
      unit_text: null,
      quantity_basis: "direct",
      remainder: String(sizedDrinkMatch[3] || "").trim(),
    };
  }

  const explicitMatch = trimmed.match(/^(\d+(?:[.,]\d+)?)\s+(gram|dl|ml|liter|tsk|ts|ss|kopp|glass|skive|skiver|stk|beger|bolle|porsjon|biter|bit|filet)\b\.?\s*(.*)$/i);
  if (explicitMatch) {
    const rawUnit = normalizeText(explicitMatch[2] || "");
    const unitMap: Record<string, DietAnalysisUnit> = {
      gram: "gram",
      dl: "dl",
      ml: "ml",
      liter: "liter",
      tsk: "tsk",
      ts: "tsk",
      ss: "ss",
      kopp: "kopp",
      glass: "glass",
      skive: "skive",
      skiver: "skive",
      stk: "stk",
      beger: "beger",
      bolle: "bolle",
      porsjon: "porsjon",
      bit: "bit",
      biter: "bit",
      filet: "filet",
    };
    return {
      quantity: toNumber(explicitMatch[1]),
      unit: unitMap[rawUnit] ?? null,
      unit_text: null,
      quantity_basis: "direct",
      remainder: String(explicitMatch[3] || "").trim(),
    };
  }

  const genericMatch = trimmed.match(/^(\d+(?:[.,]\d+)?)\s+(.+)$/);
  if (genericMatch) {
    return {
      quantity: toNumber(genericMatch[1]),
      unit: null,
      unit_text: null,
      quantity_basis: "direct",
      remainder: String(genericMatch[2] || "").trim(),
    };
  }

  return {
    quantity: null,
    unit: null,
    unit_text: null,
    quantity_basis: "unknown",
    remainder: trimmed,
  };
}

function makeComponent(args: {
  entryId: string;
  index: number;
  role: DietAnalysisComponentRole;
  text: string;
  quantity?: number | null;
  unit?: DietAnalysisUnit | null;
  unit_text?: string | null;
  quantity_basis?: DietAnalysisQuantityBasis;
}): DietAnalysisMealComponent | null {
  const quantityInfo = parseLeadingQuantity(args.text);
  const descriptor = deriveDescriptor(quantityInfo.remainder || args.text);
  if (!descriptor.base_food) return null;

  const unit = args.unit ?? quantityInfo.unit ?? "gram";
  const quantity = args.quantity ?? quantityInfo.quantity ?? 1;

  return {
    component_id: createComponentId(args.entryId, args.index),
    role: args.role,
    mention_text: descriptor.mention_text,
    base_food: descriptor.base_food,
    qualifiers: descriptor.qualifiers,
    preparation: descriptor.preparation,
    brand: descriptor.brand,
    quantity,
    unit,
    unit_text: args.unit_text ?? quantityInfo.unit_text,
    quantity_basis: args.quantity_basis ?? quantityInfo.quantity_basis,
    confidence: null,
    needs_confirmation: false,
  };
}

function parseDelimitedPhrases(text: string): string[] {
  const protectedText = text.replace(/(\d),(\d)/g, "$1__DECIMAL__$2");
  return protectedText
    .split(/\s*,\s*|\s+\bog\b\s+/i)
    .map((part) => part.replace(/__DECIMAL__/g, ",").trim().replace(/[.]+$/, ""))
    .filter(Boolean);
}

function looksLikeDrinkText(text: string): boolean {
  return DRINK_WORDS.test(normalizeText(text));
}

function looksLikeCondimentLine(text: string): boolean {
  const normalized = normalizeText(text);
  return /\b(tsk|ts|ss|dryss|neve|litt)\b/.test(normalized) || /\bsukker|kanel|rosiner|sylteagurk\b/.test(normalized);
}

function looksLikeVegetableGroup(text: string): boolean {
  const normalized = normalizeText(text);
  return /\bog\b/.test(normalized) && VEGETABLE_WORDS.test(normalized);
}

function parseDrinkEntries(mealId: string, line: string): DietAnalysisMealEntry[] {
  const cleaned = line.replace(/^drikke\s*:?\s*/i, "").trim();
  return parseDelimitedPhrases(cleaned).map((part, index): DietAnalysisMealEntry => {
    const quantityInfo = parseLeadingQuantity(part);
    const descriptor = deriveDescriptor(quantityInfo.remainder || part);
    const normalized = normalizeText(descriptor.mention_text);
    const inferredUnit: DietAnalysisUnit = quantityInfo.unit ?? (/(latte|kaffe|te)/.test(normalized) ? "kopp" : "glass");
    return {
      entry_id: createEntryId(mealId, index),
      entry_type: "drink",
      mention_text: descriptor.mention_text,
      base_food: descriptor.base_food,
      qualifiers: descriptor.qualifiers,
      preparation: descriptor.preparation,
      brand: descriptor.brand,
      quantity: quantityInfo.quantity ?? 1,
      unit: inferredUnit,
      unit_text: null,
      quantity_basis: quantityInfo.quantity_basis,
      confidence: null,
      needs_confirmation: false,
    };
  }).filter((entry) => Boolean(entry.base_food));
}

function parsePorridgeEntry(mealId: string, line: string): DietAnalysisMealEntry | null {
  if (!/\bhavregr[oø]t\b/i.test(line)) return null;
  const quantityInfo = parseLeadingQuantity(line);
  const descriptor = deriveDescriptor(quantityInfo.remainder || line);
  const entryId = createEntryId(mealId, 0);
  const components: DietAnalysisMealComponent[] = [];
  const ingredientMatch = line.match(/\((?:laget på|laget pa)\s+([^)]+)\)/i);
  if (ingredientMatch) {
    const ingredientParts = parseDelimitedPhrases(String(ingredientMatch[1] || ""));
    for (const [index, part] of ingredientParts.entries()) {
      const component = makeComponent({
        entryId,
        index,
        role: "ingredient",
        text: part,
      });
      if (component) components.push(component);
    }
  }

  return {
    entry_id: entryId,
    entry_type: "mixed_dish",
    mention_text: descriptor.mention_text,
    base_food: descriptor.base_food,
    qualifiers: descriptor.qualifiers,
    preparation: descriptor.preparation,
    brand: descriptor.brand,
    quantity: quantityInfo.quantity ?? 1,
    unit: quantityInfo.unit ?? "porsjon",
    unit_text: quantityInfo.unit_text,
    quantity_basis: quantityInfo.quantity_basis,
    confidence: null,
    needs_confirmation: false,
    ...(components.length ? { components } : {}),
  };
}

function parseSimpleEntry(mealId: string, line: string, entryIndex: number, entryType: DietAnalysisEntryType = "simple_food"): DietAnalysisMealEntry | null {
  const quantityInfo = parseLeadingQuantity(line);
  const descriptor = deriveDescriptor(quantityInfo.remainder || line);
  if (!descriptor.base_food) return null;

  let unit = quantityInfo.unit;
  if (!unit && quantityInfo.quantity != null && Number.isInteger(quantityInfo.quantity) && !looksLikeDrinkText(line)) {
    if (/\bpotet(er)?\b/i.test(line)) unit = "stk";
    if (/\blaksefilet\b/i.test(line)) unit = "filet";
  }

  return {
    entry_id: createEntryId(mealId, entryIndex),
    entry_type: entryType,
    mention_text: descriptor.mention_text,
    base_food: descriptor.base_food,
    qualifiers: descriptor.qualifiers,
    preparation: descriptor.preparation,
    brand: descriptor.brand,
    quantity: quantityInfo.quantity ?? 1,
    unit: unit ?? "stk",
    unit_text: quantityInfo.unit_text,
    quantity_basis: quantityInfo.quantity_basis,
    confidence: null,
    needs_confirmation: false,
  };
}

function parseGroupedEntry(
  mealId: string,
  line: string,
  entryIndex: number,
  entryType: "side_group" | "condiment_group",
  role: DietAnalysisComponentRole,
): DietAnalysisMealEntry | null {
  const entry = parseSimpleEntry(mealId, line, entryIndex, entryType);
  if (!entry) return null;
  const parts = parseDelimitedPhrases(line);
  const components = parts.map((part, index) => makeComponent({
    entryId: entry.entry_id,
    index,
    role,
    text: part,
  })).filter((component): component is DietAnalysisMealComponent => Boolean(component));

  return {
    ...entry,
    ...(components.length ? { components } : {}),
  };
}

function parseBreadAssignments(entryId: string, text: string): {
  toppings: DietAnalysisMealComponent[];
  assignments: DietAnalysisServingAssignment[];
} {
  const toppings: DietAnalysisMealComponent[] = [];
  const assignments: DietAnalysisServingAssignment[] = [];

  const parts = text
    .split(/\s+\bog\b\s+/i)
    .map((part) => part.trim().replace(/[.]+$/, ""))
    .filter(Boolean);

  for (const [index, part] of parts.entries()) {
    const match = part.match(/^(\d+(?:[.,]\d+)?)\s+(?:[a-zæøå]+(?:skive|skiver|stk|knekkebr[oø]d|brod|brød))?\s*med\s+(.+)$/i)
      ?? part.match(/^med\s+(.+)$/i);
    const quantity = match ? toNumber(match[1]) : null;
    const targetText = match ? String(match[2] || "") : part.replace(/^med\s+/i, "");
    const component = makeComponent({
      entryId,
      index: index + 1,
      role: "topping",
      text: targetText,
      quantity: null,
      quantity_basis: quantity != null ? "inferred" : "unknown",
    });
    if (!component) continue;
    toppings.push(component);
    if (quantity != null) {
      assignments.push({
        component_id: component.component_id,
        count: quantity,
      });
    }
  }

  return { toppings, assignments };
}

function parseBreadPlateEntry(mealId: string, line: string, entryIndex: number): DietAnalysisMealEntry | null {
  if (!BREAD_WORDS.test(normalizeText(line))) return null;

  const normalized = line.replace(/[.]+$/, "").trim();
  const colonIndex = normalized.indexOf(":");
  let breadClause = normalized;
  let assignmentClause = "";
  if (colonIndex >= 0) {
    breadClause = normalized.slice(0, colonIndex).trim();
    assignmentClause = normalized.slice(colonIndex + 1).trim();
  }

  const withMed = colonIndex < 0 ? breadClause.match(/^(.*?\b(?:brød|brod|knekkebrød|knekkebrod)\b(?:\s*\([^)]*\))?)\s+med\s+(.+)$/i) : null;
  if (withMed) {
    breadClause = String(withMed[1] || "").trim();
    assignmentClause = String(withMed[2] || "").trim();
  }

  const breadQuantity = parseLeadingQuantity(breadClause);
  const breadDescriptor = deriveDescriptor(breadQuantity.remainder || breadClause);
  const entryId = createEntryId(mealId, entryIndex);
  const components: DietAnalysisMealComponent[] = [];
  const breadBase = makeComponent({
    entryId,
    index: 0,
    role: "bread_base",
    text: breadClause,
    quantity: breadQuantity.quantity,
    unit: breadQuantity.unit ?? (/knekkebr[oø]d/i.test(breadClause) ? "stk" : "skive"),
    quantity_basis: breadQuantity.quantity_basis,
  });
  if (breadBase) {
    breadBase.base_food = breadDescriptor.base_food;
    breadBase.qualifiers = breadDescriptor.qualifiers;
    breadBase.brand = breadDescriptor.brand;
    components.push(breadBase);
  }

  const assignments: DietAnalysisServingAssignment[] = [];
  if (assignmentClause) {
    const garnishMatch = assignmentClause.match(/^(.*?)(?:\s+med\s+(litt\s+.+))$/i);
    const toppingClause = garnishMatch ? String(garnishMatch[1] || "").trim() : assignmentClause;
    const garnishClause = garnishMatch ? String(garnishMatch[2] || "").trim() : "";
    const parsedAssignments = parseBreadAssignments(entryId, toppingClause);
    components.push(...parsedAssignments.toppings);
    assignments.push(...parsedAssignments.assignments);

    if (garnishClause) {
      const garnish = makeComponent({
        entryId,
        index: components.length,
        role: "garnish",
        text: garnishClause,
      });
      if (garnish) components.push(garnish);
    }
  }

  const totalCount = breadBase?.quantity ?? breadQuantity.quantity ?? null;
  const servingStructure: DietAnalysisServingStructure | null = totalCount != null
    ? {
      mode: "counted_components",
      total_count: totalCount,
      count_unit: breadBase?.unit ?? breadQuantity.unit ?? "skive",
      count_unit_text: null,
      assignments,
    }
    : null;

  return {
    entry_id: entryId,
    entry_type: "bread_plate",
    mention_text: normalized,
    base_food: breadDescriptor.base_food,
    qualifiers: breadDescriptor.qualifiers,
    preparation: breadDescriptor.preparation,
    brand: breadDescriptor.brand,
    quantity: breadQuantity.quantity,
    unit: breadBase?.unit ?? breadQuantity.unit,
    unit_text: null,
    quantity_basis: breadQuantity.quantity_basis,
    confidence: null,
    needs_confirmation: false,
    ...(components.length ? { components } : {}),
    ...(servingStructure ? { serving_structure: servingStructure } : {}),
  };
}

function maybeAttachBreadGarnish(previousEntry: DietAnalysisMealEntry | null, line: string): boolean {
  if (!previousEntry || previousEntry.entry_type !== "bread_plate") return false;
  if (!VEGETABLE_WORDS.test(normalizeText(line))) return false;
  const components = parseDelimitedPhrases(line)
    .map((part, index) => makeComponent({
      entryId: previousEntry.entry_id,
      index: (previousEntry.components?.length ?? 0) + index,
      role: "garnish",
      text: part,
    }))
    .filter((component): component is DietAnalysisMealComponent => Boolean(component));
  if (components.length === 0) return false;
  previousEntry.components = [...(previousEntry.components ?? []), ...components];
  return true;
}

function parseMealLineEntries(mealId: string, line: string, entryIndexStart: number): DietAnalysisMealEntry[] {
  if (!line) return [];
  const directBread = parseBreadPlateEntry(mealId, line, entryIndexStart);
  if (directBread) return [directBread];

  const porridge = parsePorridgeEntry(mealId, line);
  if (porridge) {
    porridge.entry_id = createEntryId(mealId, entryIndexStart);
    if (porridge.components?.length) {
      porridge.components = porridge.components.map((component, index) => ({
        ...component,
        component_id: createComponentId(porridge.entry_id, index),
      }));
    }
    return [porridge];
  }

  if (looksLikeDrinkText(line)) {
    return parseDrinkEntries(mealId, line).map((entry, index) => ({
      ...entry,
      entry_id: createEntryId(mealId, entryIndexStart + index),
    }));
  }

  if (looksLikeCondimentLine(line)) {
    const grouped = parseGroupedEntry(mealId, line, entryIndexStart, "condiment_group", "condiment");
    return grouped ? [grouped] : [];
  }

  if (looksLikeVegetableGroup(line)) {
    const grouped = parseGroupedEntry(mealId, line, entryIndexStart, "side_group", "side");
    return grouped ? [grouped] : [];
  }

  if (/\bog\b/i.test(line)) {
    const splitEntries = parseDelimitedPhrases(line)
      .map((part, index) => parseSimpleEntry(mealId, part, entryIndexStart + index))
      .filter((entry): entry is DietAnalysisMealEntry => Boolean(entry));
    if (splitEntries.length >= 2) return splitEntries;
  }

  const simple = parseSimpleEntry(mealId, line, entryIndexStart);
  return simple ? [simple] : [];
}

function buildHeuristicMealFromSection(args: {
  day: number;
  meal: DietAnalysisMeal;
  text: string;
  mealIndex: number;
}): DietAnalysisMealBlock | null {
  const mealId = createMealId(args.day, args.meal, args.mealIndex);
  const lines = splitBulletLines(args.text);
  const entries: DietAnalysisMealEntry[] = [];
  let drinkMode = false;

  for (const line of lines) {
    if (/^drikke\s*:?\s*$/i.test(line)) {
      drinkMode = true;
      continue;
    }

    if (/^drikke\s*:/i.test(line)) {
      drinkMode = true;
      const drinkEntries = parseDrinkEntries(mealId, line).map((entry, index) => ({
        ...entry,
        entry_id: createEntryId(mealId, entries.length + index),
      }));
      entries.push(...drinkEntries);
      continue;
    }

    if (drinkMode && maybeAttachBreadGarnish(entries[entries.length - 1] ?? null, line)) {
      continue;
    }

    let parsedEntries: DietAnalysisMealEntry[] = [];
    if (drinkMode && looksLikeDrinkText(line)) {
      parsedEntries = parseDrinkEntries(mealId, line).map((entry, index) => ({
        ...entry,
        entry_id: createEntryId(mealId, entries.length + index),
      }));
    } else {
      if (drinkMode) drinkMode = false;
      parsedEntries = parseMealLineEntries(mealId, line, entries.length);
    }

    if (parsedEntries.length > 0) {
      entries.push(...parsedEntries);
      continue;
    }

    drinkMode = false;
  }

  if (entries.length === 0) return null;

  return {
    meal_id: mealId,
    day: args.day,
    meal: args.meal,
    source_span_text: args.text.trim().slice(0, 500),
    entries,
  };
}

function entryFingerprint(entry: DietAnalysisMealEntry): string {
  return `${normalizeText(entry.base_food)}|${normalizeText(entry.mention_text)}`;
}

function entryRichness(entry: DietAnalysisMealEntry): number {
  return (
    (entry.components?.length ?? 0) * 3
    + (entry.serving_structure ? 3 : 0)
    + (entry.quantity != null ? 1 : 0)
    + (entry.unit ? 1 : 0)
    + entry.qualifiers.length
    + (entry.brand ? 1 : 0)
  );
}

function mergeMealEntries(mealId: string, preferred: DietAnalysisMealEntry[], extra: DietAnalysisMealEntry[]): DietAnalysisMealEntry[] {
  const merged = [...preferred];
  for (const candidate of extra) {
    const fingerprint = entryFingerprint(candidate);
    const existingIndex = merged.findIndex((entry) => entryFingerprint(entry) === fingerprint);
    if (existingIndex === -1) continue;

    if (entryRichness(candidate) > entryRichness(merged[existingIndex])) {
      merged[existingIndex] = candidate;
    }
  }

  return merged.map((entry, index) => ({
    ...entry,
    entry_id: createEntryId(mealId, index),
  }));
}

export function buildHeuristicMealGraph(text: string): DietAnalysisExtractionPayload | null {
  const sections = splitAnalyzeTextIntoMealSections(text);
  const meals = sections
    .map((section, index) => buildHeuristicMealFromSection({
      day: section.day,
      meal: section.meal as DietAnalysisMeal,
      text: section.text,
      mealIndex: index,
    }))
    .filter((meal): meal is DietAnalysisMealBlock => Boolean(meal));

  if (meals.length === 0) return null;

  return {
    analysis_version: "v3",
    meals,
    global_warnings: ["Heuristisk måltidsgraf ble brukt som lokal sikkerhetsnett."],
  };
}

export function supplementDietAnalysisExtraction(args: {
  inputText: string;
  extractionPayload: DietAnalysisExtractionPayload | null;
}): DietAnalysisExtractionPayload | null {
  // If AI completely failed, use heuristic only
  if (!args.extractionPayload || args.extractionPayload.meals.length === 0) {
    return buildHeuristicMealGraph(args.inputText);
  }

  const heuristicPayload = buildHeuristicMealGraph(args.inputText);
  if (!heuristicPayload) return args.extractionPayload;

  const mergedMeals: DietAnalysisMealBlock[] = [];
  const extractionByKey = new Map(args.extractionPayload.meals.map((meal) => [`${meal.day}|${meal.meal}`, meal]));
  const seenKeys = new Set<string>();

  // Only add meals from heuristics if the AI missed the entire meal block
  for (const heuristicMeal of heuristicPayload.meals) {
    const key = `${heuristicMeal.day}|${heuristicMeal.meal}`;
    seenKeys.add(key);
    const extractedMeal = extractionByKey.get(key);
    
    if (!extractedMeal || extractedMeal.entries.length === 0) {
      mergedMeals.push(heuristicMeal);
    } else {
      mergedMeals.push(extractedMeal);
    }
  }

  // Add any other meals AI found that heuristics missed
  for (const extractedMeal of args.extractionPayload.meals) {
    const key = `${extractedMeal.day}|${extractedMeal.meal}`;
    if (seenKeys.has(key)) continue;
    mergedMeals.push(extractedMeal);
  }

  return {
    ...args.extractionPayload,
    meals: mergedMeals,
  };
}
