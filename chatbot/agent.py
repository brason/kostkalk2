from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from pydantic import BaseModel, Field, ValidationError

PROJECT_ROOT = Path(__file__).resolve().parents[1]
load_dotenv(PROJECT_ROOT / ".env.local")

if "GOOGLE_API_KEY" not in os.environ and os.environ.get("VERTEX_API_KEY"):
    os.environ["GOOGLE_API_KEY"] = os.environ["VERTEX_API_KEY"]

from google.adk import Agent, Event, Workflow
from google.adk.agents.context import Context

from .db_tools import search_food_catalog

MEAL_SEQUENCE = [
    "Frokost",
    "Lunsj",
    "Middag",
    "Kveldsmat",
    "Mellommaltider",
]

MEAL_OPENING_PROMPTS = {
    "Frokost": "Hva spiste du til frokost i dag? Hvis du ikke spiste frokost, kan du bare si det.",
    "Lunsj": "Hva spiste du til lunsj i dag?",
    "Middag": "Hva spiste du til middag i dag?",
    "Kveldsmat": "Hva spiste du til kveldsmat i dag?",
    "Mellommaltider": "Hadde du noen mellommaltider eller drikke med energi mellom maltidene i dag?",
}

DIRECT_GRAM_UNITS = {"gram", "g"}
DIRECT_ML_UNITS = {"ml", "milliliter"}
DIRECT_DL_UNITS = {"dl", "desiliter"}
DIRECT_LITER_UNITS = {"liter", "l"}


class SavedMealEntry(BaseModel):
    meal: str | None = None
    food_id: str = Field(description="Canonical resolver_foods.food_id value.")
    canonical_food_name: str
    quantity: float = Field(gt=0)
    unit: str
    portion_label: str | None = None
    grams_per_unit: float | None = Field(default=None, gt=0)
    total_grams: float | None = Field(default=None, gt=0)
    note: str | None = None


class MealItemDraft(BaseModel):
    food_query: str
    quantity: str
    unit: str
    note: str = ""


class InterviewTurnInput(BaseModel):
    meal_index: int
    meal_label: str
    user_message: str
    current_meal_items: list[MealItemDraft] = Field(default_factory=list)
    previous_meals: dict[str, list[MealItemDraft]] = Field(default_factory=dict)
    follow_up_context: str | None = None
    previous_user_message: str | None = None


class ParsedMealTurn(BaseModel):
    meal_items: list[MealItemDraft] = Field(default_factory=list)
    no_meal: bool
    meal_complete: bool
    assistant_message: str


class CandidateFoodOption(BaseModel):
    food_id: str
    canonical_food_name: str
    score: float
    portion_labels: list[str] = Field(default_factory=list)
    portion_options: list[str] = Field(default_factory=list)


class CandidateResolutionItem(BaseModel):
    item_index: int
    food_query: str
    quantity: str
    unit: str
    note: str = ""
    candidates: list[CandidateFoodOption] = Field(default_factory=list)


class CandidateResolutionInput(BaseModel):
    meal_label: str
    user_message: str
    previous_user_message: str | None = None
    follow_up_context: str | None = None
    resolution_items: list[CandidateResolutionItem] = Field(default_factory=list)


class CandidateSelection(BaseModel):
    item_index: int
    food_id: str
    portion_label: str = ""
    note: str = ""


class CandidateResolutionTurn(BaseModel):
    selections: list[CandidateSelection] = Field(default_factory=list)
    needs_clarification: bool
    assistant_message: str


class InterviewTurnResult(BaseModel):
    meal_items: list[SavedMealEntry] = Field(default_factory=list)
    meal_complete: bool
    assistant_message: str


def _empty_meal_state() -> dict[str, list[dict[str, Any]]]:
    return {meal_label: [] for meal_label in MEAL_SEQUENCE}


def _validate_meal_entries(raw_entries: list[dict[str, Any]] | list[SavedMealEntry]) -> list[SavedMealEntry]:
    validated_entries: list[SavedMealEntry] = []
    for entry in raw_entries:
        if isinstance(entry, SavedMealEntry):
            validated_entries.append(entry)
        else:
            validated_entries.append(SavedMealEntry.model_validate(entry))
    return validated_entries


def _current_meal_label(ctx: Context) -> str:
    meal_index = int(ctx.state.get("current_meal_index", 0) or 0)
    meal_index = max(0, min(meal_index, len(MEAL_SEQUENCE) - 1))
    return MEAL_SEQUENCE[meal_index]


