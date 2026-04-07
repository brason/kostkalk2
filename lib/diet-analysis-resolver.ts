import type { DietAnalysisCandidate, DietAnalysisNormalizedRow, DietAnalysisResolvedRow, ResolverFoodRecord } from "./diet-analysis-types";
import { mapResolverFoodToFoodRecord } from "./resolver-foods-catalog";
import { collapseFoodSearchText, normalizeFoodSearchText } from "./food-search-text";

type ResolverContext = {
  foods: ResolverFoodRecord[];
};

type ResolverCandidateScore = {
  food: ResolverFoodRecord;
  score: number;
  features: DietAnalysisCandidate["match_features"];
  matchingMethod: string;
};

const MATCH_THRESHOLD = 0.82;
const REVIEW_THRESHOLD = 0.58;
const DRINK_HINTS = new Set(["kaffe", "te", "juice", "saft", "latte", "espresso", "cappuccino", "melk", "drikke"]);
const CONDIMENT_HINTS = new Set(["sukker", "kanel", "romme", "lettromme", "sylteagurk", "saus", "dressing", "krydder", "rosiner"]);
const COMPOSITE_PENALTY_TOKENS = new Set(["barnemat", "mnd", "pulver", "bakeri", "kafe", "bolle", "kake", "middag"]);
const PLAIN_FOOD_HINTS = new Set(["melk", "potet", "brokkoli", "gulrot", "romme", "juice", "saft", "sukker", "kanel", "rosiner", "kaffe", "te", "agurk", "bolle", "paprika", "sjokolade"]);

const COMMON_DESCRIPTOR_WHITELIST = new Set(["ra", "kokt", "stekt", "ovnsbakt", "hjemmebakt", "kjopt", "uspesifisert", "vanlig", "norsk", "uten", "med", "rod", "gronn", "gul", "oransje", "hel", "lett", "helmelk", "skummet", "syltede", "traktet", "vann", "uten tilsatt sukker", "kunstig sotet", "hostpotet", "lagringspotet", "tidligpotet"]);

function tokenize(value: string): string[] {
  const normalized = normalizeFoodSearchText(value);
  const words = normalized.split(" ").map(w => w.trim()).filter(w => w.length >= 2);
  
  const results = new Set(words);
  for (const word of words) {
    // 1. Handle common plurals/inflections/verbs
    if (word.endsWith("er") && word.length > 4) results.add(word.slice(0, -2));
    if (word.endsWith("ene") && word.length > 5) results.add(word.slice(0, -3));
    if (word.endsWith("ede") && word.length > 5) results.add(word.slice(0, -3));
    if (word.endsWith("et") && word.length > 5) results.add(word.slice(0, -2));
    
    // 2. Split compound words
    if (word.length > 7) {
      ["bolle", "agurk", "suppe", "gryte", "brod", "juice", "saft", "melk", "olje", "paalegg", "syltetoy"].forEach(suffix => {
        if (word.endsWith(suffix) && word.length > suffix.length) {
          results.add(word.slice(0, -suffix.length));
          results.add(suffix);
        }
      });
    }
  }
  return Array.from(results);
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(1, Math.round(value * 1000) / 1000));
}

function containsAnyToken(tokens: Set<string>, candidates: Set<string>): boolean {
  for (const candidate of candidates) {
    if (tokens.has(candidate)) return true;
  }
  return false;
}

function buildCandidateTextTokens(food: ResolverFoodRecord): Set<string> {
  return new Set([
    ...food.canonical_tokens,
    ...food.descriptor_tokens,
    ...tokenize(food.canonical_search_text),
  ]);
}

function getFoodNameHead(food: ResolverFoodRecord): string {
  const head = String(food.canonical_name || "").split(",")[0] || "";
  return normalizeFoodSearchText(head);
}

function getFoodHeadTokens(food: ResolverFoodRecord): Set<string> {
  return new Set(tokenize(getFoodNameHead(food)));
}

function getFoodDescriptorTokens(food: ResolverFoodRecord): Set<string> {
  const parts = String(food.canonical_name || "").split(",").slice(1).join(" ");
  return new Set(tokenize(parts));
}

function buildRowCompoundVariants(row: DietAnalysisNormalizedRow): Set<string> {
  const variants = new Set<string>();
  const normalizedBase = normalizeFoodSearchText(row.base_food);
  const normalizedQualifiers = row.qualifiers.map((qualifier) => normalizeFoodSearchText(qualifier)).filter(Boolean);
  const add = (value: string) => {
    const normalized = normalizeFoodSearchText(value);
    const collapsed = collapseFoodSearchText(normalized);
    if (collapsed) variants.add(collapsed);
  };

  add(normalizedBase);
  if (normalizedQualifiers.length > 0) {
    add(`${normalizedQualifiers.join(" ")} ${normalizedBase}`);
    add(`${normalizedBase} ${normalizedQualifiers.join(" ")}`);
  }

  return variants;
}

