import type { Part } from "@google/genai";
import {
  dietAnalysisExtractionJsonSchema,
  dietAnalysisRefinementJsonSchema,
  parseDietAnalysisExtractionPayload,
} from "@/lib/diet-analysis-schema";
import { supplementDietAnalysisExtraction } from "@/lib/diet-analysis-heuristics";
import { normalizeDietAnalysisExtraction } from "@/lib/diet-analysis-normalizer";
import { resolveDietAnalysisRows } from "@/lib/diet-analysis-resolver";
import { loadResolverFoodsCatalog } from "@/lib/resolver-foods-catalog";
import { formatMealSectionForAi, splitAnalyzeTextIntoMealSections } from "@/lib/analysis-text-coverage";
import type {
  DietAnalysisDebug,
  DietAnalysisExtractionPayload,
  DietAnalysisImagePayload,
  DietAnalysisMealBlock,
  DietAnalysisResolvedRow,
  DietAnalysisSummary,
} from "@/lib/diet-analysis-types";
import {
  VERTEX_AI_CONFIG_ERROR,
  VERTEX_MODEL,
  cleanJsonResponseText,
  getVertexAiClient,
} from "@/lib/vertex-ai";

const MAX_IMAGES = 3;
const ALLOWED_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

export type DietAnalysisExecutionResult = {
  modelName: string;
  rawResponseText: string;
  extractionPayload: DietAnalysisExtractionPayload;
  rows: DietAnalysisResolvedRow[];
  summary: Omit<DietAnalysisSummary, "run_id" | "status">;
  debug: DietAnalysisDebug;
};

