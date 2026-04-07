# KostKalk ADK Chatbot

Dette er en ADK 2.0-basert, forenklet kostanamnesebot som kombinerer:

- en eksplisitt workflow-graf for flyt mellom maltider
- to enkle Gemini-kall per brukerturn nar vi faktisk har et maltid a tolke
- deterministisk oppslag mot `resolver_foods` i Python
- deterministisk state-oppdatering uten LLM-styrt persistering

## Viktige designvalg

- Workflowen bruker vanlige chat-turer i ADK-web i stedet for `RequestInput`, slik at hvert brukersvar kan sendes som en normal melding.
- For maltidsmeldinger gjor workflowen forst ett strukturkall som beskriver selve maltidet, og deretter ett kandidatkall som velger beste matvare og porsjon blant databaseresultater.
- Begge agentkallene korer i `single_turn`-modus med `input_schema` og `output_schema`, men uten verktoy.
- Python-kode gjor ett batchet oppslag mot `resolver_foods`, sender bare kandidater videre til det andre LLM-kallet, og validerer porsjonsvalget deterministisk mot databasen.
- Oppsummeringen genereres deterministisk i Python i stedet for med enda et LLM-kall.

## Kjoring med uv

1. Legg nodvendige nøkler i prosjektets `.env.local`:

- `GOOGLE_API_KEY` eller `VERTEX_API_KEY`
- `NEXT_PUBLIC_SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

2. Synk Python-miljoet for chatbot-prosjektet:

```bash
uv sync --project chatbot
```

3. Start ADK fra prosjektroten, men med chatbot-prosjektets avhengigheter:

```bash
uv run --project chatbot adk web
```

Velg deretter agenten `chatbot` i ADK-webgrensesnittet.

## Flyt i ADK-web

Agenten er laget for vanlig chatflyt:

1. Første brukerturn starter intervjuet og gir sporsmal om frokost.
2. Neste brukerturn beskriver frokosten.
3. Agenten stiller eventuelle presiseringssporsmal eller gar videre til neste maltid.

Dette fungerer direkte i `adk web` uten egen handtering av `RequestInput` eller resume av invokasjoner.

## Nyttige uv-kommandoer

```bash
uv sync --project chatbot
uv run --project chatbot python -m py_compile chatbot/agent.py chatbot/db_tools.py chatbot/__init__.py
uv run --project chatbot adk web
```
