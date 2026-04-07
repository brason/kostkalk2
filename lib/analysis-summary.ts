import type {
  DietAnalysisResolvedRow,
  DietAnalysisSummary,
} from "@/lib/diet-analysis-types";

function normalizePortionLabel(value: unknown) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function readFiniteNumber(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return value;

  if (typeof value === "string") {
    const parsed = Number.parseFloat(value.replace(",", "."));
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

const UNIT_ALIASES: Record<string, string[]> = {
  tsk: ["teskje", "ts", "teskjer"],
  ss: ["spiseskje", "spiseskjer", "ss"],
  stk: ["stykk", "stykk", "stk", "stykke", "stykker"],
  dl: ["desiliter"],
  ml: ["milliliter"],
  liter: ["l", "liter"],
  beger: ["beger", "boks", "begere"],
  glass: ["glass"],
  kopp: ["kopp", "kopper"],
  skive: ["skive", "skiver"],
  porsjon: ["porsjon", "porsjoner"],
  bolle: ["bolle", "boller"],
  bit: ["bit", "biter"],
  filet: ["filet", "fileter"],
};

function findPortionWeight(
  portions: Array<Record<string, unknown>> | undefined,
  unit: string | null,
  unitText: string | null,
) {
  if (!portions?.length) return null;

  const rawCandidates = [unitText, unit].filter(Boolean) as string[];
  const normalizedCandidates = rawCandidates.map(normalizePortionLabel);
  
  // Expand candidates with aliases
  const allCandidates = new Set<string>(normalizedCandidates);
  for (const cand of normalizedCandidates) {
    const aliases = UNIT_ALIASES[cand];
    if (aliases) {
      aliases.forEach(a => allCandidates.add(normalizePortionLabel(a)));
    }
  }

  for (const portion of portions) {
    const label = normalizePortionLabel(
      portion.portion_name ?? portion.name ?? portion.label ?? portion.portion ?? portion.unit,
    );
    const weight =
      readFiniteNumber(portion.weight) ??
      readFiniteNumber(portion.grams) ??
      readFiniteNumber(portion.gram_weight) ??
      readFiniteNumber(portion.edible_weight);

    if (!label || weight === null) continue;
    
    // Check if any candidate is in the label, or if the label is one of the candidates
    if (Array.from(allCandidates).some((candidate) => label.includes(candidate) || candidate.includes(label))) {
      return weight;
    }

    // Special case for 'stk' -> if we didn't find an exact match, but the label contains 'stk' and 'middels'
    if (normalizedCandidates.includes("stk") && label.includes("stk") && label.includes("middel")) {
      return weight;
    }
  }

  return null;
}

function inferWeightFromOtherPortions(
  portions: Array<Record<string, unknown>>,
  targetUnit: string
): number | null {
  const normalizedTarget = normalizePortionLabel(targetUnit);

  // Ratios relative to 1ml
  const volumeRatios: Record<string, number> = {
    "milliliter": 1,
    "ml": 1,
    "teskje": 5,
    "tsk": 5,
    "ts": 5,
    "spiseskje": 15,
    "ss": 15,
    "desiliter": 100,
    "dl": 100,
    "kopp": 240, // standard cup
    "liter": 1000,
    "l": 1000,
    "bit": 10,
    "biter": 10,
    "porsjon": 150, // default generic portion
    "stk": 100, // default generic piece
    "beger": 150,
  };

  const targetRatio = volumeRatios[normalizedTarget];
  if (!targetRatio) return null;

  // Find any other portion that is in our volumeRatios table
  for (const portion of portions) {
    const label = normalizePortionLabel(
      portion.portion_name ?? portion.name ?? portion.label ?? portion.portion ?? portion.unit,
    );
    const weight =
      readFiniteNumber(portion.weight) ??
      readFiniteNumber(portion.grams) ??
      readFiniteNumber(portion.gram_weight) ??
      readFiniteNumber(portion.edible_weight);

    if (weight === null) continue;

    // Check if this portion's label (or its aliases) matches a known volumetric unit
    for (const [unitKey, unitRatio] of Object.entries(volumeRatios)) {
      if (label === unitKey || (UNIT_ALIASES[unitKey] && UNIT_ALIASES[unitKey].includes(label))) {
        // We found a volumetric anchor! 
        // Example: we want 'tsk' (5ml), we have 'ss' (15ml, 10g).
        // weightPerMl = 10 / 15 = 0.66g/ml
        // targetWeight = 0.66 * 5 = 3.33g
        const weightPerMl = weight / unitRatio;
        return weightPerMl * targetRatio;
      }
    }
  }

  return null;
}

export function estimateRowGrams(row: DietAnalysisResolvedRow) {
  if (row.quantity === null || row.quantity <= 0) return null;

  const unit = row.unit || "";
  if (unit === "gram") return row.quantity;
  if (unit === "ml") return row.quantity;
  if (unit === "dl") return row.quantity * 100;
  if (unit === "liter") return row.quantity * 1000;

  const portions = row.selected_food?.portions as Array<Record<string, unknown>> | undefined;

  // 1. Try exact match (including aliases)
  const portionWeight = findPortionWeight(
    portions,
    row.unit,
    row.unit_text,
  );

  if (portionWeight !== null) return portionWeight * row.quantity;

  // 2. Try volumetric inference if it's a household unit
  if (portions) {
    const inferredWeight = inferWeightFromOtherPortions(portions, row.unit_text || row.unit || "");
    if (inferredWeight !== null) return inferredWeight * row.quantity;
    
    // 3. Desperate fallback: use the first portion available if any
    const firstPortion = portions[0];
    if (firstPortion) {
      const weight = readFiniteNumber(firstPortion.weight) ?? readFiniteNumber(firstPortion.grams);
      if (weight !== null) return weight * row.quantity;
    }
  }

  return null;
}


export function summarizeRowsForDisplay(rows: DietAnalysisResolvedRow[]) {
  const totals = {
    kcal: 0,
    protein: 0,
    fat: 0,
    carbs: 0,
    fiber: 0,
    salt: 0,
    water: 0,
    estimatedRows: 0,
  };

  for (const row of rows) {
    const selectedFood = row.selected_food;
    const grams = estimateRowGrams(row);
    if (!selectedFood || grams === null) continue;

    const factor = grams / 100;
    totals.estimatedRows += 1;
    totals.kcal += (readFiniteNumber(selectedFood.kcal) ?? 0) * factor;
    totals.protein += (readFiniteNumber(selectedFood.protein) ?? 0) * factor;
    totals.fat += (readFiniteNumber(selectedFood.fat) ?? 0) * factor;
    totals.carbs += (readFiniteNumber(selectedFood.carbs) ?? 0) * factor;
    totals.fiber += (readFiniteNumber(selectedFood.fiber) ?? 0) * factor;
    totals.salt += (readFiniteNumber(selectedFood.salt) ?? 0) * factor;
    totals.water += (readFiniteNumber(selectedFood.water) ?? 0) * factor;
  }

  // Calculate Energy Percentage (EN%)
  // Protein: 4 kcal/g, Carbs: 4 kcal/g, Fat: 9 kcal/g
  const proteinKcal = totals.protein * 4;
  const carbsKcal = totals.carbs * 4;
  const fatKcal = totals.fat * 9;
  const totalMacroKcal = proteinKcal + carbsKcal + fatKcal;

  const enPercent = totalMacroKcal > 0 ? {
    protein: Math.round((proteinKcal / totalMacroKcal) * 100),
    carbs: Math.round((carbsKcal / totalMacroKcal) * 100),
    fat: Math.round((fatKcal / totalMacroKcal) * 100),
  } : { protein: 0, carbs: 0, fat: 0 };

  return {
    kcal: Math.round(totals.kcal),
    protein: Number(totals.protein.toFixed(1)),
    fat: Number(totals.fat.toFixed(1)),
    carbs: Number(totals.carbs.toFixed(1)),
    fiber: Number(totals.fiber.toFixed(1)),
    salt: Number(totals.salt.toFixed(2)),
    water: Math.round(totals.water),
    estimatedRows: totals.estimatedRows,
    enPercent,
  };
}

export function buildSummary(runId: string, rows: DietAnalysisResolvedRow[]): DietAnalysisSummary {
  return {
    run_id: runId,
    status: "completed",
    row_count: rows.length,
    matched_count: rows.filter((row) => row.resolution_status === "matched").length,
    review_count: rows.filter((row) => row.resolution_status === "review").length,
    unresolved_count: rows.filter((row) => row.resolution_status === "unresolved").length,
  };
}