def _meal_entries_from_state(ctx: Context, meal_label: str) -> list[SavedMealEntry]:
    meal_entries = (ctx.state.get("meal_entries_by_label") or {}).get(meal_label, [])
    return _validate_meal_entries(meal_entries)


def _flatten_meals(meal_entries_by_label: dict[str, list[dict[str, Any]]]) -> list[dict[str, Any]]:
    flattened: list[dict[str, Any]] = []
    for meal_label in MEAL_SEQUENCE:
        flattened.extend(meal_entries_by_label.get(meal_label, []))
    return flattened


def _display_quantity(value: float) -> str:
    return str(int(value)) if float(value).is_integer() else str(value)


def _normalize_text(value: str | None) -> str:
    return " ".join(str(value or "").strip().lower().split())


def _normalize_lookup(value: str | None) -> str:
    normalized = _normalize_text(value)
    return normalized.replace("æ", "ae").replace("ø", "o").replace("å", "a")


def _extract_user_message(ctx: Context, node_input: Any = None) -> str:
    message = str(node_input or "").strip()
    if message:
        return message

    if ctx.user_content and ctx.user_content.parts:
        return " ".join(
            part.text.strip()
            for part in ctx.user_content.parts
            if part.text and part.text.strip()
        ).strip()

    return ""


def _is_greeting_or_empty(message: str) -> bool:
    normalized = _normalize_lookup(message)
    if not normalized:
        return True

    if any(char.isdigit() for char in normalized):
        return False

    if len(normalized.split()) >= 3:
        return False

    return normalized in {
        "hei",
        "heisann",
        "hallo",
        "hello",
        "hi",
        "start",
        "klar",
        "ja",
        "ok",
        "okay",
    }


def _merge_pending_meal_context(existing: str | None, latest: str | None) -> str | None:
    existing_clean = str(existing or "").strip()
    latest_clean = str(latest or "").strip()

    if not existing_clean and not latest_clean:
        return None
    if not existing_clean:
        return latest_clean
    if not latest_clean:
        return existing_clean
    if latest_clean in existing_clean:
        return existing_clean
    if existing_clean in latest_clean:
        return latest_clean
    return f"{existing_clean}\n{latest_clean}"


def _parse_quantity(raw_value: str) -> float | None:
    cleaned = str(raw_value or "").strip().replace(",", ".")
    if not cleaned:
        return None

    try:
        quantity = float(cleaned)
    except ValueError:
        return None

    if quantity <= 0:
        return None

    return quantity


def _read_portion_label(portion: dict[str, Any]) -> str:
    return str(
        portion.get("portion_name")
        or portion.get("name")
        or portion.get("label")
        or portion.get("portion")
        or portion.get("unit")
        or ""
    ).strip()


def _read_portion_weight(portion: dict[str, Any]) -> float | None:
    for key in ("weight", "grams", "gram_weight", "edible_weight", "amount"):
        raw_value = portion.get(key)
        if isinstance(raw_value, (int, float)):
            return float(raw_value)
        if isinstance(raw_value, str):
            try:
                return float(raw_value.replace(",", ".").strip())
            except ValueError:
                continue
    return None


def _format_portion_option(portion: dict[str, Any]) -> str | None:
    label = _read_portion_label(portion)
    if not label:
        return None

    weight = _read_portion_weight(portion)
    if weight is None:
        return label

    rounded_weight = int(weight) if float(weight).is_integer() else round(weight, 1)
    return f"{label} ({rounded_weight} g)"


def _build_candidate_option(match: dict[str, Any]) -> CandidateFoodOption:
    portions = list(match.get("portions_json") or [])
    portion_labels = [label for label in (_read_portion_label(portion) for portion in portions) if label]
    portion_options = [option for option in (_format_portion_option(portion) for portion in portions) if option]
    return CandidateFoodOption(
        food_id=str(match.get("food_id") or "").strip(),
        canonical_food_name=str(match.get("canonical_name") or "").strip(),
        score=float(match.get("score") or 0.0),
        portion_labels=portion_labels,
        portion_options=portion_options,
    )


def _find_portion(portions: list[dict[str, Any]], portion_label: str) -> dict[str, Any] | None:
    normalized_target = _normalize_lookup(portion_label)
    if not normalized_target:
        return None

    for portion in portions:
        label = _read_portion_label(portion)
        normalized_label = _normalize_lookup(label)
        if normalized_label == normalized_target:
            return portion

    for portion in portions:
        label = _read_portion_label(portion)
        normalized_label = _normalize_lookup(label)
        if normalized_target in normalized_label or normalized_label in normalized_target:
            return portion

    return None