function rowLooksLikePlainCanonicalFood(row: DietAnalysisNormalizedRow): boolean {
  return row.row_type !== "mixed_dish" && row.row_type !== "bread_topping";
}

function isLikelyDrinkCandidate(food: ResolverFoodRecord): boolean {
  const tokens = buildCandidateTextTokens(food);
  return Array.from(DRINK_HINTS).some((hint) => tokens.has(hint));
}

function isLikelyCondimentCandidate(food: ResolverFoodRecord): boolean {
  const tokens = buildCandidateTextTokens(food);
  return Array.from(CONDIMENT_HINTS).some((hint) => tokens.has(hint));
}

function deriveSemanticRow(row: DietAnalysisNormalizedRow): DietAnalysisNormalizedRow {
  const normalizedBase = normalizeFoodSearchText(row.base_food);
  const mentionTextLower = (row.mention_text || "").toLowerCase();
  const extraQualifiers = new Set(row.qualifiers);
  let baseFood = row.base_food;

  if (row.row_type === "drink") {
    if (normalizedBase.includes("svart kaffe")) {
      baseFood = "kaffe";
      extraQualifiers.add("svart");
    } else if (normalizedBase.includes("gronn te")) {
      baseFood = "te";
      extraQualifiers.add("gronn");
    } else if (normalizedBase.includes("sukkerfri") || normalizedBase.includes("saft") || mentionTextLower.includes("sukkerfri") || mentionTextLower.includes("lett") || mentionTextLower.includes("light")) {
      if (normalizedBase.includes("saft") || mentionTextLower.includes("saft")) {
        baseFood = "saft";
        extraQualifiers.add("uten tilsatt sukker");
        extraQualifiers.add("kunstig sotet");
      }
    } else if (normalizedBase.includes("caffe latte") || normalizedBase.includes("kaffe latte")) {
      baseFood = "latte";
    }
  } else if (normalizedBase.includes("sylteagurk") || mentionTextLower.includes("sylteagurk")) {
    baseFood = "agurk";
    extraQualifiers.add("syltede");
  } else if (normalizedBase.includes("melkesjokolade") || mentionTextLower.includes("melkesjokolade")) {
    baseFood = "sjokolade";
    extraQualifiers.add("melkesjokolade");
  }

  return {
    ...row,
    base_food: baseFood,
    qualifiers: Array.from(extraQualifiers),
  };
}

function shortlistCandidates(row: DietAnalysisNormalizedRow, foods: ResolverFoodRecord[]): ResolverFoodRecord[] {
  const semanticRow = deriveSemanticRow(row);
  const baseTokens = tokenize(semanticRow.base_food);
  const qualifierTokens = semanticRow.qualifiers.flatMap((qualifier) => tokenize(qualifier));
  const mentionTokens = tokenize(semanticRow.mention_text);
  const queryTokens = Array.from(new Set([...baseTokens, ...qualifierTokens, ...mentionTokens]));
  const normalizedBaseFood = normalizeFoodSearchText(semanticRow.base_food);
  const baseCollapsed = collapseFoodSearchText(normalizedBaseFood);
  const compoundVariants = buildRowCompoundVariants(semanticRow);

  if (queryTokens.length === 0) {
    return foods.slice(0, 60);
  }

  const scored = foods
    .map((food) => {
      const candidateTokens = buildCandidateTextTokens(food);
      const candidateHead = getFoodNameHead(food);
      const candidateHeadTokens = getFoodHeadTokens(food);
      const candidateHeadCollapsed = collapseFoodSearchText(candidateHead);
      
      let overlapCount = queryTokens.reduce((count, token) => count + (candidateTokens.has(token) ? 1 : 0), 0);

      // Order independence: if we match the head tokens specifically
      const headOverlap = baseTokens.reduce((count, token) => count + (candidateHeadTokens.has(token) ? 1 : 0), 0);
      overlapCount += headOverlap * 2;

      if (candidateHeadCollapsed && compoundVariants.has(candidateHeadCollapsed)) {
        overlapCount += 8;
      } else if (candidateHead === normalizedBaseFood || candidateHead.startsWith(normalizedBaseFood)) {
        overlapCount += 6;
      } else if (baseCollapsed && candidateHeadCollapsed && (candidateHeadCollapsed.includes(baseCollapsed) || baseCollapsed.includes(candidateHeadCollapsed))) {
        overlapCount += 4;
      }

      if (semanticRow.row_type === "drink" && isLikelyDrinkCandidate(food)) {
        overlapCount += 1;
      }
      return { food, overlapCount };
    })
    .filter((entry) => entry.overlapCount > 0)
    .sort((left, right) => right.overlapCount - left.overlapCount || left.food.canonical_name.localeCompare(right.food.canonical_name, "nb"));

  return scored.slice(0, 80).map((entry) => entry.food);
}

