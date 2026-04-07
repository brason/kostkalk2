from __future__ import annotations

import os
import re
import unicodedata
from functools import lru_cache
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from supabase import Client, create_client

PROJECT_ROOT = Path(__file__).resolve().parents[1]
load_dotenv(PROJECT_ROOT / ".env.local")

RESOLVER_FOODS_CACHE_TTL_MS = 5 * 60 * 1000
PAGE_SIZE = 1000

MISENCODED_AE_PATTERN = "\u00c3\u00a6"
MISENCODED_O_PATTERN = "\u00c3\u00b8"
MISENCODED_A_PATTERN = "\u00c3\u00a5"

COMPOSITE_PENALTY_TOKENS = {
    "barnemat",
    "burger",
    "baguette",
    "mnd",
    "pulver",
    "bakeri",
    "kafe",
    "bolle",
    "kake",
    "middag",
    "pizza",
    "polse",
    "toast",
}
PLAIN_FOOD_HINTS = {
    "melk",
    "potet",
    "brokkoli",
    "gulrot",
    "romme",
    "juice",
    "saft",
    "sukker",
    "kanel",
    "rosiner",
    "kaffe",
    "te",
    "agurk",
    "bolle",
    "paprika",
    "sjokolade",
    "ost",
    "brod",
    "vann",
}
COMMON_DESCRIPTOR_WHITELIST = {
    "ra",
    "kokt",
    "stekt",
    "ovnsbakt",
    "hjemmebakt",
    "kjopt",
    "uspesifisert",
    "vanlig",
    "norsk",
    "uten",
    "med",
    "rod",
    "gronn",
    "gul",
    "oransje",
    "hel",
    "lett",
    "helmelk",
    "skummet",
    "syltede",
    "traktet",
    "vann",
    "uten tilsatt sukker",
    "kunstig sotet",
    "hostpotet",
    "lagringspotet",
    "tidligpotet",
}

_resolver_foods_cache: dict[str, Any] | None = None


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
    for key in ("weight", "grams", "gram_weight", "edible_weight"):
        raw_value = portion.get(key)
        if isinstance(raw_value, (int, float)):
            return float(raw_value)
        if isinstance(raw_value, str):
            try:
                return float(raw_value.replace(",", ".").strip())
            except ValueError:
                continue
    return None


def _format_portion_options(portions: list[dict[str, Any]]) -> list[str]:
    if not portions:
        return ["gram"]

    formatted: list[str] = []
    for portion in portions[:12]:
        label = _read_portion_label(portion)
        if not label:
            continue

        weight = _read_portion_weight(portion)
        if weight is None:
            formatted.append(label)
            continue

        rounded_weight = int(weight) if float(weight).is_integer() else round(weight, 1)
        formatted.append(f"{label} ({rounded_weight} g)")

    return formatted or ["gram"]


def _sanitize_query(query: str) -> str:
    cleaned = str(query or "").strip().replace("%", " ").replace(",", " ")
    return " ".join(cleaned.split())


def _normalize_food_search_text(value: str) -> str:
    normalized = str(value or "").lower()
    normalized = normalized.replace(MISENCODED_AE_PATTERN, "ae")
    normalized = normalized.replace(MISENCODED_O_PATTERN, "o")
    normalized = normalized.replace(MISENCODED_A_PATTERN, "a")
    normalized = normalized.replace("æ", "ae").replace("ø", "o").replace("å", "a")
    normalized = unicodedata.normalize("NFD", normalized)
    normalized = "".join(char for char in normalized if unicodedata.category(char) != "Mn")
    normalized = normalized.replace("&", " og ")
    normalized = re.sub(r"[^a-z0-9]+", " ", normalized)
    return re.sub(r"\s+", " ", normalized).strip()


def _collapse_food_search_text(value: str) -> str:
    return _normalize_food_search_text(value).replace(" ", "")