def _compute_grams_from_unit(quantity: float, unit: str) -> tuple[str | None, float | None, float | None]:
    normalized_unit = _normalize_lookup(unit)
    if normalized_unit in DIRECT_GRAM_UNITS:
        return "gram", 1.0, quantity
    if normalized_unit in DIRECT_ML_UNITS:
        return "milliliter", 1.0, quantity
    if normalized_unit in DIRECT_DL_UNITS:
        return "desiliter", 100.0, quantity * 100.0
    if normalized_unit in DIRECT_LITER_UNITS:
        return "liter", 1000.0, quantity * 1000.0
    return None, None, None


def _infer_portion_label(
    portions: list[dict[str, Any]],
    structured_unit: str,
    note: str = "",
) -> str | None:
    if not portions:
        return None

    normalized_unit = _normalize_lookup(structured_unit)
    normalized_note = _normalize_lookup(note)

    if not normalized_unit and not normalized_note:
        return None

    if "brodskive" in normalized_unit or "brodskive" in normalized_note:
        for portion in portions:
            label = _read_portion_label(portion)
            if "brodskive" in _normalize_lookup(label):
                return label

    if normalized_unit:
        exact_match = _find_portion(portions, structured_unit)
        if exact_match is not None:
            return _read_portion_label(exact_match)

        for portion in portions:
            label = _read_portion_label(portion)
            normalized_label = _normalize_lookup(label)
            if normalized_unit in normalized_label or normalized_label in normalized_unit:
                return label

    return None


def _build_meal_prompt(meal_label: str, *, is_first_prompt: bool) -> str:
    if is_first_prompt:
        return (
            "Hei, og velkommen til KostKalk.\n\n"
            "Jeg skal hjelpe deg med a kartlegge dagens maltider for timen med ernarringsfysiolog. "
            "Vi tar ett maltid om gangen og holder oss til bekreftede matvarer.\n\n"
            f"Vi starter med {meal_label.lower()}. {MEAL_OPENING_PROMPTS[meal_label]}"
        )

    return f"Da gar vi videre til {meal_label.lower()}. {MEAL_OPENING_PROMPTS[meal_label]}"


def _success_message_for_meal(meal_label: str) -> str:
    return f"Takk, da er {meal_label.lower()} registrert."


def _build_summary_message(meal_entries_by_label: dict[str, list[dict[str, Any]]]) -> str:
    lines = [
        "Takk. Her er oppsummeringen som er lagret:",
        "",
        "| Maltid | Matvare | Mengde | Enhet | Gram | Notat |",
        "| --- | --- | ---: | --- | ---: | --- |",
    ]

    for meal_label in MEAL_SEQUENCE:
        meal_entries = meal_entries_by_label.get(meal_label, [])
        if not meal_entries:
            lines.append(f"| {meal_label} | Ingen registrerte matvarer |  |  |  |  |")
            continue

        for entry in meal_entries:
            parsed = SavedMealEntry.model_validate(entry)
            gram_text = _display_quantity(parsed.total_grams) if parsed.total_grams is not None else ""
            lines.append(
                f"| {meal_label} | {parsed.canonical_food_name} | {_display_quantity(parsed.quantity)} | "
                f"{parsed.unit} | {gram_text} | {parsed.note or ''} |"
            )

    return "\n".join(lines)


def initialize_state(ctx: Context, node_input: Any = None):
    state_update: dict[str, Any] = {}
    if "current_meal_index" not in ctx.state:
        state_update["current_meal_index"] = 0
    if "meal_entries_by_label" not in ctx.state:
        state_update["meal_entries_by_label"] = _empty_meal_state()
    if "current_meals" not in ctx.state:
        state_update["current_meals"] = []
    if "pending_follow_up_context" not in ctx.state:
        state_update["pending_follow_up_context"] = None
    if "pending_meal_context" not in ctx.state:
        state_update["pending_meal_context"] = None
    if "pending_resolution_input" not in ctx.state:
        state_update["pending_resolution_input"] = None
    if "pending_resolution_catalog" not in ctx.state:
        state_update["pending_resolution_catalog"] = None
    if "pending_structured_turn" not in ctx.state:
        state_update["pending_structured_turn"] = None
    if "interview_started" not in ctx.state:
        state_update["interview_started"] = False
    if "interview_complete" not in ctx.state:
        state_update["interview_complete"] = False

    if not state_update:
        return Event()

    return Event(state=state_update)


