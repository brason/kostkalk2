import assert from "node:assert/strict";
import { test } from "vitest";
import { buildHeuristicMealGraph, supplementDietAnalysisExtraction } from "../lib/diet-analysis-heuristics";
import { normalizeDietAnalysisExtraction } from "../lib/diet-analysis-normalizer";

const REPRESENTATIVE_ASSESSMENT = `Frokost 1 porsjon havregrøt (laget på ca. 1,5 dl havregryn og lettmelk). 1 ts sukker, et dryss kanel og en liten neve rosiner. Drikke: 1 glass lettmelk og 1 kopp svart kaffe.

Lunsj : 3 skiver grovbrød (kjøpebrød, ca. 50 % grovhet): 2 brødskiver med Norvegia gulost og 1 brødskive med kokt skinke. Litt agurk og et par paprikaringer. Drikke: 1 glass eplejuice og 1 kopp svart kaffe.

Mellommåltid: Drikke: 1 mellomstor Caffe Latte (på lettmelk). 1 liten hvetebolle og 3 biter melkesjokolade.

Middag: 1 stekt laksefilet. 2 medium poteter. 1 liten porsjon brokkoli og gulrot. 1 ss lettrømme

Kveldsmat: 2 stk grove knekkebrød (Wasa Husman) med ovnsbakt leverpostei med litt sylteagurk. Drikke: 1 kopp grønn te og 1 glass sukkerfri saft)`;

test("builds heuristic meal graph for a representative assessment", () => {
  const payload = buildHeuristicMealGraph(REPRESENTATIVE_ASSESSMENT);
  assert.ok(payload);
  assert.equal(payload?.meals.length, 5);

  const normalized = normalizeDietAnalysisExtraction(payload!);
  assert.ok(normalized.rows.length >= 14, `Expected at least 14 normalized rows, got ${normalized.rows.length}`);
  assert.ok(normalized.rows.some((row) => row.row_type === "bread_base"));
  assert.ok(normalized.rows.some((row) => row.row_type === "bread_topping"));
  assert.ok(normalized.rows.some((row) => row.row_type === "drink" && row.base_food === "kaffe"));
  assert.ok(normalized.rows.some((row) => row.row_type === "drink" && row.base_food === "te"));
  assert.ok(normalized.rows.some((row) => row.row_type === "mixed_dish" && row.base_food === "havregrøt"));
});

test("supplements collapsed extraction with heuristic meals", () => {
  const supplemented = supplementDietAnalysisExtraction({
    inputText: REPRESENTATIVE_ASSESSMENT,
    extractionPayload: {
      analysis_version: "v3",
      meals: [
        {
          meal_id: "meal-1",
          day: 1,
          meal: "Frokost",
          source_span_text: "1 porsjon havregrøt",
          entries: [
            {
              entry_id: "entry-1",
              entry_type: "mixed_dish",
              mention_text: "1 porsjon havregrøt",
              base_food: "havregrøt",
              qualifiers: [],
              preparation: null,
              brand: null,
              quantity: 1,
              unit: "porsjon",
              unit_text: null,
              quantity_basis: "direct",
              confidence: null,
              needs_confirmation: false,
            },
          ],
        },
      ],
      global_warnings: [],
    },
  });

  assert.ok(supplemented);
  assert.equal(supplemented?.meals.length, 5);
  const normalized = normalizeDietAnalysisExtraction(supplemented!);
  assert.ok(normalized.rows.length >= 14, `Expected supplemented rows, got ${normalized.rows.length}`);
});