def _tokenize(value: str) -> list[str]:
    normalized = _normalize_food_search_text(value)
    words = [word.strip() for word in normalized.split(" ") if len(word.strip()) >= 2]
    results = set(words)

    for word in words:
        if word.endswith("er") and len(word) > 4:
            results.add(word[:-2])
        if word.endswith("ene") and len(word) > 5:
            results.add(word[:-3])
        if word.endswith("ede") and len(word) > 5:
            results.add(word[:-3])
        if word.endswith("et") and len(word) > 5:
            results.add(word[:-2])
        if word.endswith("t") and len(word) > 4 and not word.endswith("ost"):
            results.add(word[:-1])

        if len(word) > 5:
            for suffix in (
                "bolle",
                "agurk",
                "suppe",
                "gryte",
                "brod",
                "juice",
                "saft",
                "melk",
                "olje",
                "ost",
                "paalegg",
                "syltetoy",
                "burger",
            ):
                if word.endswith(suffix) and len(word) > len(suffix):
                    prefix = word[: -len(suffix)]
                    results.add(suffix)
                    results.add(prefix)
                    if prefix.endswith("s") and len(prefix) > 3:
                        results.add(prefix[:-1])

    return list(results)


def _fallback_queries(query: str) -> list[str]:
    fallbacks: list[str] = []
    normalized = _normalize_food_search_text(query)

    if "brod" in normalized and normalized != "brod":
        fallbacks.append("brod")
    if "vann" in normalized and normalized != "vann":
        fallbacks.append("vann")

    if "," in query:
        for part in query.split(","):
            candidate = _sanitize_query(part)
            if candidate and candidate.lower() != normalized:
                fallbacks.append(candidate)

    tokens = [token for token in normalized.replace("-", " ").split() if token]
    if len(tokens) > 1:
        last_token = tokens[-1]
        if last_token and last_token != normalized:
            fallbacks.append(last_token)

    unique: list[str] = []
    for fallback in fallbacks:
        cleaned = _sanitize_query(fallback)
        if cleaned and cleaned.lower() != normalized and cleaned not in unique:
            unique.append(cleaned)
    return unique[:2]


def _to_string_array(value: Any) -> list[str]:
    if not isinstance(value, list):
        return []
    return [str(entry or "").strip() for entry in value if str(entry or "").strip()]


def _to_portions_json(value: Any) -> list[dict[str, Any]]:
    if not isinstance(value, list):
        return []
    return [entry for entry in value if isinstance(entry, dict)]


def _map_resolver_food_row(row: dict[str, Any]) -> dict[str, Any]:
    canonical_name = str(row.get("canonical_name") or "").strip()
    normalized_name = _normalize_food_search_text(str(row.get("normalized_name") or canonical_name))
    return {
        "food_id": str(row.get("food_id") or "").strip(),
        "canonical_name": canonical_name,
        "normalized_name": normalized_name,
        "canonical_tokens": _to_string_array(row.get("canonical_tokens")),
        "descriptor_tokens": _to_string_array(row.get("descriptor_tokens")),
        "canonical_search_text": str(row.get("canonical_search_text") or "").strip(),
        "portions_json": _to_portions_json(row.get("portions_json")),
    }


def _clamp_score(value: float) -> float:
    return max(0.0, min(1.0, round(value, 3)))


def _build_candidate_text_tokens(food: dict[str, Any]) -> set[str]:
    tokens = set()
    tokens.update(_normalize_food_search_text(token) for token in food.get("canonical_tokens", []) if token)
    tokens.update(_normalize_food_search_text(token) for token in food.get("descriptor_tokens", []) if token)
    tokens.update(_tokenize(str(food.get("canonical_search_text") or "")))
    tokens.update(_tokenize(str(food.get("normalized_name") or "")))
    return {token for token in tokens if token}