def route_conversation(ctx: Context, node_input: Any = None):
    if bool(ctx.state.get("interview_complete")):
        return Event(route="COMPLETE")

    if not bool(ctx.state.get("interview_started")):
        if _is_greeting_or_empty(_extract_user_message(ctx, node_input)):
            return Event(route="PROMPT")
        return Event(
            route="PROCESS",
            state={
                "interview_started": True,
                "pending_follow_up_context": None,
                "pending_meal_context": None,
                "pending_structured_turn": None,
            },
        )

    return Event(route="PROCESS")


def send_current_meal_prompt(ctx: Context, node_input: Any = None):
    meal_label = _current_meal_label(ctx)
    meal_index = int(ctx.state.get("current_meal_index", 0) or 0)
    message = _build_meal_prompt(meal_label, is_first_prompt=meal_index == 0)
    return Event(
        message=message,
        state={
            "interview_started": True,
            "pending_follow_up_context": None,
            "pending_meal_context": None,
            "pending_resolution_input": None,
            "pending_resolution_catalog": None,
            "pending_structured_turn": None,
        },
    )


def build_structure_input(ctx: Context, node_input: Any):
    meal_label = _current_meal_label(ctx)
    meal_entries_by_label = dict(ctx.state.get("meal_entries_by_label") or _empty_meal_state())
    previous_meals: dict[str, list[MealItemDraft]] = {}
    for label in MEAL_SEQUENCE:
        if label == meal_label:
            continue
        previous_meals[label] = [
            MealItemDraft(
                food_query=entry.canonical_food_name,
                quantity=_display_quantity(entry.quantity),
                unit=entry.unit,
                note=entry.note or "",
            )
            for entry in _validate_meal_entries(meal_entries_by_label.get(label, []))
        ]

    turn_input = InterviewTurnInput(
        meal_index=int(ctx.state.get("current_meal_index", 0) or 0),
        meal_label=meal_label,
        user_message=_extract_user_message(ctx, node_input),
        current_meal_items=[
            MealItemDraft(
                food_query=entry.canonical_food_name,
                quantity=_display_quantity(entry.quantity),
                unit=entry.unit,
                note=entry.note or "",
            )
            for entry in _meal_entries_from_state(ctx, meal_label)
        ],
        previous_meals=previous_meals,
        follow_up_context=str(ctx.state.get("pending_follow_up_context") or "").strip() or None,
        previous_user_message=str(ctx.state.get("pending_meal_context") or "").strip() or None,
    )
    return Event(output=turn_input.model_dump(mode="json"))


structure_agent = Agent(
    name="kostkalk_meal_structure",
    model="gemini-3.1-flash-lite-preview",
    mode="single_turn",
    input_schema=InterviewTurnInput,
    output_schema=ParsedMealTurn,
    output_key="pending_structured_turn",
    instruction="""
    Du er en strukturert klinisk kostintervjuer for KostKalk.

    JOBB:
    Bestem strukturen i det aktive maltidet ut fra brukerens melding.
    Du skal ikke soke i databasen og ikke velge endelige Matvaretabellen-varianter.
    Returner alltid et objekt som matcher output_schema.

    FELTER:
    - meal_items skal vaere hele den oppdaterte listen for aktivt maltid.
    - Hver rad i meal_items skal bruke food_query, quantity, unit og note.
    - food_query skal vaere kort og sokbar, for eksempel "surdeigsbrod", "makrell i tomat", "majones", "vann".
    - quantity skal vaere et tall som tekst nar det er rimelig kjent.
    - unit skal beskrive serveringslogikken, ikke nødvendigvis sluttenheten i databasen.
    - note kan brukes til kort kontekst som "pa begge skivene" eller "samme som frokost".

    REGLER:
    - Bruk current_meal_items som eksisterende fasit for maltidet.
    - Bruk previous_meals hvis brukeren sier "samme som frokost" eller lignende.
    - Hvis brukeren korrigerer seg selv, returner den nye komplette listen.
    - Hvis follow_up_context eller previous_user_message finnes, bruk dem aktivt for a tolke korte presiseringer.
    - Hvis brukeren ikke hadde maltidet, sett no_meal=true, meal_complete=true og meal_items=[].
    - Sett meal_complete=false bare nar den strukturelle beskrivelsen fortsatt mangler.
    - For brodmat:
      hvis brukeren sier at begge eller alle skivene hadde samme palegg eller condiment, sett quantity lik antall skiver og unit til "pr brodskive".
      Eksempel: "2 skiver ..., begge med makrell i tomat og majones" skal gi makrell i tomat med quantity "2", unit "pr brodskive" og majones med quantity "2", unit "pr brodskive".
    - Ikke be om ekstra mengde for smarepalegg eller condiment nar konteksten allerede tydelig knytter det til hver skive.
    - assistant_message skal vaere kort pa norsk. Hvis meal_complete=false, still ett konkret sporsmal. Ellers en kort bekreftelse.
    """,
)


