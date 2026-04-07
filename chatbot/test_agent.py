import unittest

from chatbot.agent import (
    CandidateSelection,
    _build_candidate_option,
    _build_saved_entry_from_selection,
    _build_summary_message,
    _infer_portion_label,
)


class CandidateOptionTests(unittest.TestCase):
    def test_candidate_option_exposes_portion_labels_and_options(self):
        option = _build_candidate_option(
            {
                "food_id": "04.396",
                "canonical_name": "Makrell i tomat, 60 % makrell, hermetisk",
                "score": 0.92,
                "portions_json": [
                    {"portion_name": "boks", "weight": 110},
                    {"portion_name": "pr brødskive", "weight": 40},
                ],
            }
        )

        self.assertEqual(option.food_id, "04.396")
        self.assertEqual(option.portion_labels, ["boks", "pr brødskive"])
        self.assertEqual(option.portion_options, ["boks (110 g)", "pr brødskive (40 g)"])


class PortionInferenceTests(unittest.TestCase):
    def test_bread_topping_context_prefers_per_slice_portion(self):
        portion_label = _infer_portion_label(
            [
                {"portion_name": "boks", "weight": 110},
                {"portion_name": "pr brødskive", "weight": 40},
            ],
            structured_unit="pr brodskive",
            note="pa begge skivene",
        )

        self.assertEqual(portion_label, "pr brødskive")

    def test_saved_entry_uses_inferred_portion_when_llm_omits_it(self):
        entry = _build_saved_entry_from_selection(
            meal_label="Frokost",
            structured_item={
                "food_query": "makrell i tomat",
                "quantity": "2",
                "unit": "pr brodskive",
                "note": "pa begge skivene",
            },
            match={
                "food_id": "04.396",
                "canonical_name": "Makrell i tomat, 60 % makrell, hermetisk",
                "portions_json": [
                    {"portion_name": "boks", "weight": 110},
                    {"portion_name": "pr brødskive", "weight": 40},
                ],
            },
            selection=CandidateSelection(item_index=0, food_id="04.396", portion_label="", note=""),
        )

        self.assertEqual(entry.portion_label, "pr brødskive")
        self.assertEqual(entry.grams_per_unit, 40)
        self.assertEqual(entry.total_grams, 80)

    def test_saved_entry_uses_database_portion_for_mayonnaise_per_slice(self):
        entry = _build_saved_entry_from_selection(
            meal_label="Frokost",
            structured_item={
                "food_query": "majones",
                "quantity": "2",
                "unit": "pr brodskive",
                "note": "pa begge skivene",
            },
            match={
                "food_id": "08.009",
                "canonical_name": "Majones, ekte",
                "portions_json": [
                    {"portion_name": "desiliter", "weight": 95},
                    {"portion_name": "pr brødskive", "weight": 10},
                ],
            },
            selection=CandidateSelection(item_index=1, food_id="08.009", portion_label="", note=""),
        )

        self.assertEqual(entry.portion_label, "pr brødskive")
        self.assertEqual(entry.grams_per_unit, 10)
        self.assertEqual(entry.total_grams, 20)

    def test_saved_entry_uses_direct_measurement_units_without_portion_table(self):
        entry = _build_saved_entry_from_selection(
            meal_label="Frokost",
            structured_item={
                "food_query": "vann",
                "quantity": "200",
                "unit": "ml",
                "note": "",
            },
            match={
                "food_id": "13.033",
                "canonical_name": "Vann, drikkevann",
                "portions_json": [],
            },
            selection=CandidateSelection(item_index=2, food_id="13.033", portion_label="", note=""),
        )

        self.assertEqual(entry.portion_label, "milliliter")
        self.assertEqual(entry.grams_per_unit, 1)
        self.assertEqual(entry.total_grams, 200)


class SummaryTests(unittest.TestCase):
    def test_summary_message_contains_total_grams(self):
        message = _build_summary_message(
            {
                "Frokost": [
                    {
                        "meal": "Frokost",
                        "food_id": "04.396",
                        "canonical_food_name": "Makrell i tomat, 60 % makrell, hermetisk",
                        "quantity": 2,
                        "unit": "pr brødskive",
                        "portion_label": "pr brødskive",
                        "grams_per_unit": 40,
                        "total_grams": 80,
                        "note": "pa begge skivene",
                    }
                ],
                "Lunsj": [],
                "Middag": [],
                "Kveldsmat": [],
                "Mellommaltider": [],
            }
        )

        self.assertIn("Makrell i tomat, 60 % makrell, hermetisk", message)
        self.assertIn("| Frokost |", message)
        self.assertIn("| 80 |", message)


if __name__ == "__main__":
    unittest.main()