def _get_food_name_head(food: dict[str, Any]) -> str:
    head = (str(food.get("canonical_name") or "").split(",")[0] or "").strip()
    return _normalize_food_search_text(head)


def _get_food_head_tokens(food: dict[str, Any]) -> set[str]:
    return set(_tokenize(_get_food_name_head(food)))


def _score_candidate(query: str, food: dict[str, Any]) -> float:
    normalized_query = _normalize_food_search_text(query)
    base_tokens = _tokenize(query)
    candidate_tokens = _build_candidate_text_tokens(food)
    candidate_head = _get_food_name_head(food)
    candidate_head_tokens = _get_food_head_tokens(food)
    candidate_descriptor_tokens = set(
        _tokenize(" ".join(str(food.get("canonical_name") or "").split(",")[1:]))
    )

    if not base_tokens:
        return 0.0

    base_matches = [token for token in base_tokens if token in candidate_tokens]
    base_head_matches = [token for token in base_tokens if token in candidate_head_tokens]
    base_descriptor_matches = [token for token in base_tokens if token in candidate_descriptor_tokens]
    has_direct_match_signal = bool(
        base_matches
        or base_head_matches
        or (normalized_query and normalized_query == str(food.get("normalized_name") or ""))
        or (candidate_head and normalized_query and normalized_query in candidate_head)
        or (candidate_head and normalized_query and candidate_head in normalized_query)
    )

    if not has_direct_match_signal:
        return 0.0

    score = 0.0
    if normalized_query and normalized_query == str(food.get("normalized_name") or ""):
        score = 0.95
    elif candidate_head == normalized_query or (
        candidate_head.startswith(normalized_query) and len(candidate_head) < len(normalized_query) + 3
    ):
        score = 0.9
    else:
        score += (len(base_matches) / len(base_tokens)) * 0.72

    if base_head_matches and candidate_head_tokens:
        score += (len(base_head_matches) / max(1, len(candidate_head_tokens))) * 0.15

    if not base_head_matches and base_descriptor_matches and any(token in PLAIN_FOOD_HINTS for token in base_tokens):
        score -= 0.3

    if len(base_tokens) == 1 and len(base_matches) == 1 and len(candidate_tokens) <= 4:
        score += 0.1

    if any(token in PLAIN_FOOD_HINTS for token in base_tokens) and any(
        token in COMPOSITE_PENALTY_TOKENS for token in candidate_tokens
    ):
        score -= 0.25

    descriptor_tokens = [
        token
        for token in candidate_descriptor_tokens
        if token not in COMMON_DESCRIPTOR_WHITELIST and token not in base_tokens
    ]
    if descriptor_tokens:
        score -= min(0.3, len(descriptor_tokens) * 0.12)

    is_head_match = candidate_head == normalized_query or any(
        token == candidate_head and len(token) >= 4 for token in base_tokens
    )
    if is_head_match:
        if not candidate_descriptor_tokens:
            score += 0.15
        else:
            score += 0.08
        if score < 0.82:
            score = max(score, 0.8)

    if len(base_tokens) >= 2 and all(token in candidate_tokens for token in base_tokens):
        score += 0.1

    if food.get("portions_json"):
        score += 0.05

    return _clamp_score(score)


def _load_resolver_foods_catalog() -> list[dict[str, Any]]:
    global _resolver_foods_cache

    now = int(__import__("time").time() * 1000)
    if _resolver_foods_cache and now - int(_resolver_foods_cache.get("loaded_at", 0)) < RESOLVER_FOODS_CACHE_TTL_MS:
        return list(_resolver_foods_cache.get("foods", []))

    supabase = get_supabase_client()
    rows: list[dict[str, Any]] = []

    for start in range(0, 1000000, PAGE_SIZE):
        end = start + PAGE_SIZE - 1
        response = (
            supabase.table("resolver_foods")
            .select(
                "food_id, canonical_name, normalized_name, canonical_tokens, "
                "descriptor_tokens, canonical_search_text, portions_json"
            )
            .order("food_id", desc=False)
            .range(start, end)
            .execute()
        )
        batch = [_map_resolver_food_row(row) for row in (response.data or [])]
        rows.extend(batch)
        if len(batch) < PAGE_SIZE:
            break

    _resolver_foods_cache = {
        "loaded_at": now,
        "foods": rows,
    }
    return rows