def _parse_structure_turn(node_input: Any) -> ParsedMealTurn | None:
    if node_input is None:
        return None
    try:
        parsed = node_input if isinstance(node_input, ParsedMealTurn) else ParsedMealTurn.model_validate(node_input)
    except ValidationError:
        return None

    normalized_items: list[MealItemDraft] = []
    for raw_item in parsed.meal_items:
        item = raw_item if isinstance(raw_item, MealItemDraft) else MealItemDraft.model_validate(raw_item)
        food_query = item.food_query.strip()
        if not food_query:
            continue
        normalized_items.append(
            MealItemDraft(
                food_query=food_query,
                quantity=item.quantity.strip(),
                unit=item.unit.strip(),
                note=item.note.strip(),
            )
        )

    return parsed.model_copy(
        update={
            "meal_items": normalized_items,
            "assistant_message": parsed.assistant_message.strip(),
        }
    )


def _get_structured_turn(ctx: Context, node_input: Any = None) -> ParsedMealTurn | None:
    parsed_turn = _parse_structure_turn(node_input)
    if parsed_turn is not None:
        return parsed_turn
    return _parse_structure_turn(ctx.state.get("pending_structured_turn"))


def route_after_structure(ctx: Context, node_input: Any):
    parsed_turn = _get_structured_turn(ctx, node_input)
    if parsed_turn is None:
        return Event(route="ASK_USER")
    if parsed_turn.no_meal:
        return Event(route="NO_MEAL")
    if not parsed_turn.meal_items or not parsed_turn.meal_complete:
        return Event(route="ASK_USER")
    return Event(route="RESOLVE")


def ask_structure_follow_up(ctx: Context, node_input: Any):
    meal_label = _current_meal_label(ctx)
    user_message = _extract_user_message(ctx)
    parsed_turn = _get_structured_turn(ctx, node_input)
    assistant_message = (
        parsed_turn.assistant_message
        if parsed_turn is not None and parsed_turn.assistant_message
        else f"Kan du beskrive {meal_label.lower()} litt tydeligere?"
    )
    result = InterviewTurnResult(
        meal_items=_meal_entries_from_state(ctx, meal_label),
        meal_complete=False,
        assistant_message=assistant_message,
    )
    return Event(
        output=result.model_dump(mode="json"),
        state={
            "pending_follow_up_context": assistant_message,
            "pending_meal_context": _merge_pending_meal_context(
                str(ctx.state.get("pending_meal_context") or ""),
                user_message,
            ),
            "pending_resolution_input": None,
            "pending_resolution_catalog": None,
            "pending_structured_turn": None,
        },
    )


def handle_no_meal(ctx: Context, node_input: Any):
    meal_label = _current_meal_label(ctx)
    meal_entries_by_label = dict(ctx.state.get("meal_entries_by_label") or _empty_meal_state())
    parsed_turn = _get_structured_turn(ctx, node_input)
    assistant_message = (
        parsed_turn.assistant_message
        if parsed_turn is not None and parsed_turn.assistant_message
        else f"Takk, jeg har notert at du ikke spiste {meal_label.lower()}."
    )
    meal_entries_by_label[meal_label] = []
    result = InterviewTurnResult(
        meal_items=[],
        meal_complete=True,
        assistant_message=assistant_message,
    )
    return Event(
        output=result.model_dump(mode="json"),
        state={
            "meal_entries_by_label": meal_entries_by_label,
            "current_meals": _flatten_meals(meal_entries_by_label),
            "pending_follow_up_context": None,
            "pending_meal_context": None,
            "pending_resolution_input": None,
            "pending_resolution_catalog": None,
            "pending_structured_turn": None,
        },
    )