function rankCandidate(rowInput: DietAnalysisNormalizedRow, food: ResolverFoodRecord): ResolverCandidateScore {
  const row = deriveSemanticRow(rowInput);
  const baseTokens = tokenize(row.base_food);
  const qualifierTokens = row.qualifiers.flatMap((qualifier) => tokenize(qualifier));
  const preparationTokens = tokenize(row.preparation || "");
  const mentionTokens = tokenize(row.mention_text);
  const candidateTokens = buildCandidateTextTokens(food);
  const normalizedBaseFood = normalizeFoodSearchText(row.base_food);
  const candidateHead = getFoodNameHead(food);
  const candidateHeadTokens = getFoodHeadTokens(food);
  const candidateDescriptorTokens = getFoodDescriptorTokens(food);
  const candidateHeadCollapsed = collapseFoodSearchText(candidateHead);
  const compoundVariants = buildRowCompoundVariants(row);

  const baseMatches = baseTokens.filter((token) => candidateTokens.has(token));
  const baseHeadMatches = baseTokens.filter((token) => candidateHeadTokens.has(token));
  const baseDescriptorMatches = baseTokens.filter((token) => candidateDescriptorTokens.has(token));
  const qualifierMatches = qualifierTokens.filter((token) => candidateTokens.has(token));
  const unmatchedTokens = Array.from(new Set(
    mentionTokens.filter((token) => !candidateTokens.has(token) && !baseTokens.includes(token)),
  )).slice(0, 6);
  const preparationMatch = preparationTokens.length > 0
    ? preparationTokens.every((token) => candidateTokens.has(token))
    : false;

  let score = 0;
  let matchingMethod = "token_overlap";

  if (normalizedBaseFood && normalizedBaseFood === food.normalized_name) {
    score = 0.95;
    matchingMethod = "exact_normalized_name";
  } else if (candidateHeadCollapsed && compoundVariants.has(candidateHeadCollapsed)) {
    score = 0.92;
    matchingMethod = "compound_head_match";
  } else if (candidateHead === normalizedBaseFood || (candidateHead.startsWith(normalizedBaseFood) && candidateHead.length < normalizedBaseFood.length + 3)) {
    score = 0.9;
    matchingMethod = "canonical_head_match";
  } else {
    const baseOverlap = baseTokens.length > 0 ? (baseMatches.length / baseTokens.length) : 0;
    const baseWeight = row.row_type === "drink"
      ? 0.76
      : row.row_type === "mixed_dish"
        ? 0.64
        : row.row_type === "bread_topping"
          ? 0.78
          : row.row_type === "condiment"
            ? 0.68
            : 0.72;
    score += baseOverlap * baseWeight;
  }

  // Extra boost for "Paprika, rød, rå" style canonical entries if they match exactly
  if (baseHeadMatches.length > 0) {
    const headOverlap = baseHeadMatches.length / candidateHeadTokens.size;
    score += headOverlap * 0.15;
  }

  if (baseHeadMatches.length === 0 && baseDescriptorMatches.length > 0 && rowLooksLikePlainCanonicalFood(row)) {
    score -= 0.3; // Heavier penalty for not matching the head
  }

  if (qualifierTokens.length > 0) {
    score += Math.min(0.2, qualifierMatches.length * 0.08);
    const missingQualifierCount = qualifierTokens.length - qualifierMatches.length;
    score -= Math.min(0.15, missingQualifierCount * 0.05);
  }

  if (preparationTokens.length > 0) {
    score += preparationMatch ? 0.1 : -0.1;
  }

  score -= Math.min(0.2, unmatchedTokens.length * 0.04);

  if (baseTokens.length === 1 && baseMatches.length === 1 && candidateTokens.size <= 4) {
    score += 0.1;
  }

  if (baseTokens.some((token) => PLAIN_FOOD_HINTS.has(token)) && containsAnyToken(candidateTokens, COMPOSITE_PENALTY_TOKENS)) {
    score -= row.row_type === "drink" ? 0.3 : 0.25;
  }

  if (row.row_type === "drink") {
    score += isLikelyDrinkCandidate(food) ? 0.1 : -0.3;
    if (candidateTokens.has("bolle") || candidateTokens.has("kake")) {
      score -= 0.25;
    }
  }

  if (row.row_type === "condiment") {
    score += isLikelyCondimentCandidate(food) ? 0.08 : -0.15;
  }

  if (row.row_type === "mixed_dish") {
    score -= 0.05;
    if ((row.explicit_components?.length ?? 0) > 0) {
      const componentTokens = row.explicit_components?.flatMap((component) => tokenize(component.base_food)) ?? [];
      const matchedComponentTokens = componentTokens.filter((token) => candidateTokens.has(token));
      if (componentTokens.length > 0 && matchedComponentTokens.length === 0) {
        score -= 0.1;
      }
    }
  }

  if (row.brand) {
    score -= row.row_type === "bread_topping" ? 0.03 : 0.05;
  }

  // Hierarchical penalty: if user says "Melkesjokolade", but candidate is "Melkesjokolade, ... med peanøtter"
  const candidateDescriptor = String(food.canonical_name || "").split(",").slice(1).join(" ").toLowerCase();
  const mentionTextLower = row.mention_text.toLowerCase();
  const descriptorTokens = tokenize(candidateDescriptor);
  
  const unexpectedTokens = descriptorTokens.filter(token => {
    const isWhitelisted = COMMON_DESCRIPTOR_WHITELIST.has(normalizeFoodSearchText(token));
    const isMentioned = mentionTextLower.includes(token) || row.qualifiers.some(q => q.toLowerCase().includes(token));
    return !isWhitelisted && !isMentioned;
  });

  if (unexpectedTokens.length > 0) {
    // Only penalize if the unexpected details are "significant" (not in whitelist)
    score -= Math.min(0.3, unexpectedTokens.length * 0.12);
  }

  // Boost "plain" or "canonical" heads if they match the base_food exactly, 
  // OR if one of our base tokens matches the head (e.g. "hvetebolle" matches head "bolle")
  const isHeadMatch = candidateHead === normalizedBaseFood || (baseTokens.includes(candidateHead) && candidateHead.length >= 4);
  
  if (isHeadMatch) {
    if (descriptorTokens.length === 0) {
      score += 0.15;
    } else {
      score += 0.08;
    }
    // Also shield it
    if (score < 0.82) score = Math.max(score, 0.8);
  }

  // MULTI-TOKEN BASE BOOST: 
  // If the user's base food has multiple tokens (e.g. "sylte", "agurk")
  // and the candidate matches ALL of them, give it a big boost.
  if (baseTokens.length >= 2) {
    const matchedBaseTokens = baseTokens.filter(t => candidateTokens.has(t));
    if (matchedBaseTokens.length === baseTokens.length) {
      score += 0.1;
    }
  }

  // TIE-BREAKER: Favor neutral/preferred variants if scores are otherwise equal
  const canonicalNameLower = String(food.canonical_name || "").toLowerCase();
  const mentionLower = (row.mention_text || "").toLowerCase();
  const baseLower = (row.base_food || "").toLowerCase();

  // PITFALL PENALTY: Prevent common clinical misidentifications
  // 1. "sylteagurk" matching the meat product "Sylte"
  if (baseLower.includes("agurk") && food.food_id === "03.018") { // food_id for Sylte
    score -= 0.5;
  }
  // 2. Generic "bolle" matching "Kjøttbolle" or "Fiskebolle" if not mentioned
  if (baseLower === "bolle" && (canonicalNameLower.includes("kjøtt") || canonicalNameLower.includes("fiske"))) {
    score -= 0.4;
  }
  
  // 3. Prevent peanut chocolate from matching plain milk chocolate
  if (baseLower === "sjokolade" && canonicalNameLower.includes("peanøtt") && !mentionLower.includes("peanøtt")) {
    score -= 0.5;
  }
  
  // 3. SEMANTIC LOCK: If user says "sylte", penalize raw/fresh variants
  if (mentionLower.includes("sylte") || baseLower.includes("sylte")) {
    if (canonicalNameLower.includes("syltet") || canonicalNameLower.includes("sylte")) {
      score += 0.15;
    } else if (canonicalNameLower.includes("rå") || canonicalNameLower.includes("ra") || canonicalNameLower.includes("fersk")) {
      score -= 0.4;
    }
  }

  const isDinnerContext = row.meal === "Middag" || row.meal === "Kveldsmat";
  
  if (isDinnerContext) {
    if (canonicalNameLower.includes("kokt") || canonicalNameLower.includes("stekt") || canonicalNameLower.includes("ovnsbakt")) score += 0.02;
  } else {
    // Normal context: prefer raw for veggies if not in dinner
    if (canonicalNameLower.includes("rå") || canonicalNameLower.includes("ra")) score += 0.01;
  }

  if (canonicalNameLower.includes("rød") || canonicalNameLower.includes("rod")) score += 0.004;
  if (canonicalNameLower.includes("norsk")) score += 0.002;
  if (canonicalNameLower.includes("uspesifisert")) score += 0.001;

  if (row.needs_confirmation) {
    score -= 0.04;
  }

  if (row.quantity_basis === "inferred") {
    score -= 0.02;
  }

  if (typeof row.confidence === "number" && Number.isFinite(row.confidence)) {
    score = Math.min(score, row.confidence);
  }

  // PORTION BOOST: Prefer candidates that actually have portions defined
  if (food.portions_json && food.portions_json.length > 0) {
    score += 0.05;
  }

  return {
    food,
    score: score, // Return raw score for sorting
    matchingMethod,
    features: {
      base_food_overlap: baseTokens.length > 0 ? Number((baseMatches.length / baseTokens.length).toFixed(3)) : 0,
      qualifier_overlap_count: qualifierMatches.length,
      preparation_match: preparationMatch,
      unmatched_tokens: unmatchedTokens,
    },
  };
}