def _search_one_query(query: str, limit: int) -> list[dict[str, Any]]:
    foods = _load_resolver_foods_catalog()
    search_candidates = [query, *_fallback_queries(query)]

    def rank_for_query(candidate_query: str) -> list[dict[str, Any]]:
        ranked: dict[str, dict[str, Any]] = {}
        for food in foods:
            score = _score_candidate(candidate_query, food)
            if score <= 0:
                continue

            existing = ranked.get(food["food_id"])
            if existing and existing["score"] >= score:
                continue

            ranked[food["food_id"]] = {
                "food_id": food["food_id"],
                "canonical_name": food["canonical_name"],
                "portion_options": _format_portion_options(food.get("portions_json", [])),
                "portions_json": food.get("portions_json", []),
                "score": score,
            }

        return sorted(
            ranked.values(),
            key=lambda match: (-float(match.get("score", 0.0)), str(match.get("canonical_name") or "")),
        )

    primary_matches = rank_for_query(search_candidates[0])
    if primary_matches and float(primary_matches[0].get("score", 0.0)) >= 0.55:
        return primary_matches[:limit]

    combined_ranked: dict[str, dict[str, Any]] = {}
    for index, candidate_query in enumerate(search_candidates):
        penalty = 0.0 if index == 0 else 0.08 * index
        for match in rank_for_query(candidate_query):
            adjusted_score = _clamp_score(float(match.get("score", 0.0)) - penalty)
            if adjusted_score <= 0:
                continue

            existing = combined_ranked.get(match["food_id"])
            if existing and float(existing["score"]) >= adjusted_score:
                continue

            combined_ranked[match["food_id"]] = {
                **match,
                "score": adjusted_score,
            }

    return sorted(
        combined_ranked.values(),
        key=lambda match: (-float(match.get("score", 0.0)), str(match.get("canonical_name") or "")),
    )[:limit]


@lru_cache(maxsize=1)
def get_supabase_client() -> Client:
    url = os.environ.get("NEXT_PUBLIC_SUPABASE_URL")
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")

    if not url or not key:
        raise ValueError("Supabase URL or service role key is missing from .env.local.")

    return create_client(url, key)


def search_food_catalog(queries: list[str] | str, limit: int = 5) -> dict[str, Any]:
    """Search the resolver_foods catalog for one or more food mentions."""
    raw_queries = [queries] if isinstance(queries, str) else list(queries or [])

    cleaned_queries: list[str] = []
    for query in raw_queries[:5]:
        cleaned = _sanitize_query(query)
        if cleaned and cleaned not in cleaned_queries:
            cleaned_queries.append(cleaned)

    if not cleaned_queries:
        return {
            "status": "error",
            "message": "No valid food queries were provided.",
            "results": [],
        }

    try:
        capped_limit = max(1, min(int(limit), 8))
    except (TypeError, ValueError):
        capped_limit = 5

    try:
        supabase = get_supabase_client()
        results: list[dict[str, Any]] = []

        for query in cleaned_queries:
            matches = _search_one_query(query, capped_limit)
            results.append(
                {
                    "query": query,
                    "matches": matches,
                }
            )

        return {
            "status": "ok",
            "results": results,
        }
    except Exception as error:
        return {
            "status": "error",
            "message": str(error),
            "results": [],
        }


def search_food_database(queries: list[str] | str, limit: int = 5) -> dict[str, Any]:
    """Backward-compatible wrapper around the deterministic catalog search."""
    return search_food_catalog(queries=queries, limit=limit)