def build_candidate_resolution_input(ctx: Context, node_input: Any):
    parsed_turn = _get_structured_turn(ctx, node_input)
    if parsed_turn is None:
        raise ValueError("Structured meal turn is missing or invalid.")

    search_response = search_food_catalog(
        [item.food_query for item in parsed_turn.meal_items if item.food_query],
        limit=5,
    )
    if search_response.get("status") != "ok":
        raise ValueError(str(search_response.get("message") or "Food search failed."))

    results_by_query = {
        str(result.get("query") or ""): list(result.get("matches") or [])
        for result in search_response.get("results", [])
    }

    resolution_items: list[CandidateResolutionItem] = []
    resolution_catalog: list[dict[str, Any]] = []
    for index, item in enumerate(parsed_turn.meal_items):
        matches = results_by_query.get(item.food_query, [])[:4]
        candidate_options = [_build_candidate_option(match) for match in matches]
        resolution_items.append(
            CandidateResolutionItem(
                item_index=index,
                food_query=item.food_query,
                quantity=item.quantity,
                unit=item.unit,
                note=item.note,
                candidates=candidate_options,
            )
        )
        resolution_catalog.append(
            {
                "item_index": index,
                "food_query": item.food_query,
                "quantity": item.quantity,
                "unit": item.unit,
                "note": item.note,
                "matches": matches,
            }
        )

    resolution_input = CandidateResolutionInput(
        meal_label=_current_meal_label(ctx),
        user_message=_extract_user_message(ctx),
        previous_user_message=str(ctx.state.get("pending_meal_context") or "").strip() or None,
        follow_up_context=str(ctx.state.get("pending_follow_up_context") or "").strip() or None,
        resolution_items=resolution_items,
    )
    return Event(
        output=resolution_input.model_dump(mode="json"),
        state={
            "pending_resolution_input": resolution_input.model_dump(mode="json"),
            "pending_resolution_catalog": resolution_catalog,
            "pending_structured_turn": None,
        },
    )


resolution_agent = Agent(
    name="kostkalk_candidate_resolver",
    model="gemini-3.1-flash-lite-preview",
    mode="single_turn",
    input_schema=CandidateResolutionInput,
    output_schema=CandidateResolutionTurn,
    instruction="""
    Du skal velge beste kandidat og porsjon for hvert strukturert matinnslag.

    JOBB:
    - Bruk bare kandidatene som er oppgitt.
    - Velg nøyaktig ett food_id per item_index nar det er mulig.
    - Velg nøyaktig en portion_label fra kandidatens portion_labels nar det er mulig.
    - Returner et objekt som matcher output_schema.

    REGLER:
    - Hvis konteksten sier at palegg eller condiment er pa hver brodskive, og kandidaten har portion_label "pr brødskive" eller lignende, velg den.
    - Hvis brukeren beskriver drikke i glass og kandidaten har "glass", velg den.
    - Hvis brukeren beskriver brodskiver og kandidaten har "skive", velg den.
    - Ikke still oppfolgingssporsmal hvis en rimelig kandidat og en rimelig portion_label allerede finnes i kandidatlisten.
    - needs_clarification=true bare hvis kandidatene eller porsjonsvalgene faktisk ikke passer konteksten.
    - Ved needs_clarification=true skal assistant_message vaere ett kort konkret sporsmal pa norsk.
    - Ved needs_clarification=false kan assistant_message vaere tom eller en kort bekreftelse.
    - note kan brukes kort hvis et valg bygger pa tydelig kontekst, for eksempel "pa begge skivene".
    """,
)