export function resolveDietAnalysisRow(row: DietAnalysisNormalizedRow, context: ResolverContext): DietAnalysisResolvedRow {
  const shortlistedFoods = shortlistCandidates(row, context.foods);
  const scoredCandidates = shortlistedFoods
    .map((food) => rankCandidate(row, food))
    .sort((left, right) => right.score - left.score || left.food.canonical_name.localeCompare(right.food.canonical_name, "nb"))
    .slice(0, 5);

  const topCandidate = scoredCandidates[0] ?? null;
  const topScore = clampScore(topCandidate?.score ?? 0);

  let resolutionStatus: DietAnalysisResolvedRow["resolution_status"] = "unresolved";
  if (topScore >= MATCH_THRESHOLD) {
    resolutionStatus = "matched";
  } else if (topScore >= REVIEW_THRESHOLD) {
    resolutionStatus = "review";
  }

  const reviewReasons: string[] = [];
  if (!topCandidate) {
    reviewReasons.push("Fant ingen trygg Matvaretabellen-kandidat.");
  } else {
    if (resolutionStatus !== "matched") {
      reviewReasons.push("Treffet er ikke sikkert nok til automatisk valg.");
    }
    if (row.brand && resolutionStatus !== "matched") {
      reviewReasons.push("Merke er bevart som metadata og trenger manuell kontroll ved usikre treff.");
    }
    if (row.quantity_basis === "inferred") {
      reviewReasons.push("Mengden er inferert og bør kontrolleres.");
    }
    if (row.needs_confirmation) {
      reviewReasons.push("AI markerte raden som kontrollbehov.");
    }
    if (topCandidate.features.unmatched_tokens.length > 0) {
      reviewReasons.push("Beskrivelsen inneholder ord som ikke passer godt med sluttkandidaten.");
    }
    if (row.preparation && !topCandidate.features.preparation_match) {
      reviewReasons.push("Tilberedning ser ikke ut til å matche valgt kandidat.");
    }
    if (row.row_type === "mixed_dish" && (row.explicit_components?.length ?? 0) > 0 && resolutionStatus === "review") {
      reviewReasons.push("Sammensatt rett har eksplisitte komponenter som ikke er fullt bevart i treffet.");
    }
  }

  const selectedFood = resolutionStatus === "unresolved" ? null : mapResolverFoodToFoodRecord(topCandidate?.food);
  const candidates: DietAnalysisCandidate[] = scoredCandidates.map((candidate, index) => ({
    rank: index + 1,
    food_id: candidate.food.food_id,
    food_name: candidate.food.canonical_name,
    score: candidate.score,
    match_features: candidate.features,
  }));

  return {
    ...row,
    resolution_status: resolutionStatus,
    selected_food_id: selectedFood ? String(selectedFood.foodId || selectedFood.id || "") : null,
    selected_food_name: selectedFood ? String(selectedFood.name || "") : null,
    selected_food: selectedFood,
    resolver_confidence: clampScore(topScore),
    review_reasons: reviewReasons.slice(0, 4),
    matching_method: topCandidate?.matchingMethod ?? "none",
    candidates,
  };
}

export function resolveDietAnalysisRows(rows: DietAnalysisNormalizedRow[], context: ResolverContext): DietAnalysisResolvedRow[] {
  return rows.map((row) => resolveDietAnalysisRow(row, context));
}