function sanitizeText(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function sanitizeImages(value: unknown): DietAnalysisImagePayload[] {
  if (!Array.isArray(value)) return [];

  return value
    .slice(0, MAX_IMAGES)
    .map((image) => ({
      mimeType:
        typeof image?.mimeType === "string" ? image.mimeType.trim().toLowerCase() : "",
      data: typeof image?.data === "string" ? image.data.trim() : "",
      name: typeof image?.name === "string" ? image.name.trim() : undefined,
    }))
    .filter(
      (image) =>
        image.mimeType.length > 0 &&
        image.data.length > 0 &&
        ALLOWED_IMAGE_TYPES.has(image.mimeType),
    );
}

function buildStructuredSourceText(text: string) {
  const sections = splitAnalyzeTextIntoMealSections(text);
  if (sections.length === 0) return text;

  return sections
    .map((section, index) =>
      [
        `Seksjon ${index + 1}`,
        `Dag: ${section.day}`,
        `Måltid: ${section.meal}`,
        formatMealSectionForAi(section.text) || `- ${section.text}`,
      ].join("\n"),
    )
    .join("\n\n");
}

function buildAnalysisPrompt(text: string, imageCount: number) {
  const structuredText = buildStructuredSourceText(text);

  return [
    "Du skal returnere en presis meal graph for klinisk kostvurdering.",
    "Returner KUN gyldig JSON.",
    "Ikke bruk markdown, forklaringer eller kodeblokker.",
    "",
    "Regler for mengde og enhet:",
    "- HVER entry SKAL ha en numeric quantity og en gyldig unit. Du må ALDRI returnere null.",
    "- Hvis teksten er 'en porsjon brokkoli og gulrot', SKAL du splitte dette i TO entries (brokkoli og gulrot) med hver sin estimerte mengde (f.eks. 1 porsjon hver).",
    "- Hvis teksten er vag ('litt', 'et par'), SKAL du estimere et tall og enhet (f.eks. 'litt agurk' -> 20 gram).",
    "- Hvis teksten mangler mengde ('havregrøt'), SKAL du estimere en normal porsjon (quantity=1, unit='porsjon').",
    "- Tillatte unit-verdier: gram, dl, ml, liter, tsk, ss, kopp, glass, skive, stk, beger, bolle, porsjon, bit, filet, other.",
    "- Bruk heller 'porsjon' eller 'stk' som fallback enn 'other'.",
    "",
    "Regler for matnavn (base_food):",
    "- Du SKAL preferere den mest 'nøytrale' og 'vanlige' varianten hvis tilberedning ikke er nevnt.",
    "- MIDDAG-KONTEKST: Preferer alltid 'kokt' eller 'stekt' variant for laks, potet, brokkoli, gulrot osv. med mindre 'rå' er nevnt.",
    "- Preferanse: 'Paprika, rød, rå' fremfor andre paprika-varianter.",
    "- Preferanse: 'Potet, kokt' fremfor 'Potet, bakt' med mindre 'bakt' står i teksten.",
    "- Preferanse: 'Sjokolade, melkesjokolade' fremfor spesifikke småsjokolader.",
    "",
    "Struktur:",
    "- analysis_version skal være 'v3'.",
    "- Del notatet i meals med entries.",
    "- brand skal bare brukes hvis merkevaren faktisk står i teksten.",
    "- Ikke finn opp ingredienser som ikke er skrevet eksplisitt.",
    "- Hvis en rett kun er nevnt med navn, bruk entry_type='mixed_dish'.",
    "- Hvis teksten har tydelig brød/pålegg-struktur, bruk entry_type='bread_plate'.",
    "- Utelat confidence, needs_confirmation, unit_text og serving_structure hvis de ikke er helt nødvendige.",
    "",
    structuredText ? `Kostvurdering:\n${structuredText}` : "",
    imageCount > 0 ? `Antall vedlagte bilder: ${imageCount}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function buildImageParts(images: DietAnalysisImagePayload[]): Part[] {
  return images.map((image) => ({
    inlineData: {
      mimeType: image.mimeType,
      data: image.data,
    },
  }));
}

function createTimeoutSignal(timeoutMs: number) {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), timeoutMs);
  return controller.signal;
}

function parseMealGraphJson(responseText: string): unknown {
  const attempts = [
    responseText,
    responseText
      .replace(/\\r\\n/g, " ")
      .replace(/\\n/g, " ")
      .replace(/\\t/g, " ")
      .replace(/\\"/g, '"'),
  ];

  let lastError: unknown = null;
  for (const candidate of attempts) {
    try {
      return JSON.parse(candidate) as unknown;
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Klarte ikke tolke analysens JSON-svar.");
}

function countEntries(meals: DietAnalysisMealBlock[]) {
  return meals.reduce((sum, meal) => sum + meal.entries.length, 0);
}

async function refineDietAnalysisRows(
  rows: DietAnalysisResolvedRow[],
  client: ReturnType<typeof getVertexAiClient>,
): Promise<DietAnalysisResolvedRow[]> {
  if (!client) return rows;

  // Find rows that need refinement
  const rowsToRefine = rows
    .filter(
      (row) =>
        row.resolution_status !== "matched" ||
        row.quantity_basis === "inferred" ||
        row.quantity === 1 || // Generic guess
        row.quantity === 150, // Generic fallback
    )
    .slice(0, 20);

  if (rowsToRefine.length === 0) return rows;

  const refinementPrompt = [
    "Du er en klinisk ernæringsfysiolog som skal kvalitetssikre en kostvurdering.",
    "Din oppgave er å velge den mest sannsynlige matvaren og porsjonen basert på brukerens tekst og tilgjengelige data fra Matvaretabellen.",
    "Matvaretabellen kan ha flere varianter (f.eks. 'Potet, bakt' og 'Potet, kokt'). Velg den som har best porsjonsdata (available_portions) som passer til teksten.",
    "",
    "INSTRUKSJONER:",
    "1. Se på 'mention_text' (hva brukeren skrev).",
    "2. Se på 'candidates' (mulige treff fra databasen). Velg den som passer best klinisk OG som har porsjoner som gir mening.",
    "3. Se på 'available_portions' for den valgte matvaren. Velg den enheten og mengden som er mest logisk.",
    "   - Eksempel: Hvis mention er '2 medium poteter', og en kandidat har porsjoner ['stk (liten)', 'stk (middels)', 'gram'], velg suggested_unit='stk (middels)' og suggested_quantity=2.",
    "   - Eksempel: Hvis mention er '2 skiver brød med ost', velg suggested_unit='skive' og suggested_quantity=2.",
    "4. Hvis porsjonsinformasjon mangler for alle gode kandidater, gjør ditt beste estimat (f.eks. 150g for en middagsporsjon).",
    "5. suggested_food_id skal bare settes hvis du mener en annen kandidat fra listen er mye bedre enn 'current_match'.",
    "",
    "DATA Å REFINERE:",
    JSON.stringify(
      rowsToRefine.map((r) => ({
        row_id: r.row_id,
        mention_text: r.mention_text,
        current_match: r.selected_food_name,
        candidates: r.candidates.map((c) => ({ id: c.food_id, name: c.food_name })),
        available_portions: r.selected_food?.portions?.map((p: any) => p.name) ?? [],
      })),
      null,
      2,
    ),
    "",
    "Returner KUN gyldig JSON som matcher refinement-skjemaet.",
  ].join("\n");

  try {
    const refinementResult = await client.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: [{ text: refinementPrompt }],
      config: {
        responseMimeType: "application/json",
        responseJsonSchema: dietAnalysisRefinementJsonSchema,
        temperature: 0,
      },
    });

    const rawRefinement = cleanJsonResponseText(refinementResult.text ?? "{}");
    const refinementData = JSON.parse(rawRefinement);
    const refinements = refinementData.refinements || [];

    return rows.map((row) => {
      const refinement = refinements.find((ref: any) => ref.row_id === row.row_id);
      if (!refinement) return row;

      const updatedRow = { ...row };
      if (refinement.suggested_quantity != null) {
        updatedRow.quantity = refinement.suggested_quantity;
        updatedRow.quantity_basis = "inferred";
      }
      if (refinement.suggested_unit) {
        updatedRow.unit = refinement.suggested_unit;
      }

      // If a different candidate was suggested, we could re-resolve here, 
      // but for now we prioritize portion accuracy.
      
      return updatedRow;
    });
  } catch (error) {
    console.error("Refinement pass failed:", error);
    return rows;
  }
}

export async function runDietAnalysis(payload: {
  text?: string;
  images?: DietAnalysisImagePayload[];
}): Promise<DietAnalysisExecutionResult> {
  const inputText = sanitizeText(payload.text);
  const images = sanitizeImages(payload.images);

  if (!inputText && images.length === 0) {
    throw new Error("Mangler tekst eller bilde å analysere.");
  }

  const client = getVertexAiClient();
  if (!client) {
    throw new Error(VERTEX_AI_CONFIG_ERROR);
  }

  const parts: Part[] = [{ text: buildAnalysisPrompt(inputText, images.length) }, ...buildImageParts(images)];

  const result = await Promise.race([
    client.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: parts,
      config: {
        responseMimeType: "application/json",
        responseJsonSchema: dietAnalysisExtractionJsonSchema,
        temperature: 0,
        topP: 0.4,
        thinking_level: "low",
        maxOutputTokens: 8192,
      },
    }),
    new Promise<never>((_, reject) => {
      const signal = createTimeoutSignal(120_000);
      signal.addEventListener(
        "abort",
        () => reject(new Error("Analysen brukte for lang tid.")),
        { once: true },
      );
    }),
  ]);

  const rawResponseText = cleanJsonResponseText(result.text ?? "");
  let extractionPayload: DietAnalysisExtractionPayload | null = null;

  try {
    extractionPayload = parseDietAnalysisExtractionPayload(
      parseMealGraphJson(rawResponseText),
    );
  } catch {
    extractionPayload = null;
  }

  extractionPayload = supplementDietAnalysisExtraction({
    inputText,
    extractionPayload,
  });

  if (!extractionPayload) {
    throw new Error(
      "AI returnerte ikke gyldig måltidsstruktur, og lokale heuristikker fant ikke nok struktur.",
    );
  }

  const normalization = normalizeDietAnalysisExtraction(extractionPayload);
  if (normalization.rows.length === 0) {
    throw new Error("Analysen ga ingen normaliserte rader.");
  }

  const foods = await loadResolverFoodsCatalog();
  if (foods.length === 0) {
    throw new Error("resolver_foods er tom. Fyll referansedata før analyse.");
  }

  const initialRows = resolveDietAnalysisRows(normalization.rows, { foods });

  // PASS 2: Refinement Pass (Portions and Candidates)
  const rows = await refineDietAnalysisRows(initialRows, client);

  return {
    modelName: result.modelVersion || VERTEX_MODEL,
    rawResponseText,
    extractionPayload,
    rows,
    summary: {
      row_count: rows.length,
      matched_count: rows.filter((row) => row.resolution_status === "matched").length,
      review_count: rows.filter((row) => row.resolution_status === "review").length,
      unresolved_count: rows.filter((row) => row.resolution_status === "unresolved").length,
    },
    debug: {
      meal_count: extractionPayload.meals.length,
      entry_count: countEntries(extractionPayload.meals),
      normalized_row_count: rows.length,
      extraction_warnings: extractionPayload.global_warnings ?? [],
      normalization_warnings: normalization.warnings,
    },
  };
}