def _build_saved_entry_from_selection(
    meal_label: str,
    structured_item: dict[str, Any],
    match: dict[str, Any],
    selection: CandidateSelection,
) -> SavedMealEntry:
    quantity = _parse_quantity(str(structured_item.get("quantity") or ""))
    if quantity is None:
        raise ValueError(f"Hvor mye {structured_item.get('food_query') or 'matvaren'} spiste eller drakk du?")

    portions = list(match.get("portions_json") or [])
    chosen_label = selection.portion_label.strip()
    note_parts = [str(structured_item.get("note") or "").strip(), selection.note.strip()]
    note = "; ".join(part for part in note_parts if part) or None

    direct_unit_label, grams_per_unit, total_grams = _compute_grams_from_unit(quantity, chosen_label or str(structured_item.get("unit") or ""))
    if direct_unit_label is not None:
        return SavedMealEntry(
            meal=meal_label,
            food_id=str(match.get("food_id") or "").strip(),
            canonical_food_name=str(match.get("canonical_name") or "").strip(),
            quantity=quantity,
            unit=direct_unit_label,
            portion_label=direct_unit_label,
            grams_per_unit=grams_per_unit,
            total_grams=total_grams,
            note=note,
        )

    if not chosen_label:
        inferred_label = _infer_portion_label(
            portions,
            structured_unit=str(structured_item.get("unit") or ""),
            note=note or "",
        )
        if inferred_label:
            chosen_label = inferred_label

    if not chosen_label and len(portions) == 1:
        chosen_label = _read_portion_label(portions[0])

    if not chosen_label:
        options = ", ".join(
            option for option in (_format_portion_option(portion) for portion in portions[:4]) if option
        )
        if options:
            raise ValueError(f"Hvilken porsjon passer best for {structured_item.get('food_query')}: {options}?")
        raise ValueError(f"Hvilken porsjon passer best for {structured_item.get('food_query')}?")

    portion = _find_portion(portions, chosen_label)
    if portion is None:
        inferred_label = _infer_portion_label(
            portions,
            structured_unit=str(structured_item.get("unit") or ""),
            note=note or "",
        )
        if inferred_label:
            portion = _find_portion(portions, inferred_label)

    if portion is None:
        options = ", ".join(
            option for option in (_format_portion_option(portion) for portion in portions[:4]) if option
        )
        if options:
            raise ValueError(f"Hvilken porsjon passer best for {structured_item.get('food_query')}: {options}?")
        raise ValueError(f"Hvilken porsjon passer best for {structured_item.get('food_query')}?")

    grams_per_unit = _read_portion_weight(portion)
    total_grams = grams_per_unit * quantity if grams_per_unit is not None else None
    chosen_portion_label = _read_portion_label(portion) or chosen_label
    return SavedMealEntry(
        meal=meal_label,
        food_id=str(match.get("food_id") or "").strip(),
        canonical_food_name=str(match.get("canonical_name") or "").strip(),
        quantity=quantity,
        unit=chosen_portion_label,
        portion_label=chosen_portion_label,
        grams_per_unit=grams_per_unit,
        total_grams=total_grams,
        note=note,
    )


def apply_resolution_result(ctx: Context, node_input: Any):
    meal_label = _current_meal_label(ctx)
    meal_entries_by_label = dict(ctx.state.get("meal_entries_by_label") or _empty_meal_state())
    user_message = _extract_user_message(ctx)

    resolution_input_raw = ctx.state.get("pending_resolution_input")
    resolution_catalog_raw = ctx.state.get("pending_resolution_catalog")
    if not resolution_input_raw or not resolution_catalog_raw:
        assistant_message = f"Kan du beskrive {meal_label.lower()} litt tydeligere?"
        result = InterviewTurnResult(
            meal_items=_meal_entries_from_state(ctx, meal_label),
            meal_complete=False,
            assistant_message=assistant_message,
        )
        return Event(
            output=result.model_dump(mode="json"),
            state={
                "pending_follow_up_context": assistant_message,
                "pending_meal_context": _merge_pending_meal_context(
                    str(ctx.state.get("pending_meal_context") or ""),
                    user_message,
                ),
                "pending_resolution_input": None,
                "pending_resolution_catalog": None,
                "pending_structured_turn": None,
            },
        )

    resolution_input = CandidateResolutionInput.model_validate(resolution_input_raw)
    resolution_catalog = list(resolution_catalog_raw)

    try:
        resolution_turn = (
            node_input
            if isinstance(node_input, CandidateResolutionTurn)
            else CandidateResolutionTurn.model_validate(node_input)
        )
    except ValidationError:
        resolution_turn = CandidateResolutionTurn(
            selections=[],
            needs_clarification=True,
            assistant_message=f"Kan du beskrive {meal_label.lower()} litt tydeligere?",
        )

    if resolution_turn.needs_clarification:
        assistant_message = resolution_turn.assistant_message.strip() or f"Kan du beskrive {meal_label.lower()} litt tydeligere?"
        result = InterviewTurnResult(
            meal_items=_meal_entries_from_state(ctx, meal_label),
            meal_complete=False,
            assistant_message=assistant_message,
        )
        return Event(
            output=result.model_dump(mode="json"),
            state={
                "pending_follow_up_context": assistant_message,
                "pending_meal_context": _merge_pending_meal_context(
                    str(ctx.state.get("pending_meal_context") or ""),
                    user_message,
                ),
                "pending_resolution_input": None,
                "pending_resolution_catalog": None,
                "pending_structured_turn": None,
            },
        )

    selection_by_index = {selection.item_index: selection for selection in resolution_turn.selections}
    updated_entries: list[dict[str, Any]] = []

    try:
        for item in resolution_catalog:
            item_index = int(item.get("item_index"))
            selection = selection_by_index.get(item_index)
            if selection is None:
                raise ValueError(f"Kan du spesifisere hvilken variant av {item.get('food_query')} du mente?")

            matches = list(item.get("matches") or [])
            match = next(
                (candidate for candidate in matches if str(candidate.get("food_id") or "").strip() == selection.food_id),
                None,
            )
            if match is None:
                raise ValueError(f"Kan du spesifisere hvilken variant av {item.get('food_query')} du mente?")

            saved_entry = _build_saved_entry_from_selection(
                meal_label=meal_label,
                structured_item=item,
                match=match,
                selection=selection,
            )
            updated_entries.append(saved_entry.model_dump(mode="json"))
    except ValueError as error:
        assistant_message = str(error)
        result = InterviewTurnResult(
            meal_items=_meal_entries_from_state(ctx, meal_label),
            meal_complete=False,
            assistant_message=assistant_message,
        )
        return Event(
            output=result.model_dump(mode="json"),
            state={
                "pending_follow_up_context": assistant_message,
                "pending_meal_context": _merge_pending_meal_context(
                    str(ctx.state.get("pending_meal_context") or ""),
                    user_message,
                ),
                "pending_resolution_input": None,
                "pending_resolution_catalog": None,
                "pending_structured_turn": None,
            },
        )

    meal_entries_by_label[meal_label] = updated_entries
    result = InterviewTurnResult(
        meal_items=_validate_meal_entries(updated_entries),
        meal_complete=True,
        assistant_message=_success_message_for_meal(meal_label),
    )
    return Event(
        output=result.model_dump(mode="json"),
        state={
            "meal_entries_by_label": meal_entries_by_label,
            "current_meals": _flatten_meals(meal_entries_by_label),
            "pending_follow_up_context": None,
            "pending_meal_context": None,
            "pending_resolution_input": None,
            "pending_resolution_catalog": None,
            "pending_structured_turn": None,
        },
    )


