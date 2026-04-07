import assert from "node:assert/strict";
import { test } from "vitest";
import { normalizeDietAnalysisExtraction } from "../lib/diet-analysis-normalizer";
import type { DietAnalysisExtractionPayload } from "../lib/diet-analysis-types";

function buildPayload(): DietAnalysisExtractionPayload {
  return {
    analysis_version: "v3",
    meals: [
      {
        meal_id: "meal-1",
        day: 1,
        meal: "Lunsj",
        source_span_text: "3 skiver grovbrød: 2 med gulost og 1 med kokt skinke. Litt agurk.",
        entries: [
          {
            entry_id: "entry-bread",
            entry_type: "bread_plate",
            mention_text: "3 skiver grovbrød: 2 med gulost og 1 med kokt skinke",
            base_food: "brød",
            qualifiers: ["grovt"],
            preparation: null,
            brand: null,
            quantity: 3,
            unit: "skive",
            unit_text: null,
            quantity_basis: "direct",
            confidence: 0.95,
            needs_confirmation: false,
            components: [
              {
                component_id: "bread",
                role: "bread_base",
                mention_text: "grovbrød",
                base_food: "brød",
                qualifiers: ["grovt"],
                preparation: null,
                brand: null,
                quantity: 3,
                unit: "skive",
                unit_text: null,
                quantity_basis: "direct",
                confidence: 0.95,
                needs_confirmation: false,
              },
              {
                component_id: "cheese",
                role: "topping",
                mention_text: "gulost",
                base_food: "gulost",
                qualifiers: [],
                preparation: null,
                brand: null,
                quantity: null,
                unit: null,
                unit_text: null,
                quantity_basis: "unknown",
                confidence: 0.9,
                needs_confirmation: false,
              },
              {
                component_id: "ham",
                role: "topping",
                mention_text: "kokt skinke",
                base_food: "skinke",
                qualifiers: ["kokt"],
                preparation: null,
                brand: null,
                quantity: null,
                unit: null,
                unit_text: null,
                quantity_basis: "unknown",
                confidence: 0.9,
                needs_confirmation: false,
              },
              {
                component_id: "cucumber",
                role: "garnish",
                mention_text: "litt agurk",
                base_food: "agurk",
                qualifiers: [],
                preparation: null,
                brand: null,
                quantity: 1,
                unit: "porsjon",
                unit_text: null,
                quantity_basis: "inferred",
                confidence: 0.6,
                needs_confirmation: true,
              },
            ],
            serving_structure: {
              mode: "counted_components",
              total_count: 3,
              count_unit: "skive",
              count_unit_text: null,
              assignments: [
                { component_id: "cheese", count: 2 },
                { component_id: "ham", count: 1 },
              ],
            },
          },
          {
            entry_id: "entry-side",
            entry_type: "side_group",
            mention_text: "brokkoli og gulrot",
            base_food: "grønnsaker",
            qualifiers: [],
            preparation: null,
            brand: null,
            quantity: 1,
            unit: "porsjon",
            unit_text: null,
            quantity_basis: "direct",
            confidence: 0.8,
            needs_confirmation: false,
            components: [
              {
                component_id: "brokkoli",
                role: "side",
                mention_text: "brokkoli",
                base_food: "brokkoli",
                qualifiers: [],
                preparation: null,
                brand: null,
                quantity: null,
                unit: null,
                unit_text: null,
                quantity_basis: "unknown",
                confidence: 0.8,
                needs_confirmation: false,
              },
              {
                component_id: "gulrot",
                role: "side",
                mention_text: "gulrot",
                base_food: "gulrot",
                qualifiers: [],
                preparation: null,
                brand: null,
                quantity: null,
                unit: null,
                unit_text: null,
                quantity_basis: "unknown",
                confidence: 0.8,
                needs_confirmation: false,
              },
            ],
          },
        ],
      },
    ],
  };
}

test("expands bread plate into counted rows", () => {
  const normalized = normalizeDietAnalysisExtraction(buildPayload());
  const breadRows = normalized.rows.filter((row) => row.source_entry_id === "entry-bread");

  assert.equal(breadRows.length, 4);
  assert.equal(breadRows[0]?.row_type, "bread_base");
  assert.equal(breadRows[1]?.row_type, "bread_topping");
  assert.equal(breadRows[1]?.quantity, 2);
  assert.equal(breadRows[2]?.quantity, 1);
});

test("splits side group components", () => {
  const normalized = normalizeDietAnalysisExtraction(buildPayload());
  const sideRows = normalized.rows.filter((row) => row.source_entry_id === "entry-side");

  assert.equal(sideRows.length, 2);
  assert.equal(sideRows[0]?.row_type, "side");
  assert.equal(sideRows[0]?.source_component_id, "brokkoli");
  assert.equal(sideRows[1]?.source_component_id, "gulrot");
});
