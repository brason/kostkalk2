import type { AnalyzeResultItem } from "./ai-contracts";
import { normalizeCoreMealType, type CoreMealType } from "./food-types";

export type AnalyzeTextComplexity = {
  mealMentions: number;
  nonEmptyLines: number;
  likelyDays: number;
};

export type AnalyzeMealSection = {
  day: number;
  meal: CoreMealType;
  text: string;
};

const SECTION_LABEL_PATTERN = /\b(drikke|pålegg|palegg|tilbehør|tilbehor|dessert|etterpå|etterpa)\s*:/gi;
const PROTECTED_ABBREVIATIONS = ["ca.", "f.eks.", "bl.a.", "evt."];

function normalizeCoverageText(value: string): string {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/æ/g, "ae")
    .replace(/ø/g, "o")
    .replace(/å/g, "a");
}

export function estimateAnalyzeTextComplexity(text: string): AnalyzeTextComplexity {
  const normalized = normalizeCoverageText(text);
  const nonEmptyLines = String(text || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean).length;
  const mealMentions = (normalized.match(/\b(frokost|lunsj|middag|kveldsmat|mellommaltid|mellommaltid\/snacks|snacks?)\b/g) ?? []).length;
  const likelyDays = (normalized.match(/\b(dag|day)\s*\d+\b/g) ?? []).length;

  return {
    mealMentions,
    nonEmptyLines,
    likelyDays,
  };
}

function looksLikeCompositeQuery(item: AnalyzeResultItem): boolean {
  const query = normalizeCoverageText(item.search_query);
  if (!query) return false;
  if (item.source_preference === "brand" || item.source_preference === "kassal") return false;
  if (query.length < 16) return false;

  const hasJoiner = /\b(med|og|samt|inkludert|ved siden av)\b|[,/+]/.test(query);
  const hasMultipleQuantities = (query.match(/\b\d+(?:[.,]\d+)?\s*(g|gram|kg|dl|l|liter|ml|stk|ss|ts|skive(?:r)?|porsjon(?:er)?)\b/g) ?? []).length >= 2;
  const tokenCount = query.split(/\s+/).filter(Boolean).length;

  if (hasMultipleQuantities) return true;
  if (hasJoiner && tokenCount >= 4) return true;
  return false;
}

function parseMealLine(value: string): { meal: CoreMealType; rest: string } | null {
  const match = value.match(/^(frokost|lunsj|middag|kveldsmat|mellommåltid(?:\/snacks)?|mellommaltid(?:\/snacks)?|snacks?)\s*:?\s*(.*)$/i);
  if (!match) return null;

  return {
    meal: normalizeCoreMealType(match[1], "Middag"),
    rest: String(match[2] || "").trim(),
  };
}

export function formatMealSectionForAi(sectionText: string): string {
  const normalized = String(sectionText || "")
    .replace(/\s+/g, " ")
    .trim();

  if (!normalized) return "";

  const abbreviationTokens = new Map<string, string>();
  let protectedText = normalized;
  PROTECTED_ABBREVIATIONS.forEach((abbreviation, index) => {
    const token = `__ABBR_${index}__`;
    const pattern = new RegExp(abbreviation.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    protectedText = protectedText.replace(pattern, (match) => {
      abbreviationTokens.set(token, match);
      return token;
    });
  });

  const withLabelBreaks = protectedText.replace(SECTION_LABEL_PATTERN, (match, _label, offset, source) => {
    const isAtStart = offset === 0;
    const previousChar = isAtStart ? "" : String(source[offset - 1] || "");
    const prefix = isAtStart || previousChar === "\n" ? "" : "\n";
    return `${prefix}${match}`;
  });

  const sentenceSplit = withLabelBreaks
    .replace(/([.!?])\s+(?=[A-ZÆØÅ0-9])/g, "$1\n")
    .replace(/\)\s+(?=[A-ZÆØÅ0-9])/g, ")\n");

  return sentenceSplit
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      let restoredLine = line;
      abbreviationTokens.forEach((original, token) => {
        restoredLine = restoredLine.replaceAll(token, original);
      });
      return `- ${restoredLine}`;
    })
    .join("\n");
}

export function splitAnalyzeTextIntoMealSections(text: string): AnalyzeMealSection[] {
  const lines = String(text || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const sections: AnalyzeMealSection[] = [];
  let currentDay = 1;
  let currentSection: AnalyzeMealSection | null = null;

  const flushSection = () => {
    if (!currentSection) return;
    currentSection.text = currentSection.text.trim();
    if (currentSection.text) {
      sections.push(currentSection);
    }
    currentSection = null;
  };

  const startSection = (meal: CoreMealType, sectionText: string) => {
    flushSection();
    currentSection = {
      day: currentDay,
      meal,
      text: sectionText.trim(),
    };
  };

  const appendToCurrentSection = (value: string) => {
    if (!currentSection) return;
    currentSection.text = currentSection.text
      ? `${currentSection.text}\n${value.trim()}`
      : value.trim();
  };

  for (const line of lines) {
    const dayMatch = line.match(/^(dag|day)\s*(\d+)\s*:?\s*(.*)$/i);
    if (dayMatch) {
      flushSection();
      currentDay = Number.parseInt(dayMatch[2], 10) || currentDay;
      const rest = String(dayMatch[3] || "").trim();
      if (!rest) continue;

      const inlineMeal = parseMealLine(rest);
      if (inlineMeal) {
        startSection(inlineMeal.meal, inlineMeal.rest);
      }
      continue;
    }

    const mealLine = parseMealLine(line);
    if (mealLine) {
      startSection(mealLine.meal, mealLine.rest);
      continue;
    }

    appendToCurrentSection(line);
  }

  flushSection();
  return sections;
}

export function shouldRetryAnalyzeForCoverage(
  text: string,
  images: Array<{ mimeType?: string; data?: string; name?: string }>,
  parsedItems: AnalyzeResultItem[] | null,
): boolean {
  if (images.length > 0) return false;
  if (!parsedItems || parsedItems.length === 0) return true;

  const complexity = estimateAnalyzeTextComplexity(text);
  if (parsedItems.length <= 1 && (complexity.mealMentions >= 2 || complexity.nonEmptyLines >= 4 || String(text || "").length >= 140)) {
    return true;
  }

  if (parsedItems.length <= 2 && complexity.likelyDays >= 2) {
    return true;
  }

  if (
    complexity.mealMentions >= 4
    && String(text || "").trim().length >= 180
    && parsedItems.length <= Math.max(2, Math.ceil(complexity.mealMentions / 2) - 1)
  ) {
    return true;
  }

  const recipeCount = parsedItems.filter((item) => item.is_recipe).length;
  const compositeCount = parsedItems.filter((item) => !item.is_recipe && looksLikeCompositeQuery(item)).length;
  const broadItemCount = recipeCount + compositeCount;

  if (
    complexity.mealMentions >= 3
    && parsedItems.length <= complexity.mealMentions
    && broadItemCount >= Math.max(1, Math.ceil(parsedItems.length * 0.5))
  ) {
    return true;
  }

  if (
    complexity.nonEmptyLines >= 6
    && String(text || "").trim().length >= 180
    && parsedItems.length <= Math.max(3, Math.ceil(complexity.nonEmptyLines / 2))
    && broadItemCount >= 2
  ) {
    return true;
  }

  return false;
}