def summary_node(ctx: Context, node_input: Any = None):
    meal_entries_by_label = dict(ctx.state.get("meal_entries_by_label") or _empty_meal_state())
    return Event(message=_build_summary_message(meal_entries_by_label), state={"interview_complete": True})


def finalize_turn(ctx: Context, node_input: Any):
    result = node_input if isinstance(node_input, InterviewTurnResult) else InterviewTurnResult.model_validate(node_input)

    if not result.meal_complete:
        return Event(message=result.assistant_message)

    current_index = int(ctx.state.get("current_meal_index", 0) or 0)
    if current_index >= len(MEAL_SEQUENCE) - 1:
        meal_entries_by_label = dict(ctx.state.get("meal_entries_by_label") or _empty_meal_state())
        summary = _build_summary_message(meal_entries_by_label)
        return Event(message=f"{result.assistant_message}\n\n{summary}", state={"interview_complete": True})

    next_index = current_index + 1
    next_label = MEAL_SEQUENCE[next_index]
    next_prompt = _build_meal_prompt(next_label, is_first_prompt=False)
    return Event(
        message=f"{result.assistant_message}\n\n{next_prompt}",
        state={
            "current_meal_index": next_index,
            "pending_follow_up_context": None,
            "pending_meal_context": None,
            "pending_resolution_input": None,
            "pending_resolution_catalog": None,
            "pending_structured_turn": None,
        },
    )


root_agent = Workflow(
    name="kostkalk_klinisk_intervju",
    edges=[
        ("START", initialize_state, route_conversation),
        (
            route_conversation,
            {
                "PROMPT": send_current_meal_prompt,
                "PROCESS": build_structure_input,
                "COMPLETE": summary_node,
            },
        ),
        (build_structure_input, structure_agent, route_after_structure),
        (
            route_after_structure,
            {
                "ASK_USER": ask_structure_follow_up,
                "NO_MEAL": handle_no_meal,
                "RESOLVE": build_candidate_resolution_input,
            },
        ),
        (build_candidate_resolution_input, resolution_agent, apply_resolution_result, finalize_turn),
        (ask_structure_follow_up, finalize_turn),
        (handle_no_meal, finalize_turn),
    ],
)
