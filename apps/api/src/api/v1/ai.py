from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import cast, select, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import selectinload
import uuid
from datetime import datetime, timedelta
from typing import Optional, List, Dict
from urllib.parse import urlsplit
import re
import unicodedata
import httpx

from src.db.session import get_db
from src.models import (
    Garment,
    Profile,
    StylePreferences,
    RecommendationHistory,
    GarmentImage,
    Shelf,
    ShelfItem,
)
from src.schemas import (
    ParsedEventResponse,
    OutfitRecommendationResponse, RecommendationRequest, RecommendationResponse,
    RecommendationFeedbackRequest,
    GarmentAnalysisRequest, GarmentAnalysisResponse,
    DailyLookResponse,
)
from src.core.security import get_current_user_id
from src.core.config import settings
from src.services import fashion_ai, style_learning
from src.api.v1.weather import forecast_for_event, get_weather_cached

router = APIRouter()


def _normalize(text: str) -> str:
    """Lowercase and strip accents so keyword matching is robust in pt-BR."""
    decomposed = unicodedata.normalize("NFD", text.lower())
    return "".join(char for char in decomposed if unicodedata.category(char) != "Mn")


# Keyword table used to interpret the free-text occasion description. This is a
# deterministic rule engine (no external LLM call); every inference is reported
# back to the client through `assumptions` so the result is auditable.
EVENT_KEYWORDS: Dict[str, List[str]] = {
    "trabalho": [
        "trabalho", "trabalhar", "escritorio", "reuniao", "cliente", "entrevista", "apresentacao",
        "negocios", "corporativo", "office", "expediente", "mentoria", "aula",
    ],
    "festa": [
        "festa", "aniversario", "balada", "casamento", "formatura", "confraternizacao",
        "comemoracao", "clube", "show", "batizado", "cha",
    ],
    "jantar": ["jantar", "restaurante", "encontro", "date", "bar", "happy hour"],
    "casual": [
        "casual", "passeio", "parque", "familia", "amigos", "shopping", "cinema",
        "domingo", "feira", "cafe", "almoco",
    ],
    "esporte": [
        "academia", "treino", "corrida", "esporte", "caminhada", "trilha", "crossfit",
        "futebol", "yoga", "pilates", "bike",
    ],
    "praia": ["praia", "piscina", "mar", "beira"],
    "viagem": ["viagem", "aeroporto", "voo", "estrada", "hotel", "turismo"],
    "igreja": ["igreja", "culto", "missa", "religioso", "oracao"],
    "luto": ["luto", "velorio", "enterro", "funeral", "cemiterio"],
    "formatura": ["black tie", "gala", "premiacao", "red carpet"],
}

EVENT_ALIASES: Dict[str, List[str]] = {
    "trabalho": ["trabalho", "escritorio", "reuniao", "entrevista", "corporativo", "profissional"],
    "festa": ["festa", "festa", "casamento", "aniversario", "social", "noite"],
    "jantar": ["jantar", "romantico", "encontro", "noite", "social"],
    "casual": ["casual", "dia", "weekend", "fim de semana", "passeio", "cotidiano"],
    "esporte": ["esporte", "academia", "treino", "atividade fisica"],
    "praia": ["praia", "piscina", "verao", "sol"],
    "viagem": ["viagem", "deslocamento", "conforto", "aeroporto"],
    "igreja": ["igreja", "cerimonia", "religioso"],
    "luto": ["luto", "sobrio", "discreto"],
    "formatura": ["gala", "black tie", "formal", "cerimonia"],
}

BASE_FORMALITY: Dict[str, int] = {
    "esporte": 1,
    "praia": 1,
    "casual": 3,
    "viagem": 4,
    "jantar": 6,
    "igreja": 6,
    "festa": 7,
    "trabalho": 7,
    "luto": 7,
    "formatura": 10,
}

AVOID_CATEGORIES: Dict[str, List[str]] = {
    "esporte": ["dresses", "outerwear", "jewelry", "eyewear"],
    "praia": ["outerwear", "jewelry"],
    "luto": ["bags", "eyewear"],
}

BREATHABLE_MATERIALS = ["algodao", "linho", "viscose", "modal", "seda", "bambu", "malha"]
HEAVY_MATERIALS = ["la", "couro", "veludo", "camurca", "trico", "moletom", "nylon"]
RAIN_SENSITIVE_MATERIALS = ["seda", "camurca", "veludo", "la"]


def _dress_code_for(formality: int) -> str:
    if formality >= 10:
        return "black tie"
    if formality >= 8:
        return "formal"
    if formality >= 6:
        return "business casual"
    if formality >= 4:
        return "smart casual"
    if formality >= 2:
        return "casual"
    return "esportivo"


def _contains(text: str, keyword: str) -> bool:
    """Whole-word match (plural-tolerant) to avoid substring false positives.

    Without the boundaries, "mar" would match "marrom" and "sol" would match
    "solado", producing wrong occasion classifications.
    """
    return re.search(rf"\b{re.escape(keyword)}s?\b", text) is not None


def parse_event_description(description: str, context: Optional[dict] = None) -> dict:
    """Deterministic pt-BR occasion parser.

    Recognises event type, dress code and target formality from the description
    text, then layers in explicit context (coordinates/weather fields, city) when
    provided. No external model is called; every inference is recorded in
    `assumptions`.
    """
    ctx = context or {}
    text = _normalize(description or "")
    assumptions: List[str] = []
    matched_signals = 0

    # 1. Event type: pick the keyword family with the most hits.
    scores: Dict[str, int] = {}
    for event_type, keywords in EVENT_KEYWORDS.items():
        hits = sum(1 for keyword in keywords if _contains(text, keyword))
        if hits:
            scores[event_type] = hits

    if scores:
        best = max(scores.items(), key=lambda item: (item[1], item[0]))
        event_type = best[0]
        matched_signals += 1
        hit_keywords = [keyword for keyword in EVENT_KEYWORDS[event_type] if _contains(text, keyword)]
        assumptions.append(
            f"Ocasião classificada como \"{event_type}\" a partir de: {', '.join(hit_keywords[:3])}."
        )
    else:
        event_type = "casual"
        assumptions.append(
            "Nenhuma palavra-chave conhecida encontrada; assumido contexto casual."
        )

    formality = BASE_FORMALITY.get(event_type, 5)

    # 2. Explicit formality modifiers override the base value.
    if any(_contains(text, token) for token in ["black tie", "gala", "premiacao", "red carpet"]):
        formality = 10 if _contains(text, "black tie") or _contains(text, "gala") else 9
        matched_signals += 1
        assumptions.append("Código de vestimenta explícito de gala/black tie detectado.")
    elif any(_contains(text, token) for token in ["formal", "arrumad", "social", "elegante", "sobrio"]):
        formality = min(10, formality + 2)
        matched_signals += 1
        assumptions.append("Pedido de traje formal/arrumado: formalidade elevada em 2 pontos.")
    elif any(_contains(text, token) for token in ["despojad", "informal", "relax"]):
        formality = max(1, formality - 2)
        matched_signals += 1
        assumptions.append("Pedido de look despojado/informal: formalidade reduzida em 2 pontos.")
    elif any(_contains(text, token) for token in ["confortavel", "leve", "simples"]):
        formality = max(1, formality - 1)
        matched_signals += 1
        assumptions.append("Pedido de peça leve/confortável: formalidade reduzida em 1 ponto.")

    if any(_contains(text, token) for token in ["esporte", "academia", "treino", "corrida", "futebol"]):
        formality = 1

    # 3. Optional signals.
    day_part = None
    if any(_contains(text, token) for token in ["noite", "noturno", "jantar", "balada"]):
        day_part = "noturno"
        matched_signals += 1
    elif any(_contains(text, token) for token in ["manha", "tarde", "diurno", "almoco"]):
        day_part = "diurno"
        matched_signals += 1
    if day_part:
        assumptions.append(f"Período do dia identificado como {day_part}.")

    if any(_contains(text, token) for token in ["chuva", "chovendo", "garoa"]):
        assumptions.append("Chuva mencionada no pedido: peças sensíveis à água serão penalizadas.")
        matched_signals += 1

    if any(_contains(text, token) for token in ["sol", "calor", "quente"]):
        assumptions.append("Calor mencionado no pedido: preferência por tecidos leves e estações quentes.")
        matched_signals += 1

    # 4. Context (weather / location / explicit overrides).
    if not ctx.get("date"):
        assumptions.append("Horário não informado no pedido; nenhuma restrição de data foi aplicada.")

    weather_context = {
        "temperature": ctx.get("temperature"),
        "condition": ctx.get("condition"),
        "precipitation": ctx.get("precipitation"),
        "wind_speed": ctx.get("wind_speed"),
        "source": "contexto da requisição" if ctx.get("temperature") is not None else None,
    }

    required_categories = ctx.get("required_categories") or ["tops", "bottoms", "footwear"]
    if _contains(text, "vestido") or _contains(text, "dress"):
        required_categories = ["dresses", "footwear"]
        assumptions.append("Vestido citado no pedido: combinação montada em torno de vestido.")

    requirements = {
        "comfort": ctx.get("comfort", 9 if event_type in ("esporte", "viagem") else 6),
        "mobility": ctx.get("mobility", 9 if event_type in ("esporte", "viagem") else 6),
        "warmth": ctx.get("warmth", 3 if event_type in ("praia", "esporte") else 5),
        "formality": formality,
        "style": ctx.get("style", []),
        "avoid_styles": ctx.get("avoid_styles", []),
        "required_categories": required_categories,
        "avoid_categories": AVOID_CATEGORIES.get(event_type, []),
        "event_type": event_type,
        "day_part": day_part,
        "aliases": EVENT_ALIASES.get(event_type, []),
    }

    confidence = min(0.9, 0.45 + 0.15 * matched_signals)

    return {
        "event_type": event_type,
        "date_time": ctx.get("date"),
        "location": {
            "city": ctx.get("city"),
            "country": ctx.get("country", "Brasil"),
            "is_indoor": ctx.get("is_indoor"),
        },
        "dress_code": _dress_code_for(formality),
        "formality": formality,
        "weather": weather_context,
        "requirements": requirements,
        "assumptions": assumptions,
        "confidence": confidence,
    }


def _formality_fit(value: int, target: int) -> float:
    """1.0 when the garment matches the target formality, 0 below 5 levels apart."""
    return max(0.0, 1.0 - abs(value - target) / 5.0)


def _occasion_fit(garment: Garment, aliases: List[str]) -> float:
    garment_occasions = [_normalize(occasion) for occasion in (garment.occasions or [])]
    if any(alias in occasion or occasion in alias for alias in aliases for occasion in garment_occasions):
        return 1.0
    if garment_occasions:
        return 0.55
    return 0.4


def _style_fit(garment: Garment, style_prefs: Optional[StylePreferences]) -> float:
    garment_style = _normalize(garment.style or "")
    if style_prefs is not None:
        preferred = [_normalize(style) for style in (style_prefs.preferred_styles or [])]
        avoided = [_normalize(style) for style in (style_prefs.avoided_styles or [])]
        if garment_style and garment_style in preferred:
            return 1.0
        if garment_style and garment_style in avoided:
            return 0.2
        color = _normalize(garment.primary_color or "")
        if color and color in {_normalize(value) for value in (style_prefs.avoided_colors or [])}:
            return 0.2
        if color and color in {_normalize(value) for value in (style_prefs.favorite_colors or [])}:
            return 0.9
    return 0.75 if garment_style else 0.6


def _weather_fit(garment: Garment, temperature: Optional[float], precipitation: Optional[float]) -> float:
    """Fit between the garment and the observed weather. 0.5 means 'unknown'."""
    season = garment.season or "all_season"
    material = _normalize(garment.material or "")
    description = _normalize(f"{garment.name} {garment.subcategory or ''} {material} {' '.join(garment.tags or [])}")
    fit = 0.6

    if temperature is None:
        fit = 0.5
    elif temperature >= 27:
        if season in ("summer", "all_season"):
            fit = 1.0
        elif season == "spring":
            fit = 0.8
        elif season == "autumn":
            fit = 0.5
        else:
            fit = 0.25
        if any(token in material for token in HEAVY_MATERIALS):
            fit = min(fit, 0.4)
        if garment.category == "outerwear":
            fit = min(fit, 0.3)
        if garment.category in ("bottoms", "footwear") and re.search(r"bermuda|short|sandalia|chinelo", description):
            fit += 0.12
    elif temperature >= 18:
        if season in ("all_season", "spring", "autumn"):
            fit = 1.0
        elif season == "summer":
            fit = 0.9
        else:
            fit = 0.6
    else:
        if season in ("winter", "autumn", "all_season"):
            fit = 1.0
        elif season == "spring":
            fit = 0.7
        else:
            fit = 0.3
        if any(token in material for token in BREATHABLE_MATERIALS) and garment.category in ("tops", "dresses"):
            fit = min(fit, 0.6)
        if garment.category in ("bottoms", "footwear") and re.search(r"bermuda|short|sandalia|chinelo", description):
            fit = min(fit, 0.3)

    if precipitation and precipitation > 0 and any(
        token in material for token in RAIN_SENSITIVE_MATERIALS
    ):
        fit -= 0.25
    if precipitation:
        if garment.category in ("outerwear", "footwear") and "impermeavel" in description:
            fit = max(fit, 0.95)
        elif garment.category == "footwear" and re.search(r"sandalia|chinelo|camurca|lona", description):
            fit = min(fit, 0.25)

    return max(0.0, min(1.0, fit))


def _color_harmony(garments: List[Garment]) -> float:
    neutrals = {"preto", "branco", "cinza", "bege", "off white", "marinho"}
    colors = {
        _normalize(garment.primary_color or "")
        for garment in garments
        if garment.primary_color
    }
    strong_colors = {color for color in colors if color and color not in neutrals}
    if not colors:
        return 0.5
    if len(strong_colors) <= 1:
        return 1.0
    if len(strong_colors) == 2:
        return 0.75
    return 0.5


def _color_is_neutral(garment: Garment) -> bool:
    return _normalize(garment.primary_color or "") in {
        "preto", "branco", "cinza", "cinza claro", "cinza escuro", "bege", "off white", "azul marinho",
    }


def _comfort_fit(garment: Garment) -> float:
    material = _normalize(garment.material or "")
    score = 0.85 if garment.formality <= 5 else 0.7
    if any(token in material for token in BREATHABLE_MATERIALS):
        score += 0.1
    if any(token in material for token in HEAVY_MATERIALS):
        score -= 0.05
    if garment.condition in ("worn", "damaged"):
        score -= 0.1
    return max(0.0, min(1.0, score))


def generate_recommendations(
    parsed_event: dict,
    garments: List[Garment],
    style_prefs: Optional[StylePreferences],
    weather: Optional[dict],
    max_recommendations: int = 5
) -> List[dict]:
    """Deterministic outfit builder.

    Every suggestion is composed only from garments that exist in the user's
    wardrobe. Scores are computed from measurable signals (formality distance,
    occasion tags, season vs. temperature, colour spread and material), so the
    numbers reported to the UI are meaningful rather than decorative.
    """
    requirements = parsed_event["requirements"]
    formality_target = requirements["formality"]
    aliases = requirements.get("aliases", [])
    avoid_categories = set(requirements.get("avoid_categories", []))
    required_categories = requirements.get("required_categories", ["tops", "bottoms", "footwear"])

    current = (weather or {}).get("current") if weather else None
    current = current or parsed_event.get("weather") or {}
    temperature = current.get("apparent_temperature")
    if temperature is None:
        temperature = current.get("temperature")
    precipitation = current.get("precipitation")
    if (current.get("precipitation_probability") or 0) >= 45:
        precipitation = max(precipitation or 0, 0.1)
    condition_description = current.get("condition_description") if current else None
    daily = (weather or {}).get("daily") or []
    if temperature is None and daily:
        day = daily[0]
        if day.get("temperature_max") is not None and day.get("temperature_min") is not None:
            temperature = (day["temperature_max"] + day["temperature_min"]) / 2
    if precipitation is None and daily and daily[0].get("precipitation_sum") is not None:
        precipitation = daily[0]["precipitation_sum"]
    thermal_preference = requirements.get("thermal_preference")
    if thermal_preference == "hot":
        temperature = max(temperature if temperature is not None else 0, 27)
    elif thermal_preference == "cold":
        temperature = min(temperature if temperature is not None else 100, 17)
    if requirements.get("expects_rain"):
        precipitation = max(precipitation or 0, 0.1)

    candidates = [garment for garment in garments if not garment.is_archived]
    preferred_ids = set(requirements.get("preferred_ids", []))
    avoided_ids = set(requirements.get("avoided_ids", []))
    preferred_terms = requirements.get("preferred_terms", {})
    requested_style = requirements.get("style_request")
    pinned_ids = set(requirements.get("pinned_ids", []))
    collection_ids = set(requirements.get("collection_ids", []))
    excluded_looks = {frozenset(ids) for ids in requirements.get("excluded_looks", [])}
    affinity = requirements.get("feedback_affinity", {})
    previous_colors = set(requirements.get("previous_colors", []))
    candidates = [g for g in candidates if str(g.id) not in avoided_ids]
    if avoid_categories:
        candidates = [g for g in candidates if g.category not in avoid_categories]
    if not candidates:
        return []

    by_category: Dict[str, List[Garment]] = {}
    for garment in candidates:
        by_category.setdefault(garment.category, []).append(garment)

    def rank(garment: Garment) -> float:
        metadata = _normalize(f"{garment.name} {garment.subcategory or ''} {garment.style or ''} {garment.primary_color or ''}")
        term = preferred_terms.get(garment.category)
        style_signal = float(bool(requested_style and requested_style in metadata))
        if requested_style == "discreto":
            if not garment.pattern or _normalize(garment.pattern) in {"liso", "solid"}:
                style_signal = 1.0 if _color_is_neutral(garment) else 0.35
        return (
            0.30 * _formality_fit(garment.formality, formality_target)
            + 0.19 * _occasion_fit(garment, aliases)
            + 0.32 * _weather_fit(garment, temperature, precipitation)
            + 0.10 * _style_fit(garment, style_prefs)
            + 0.04 / (1 + (garment.wear_count or 0))
            + 0.35 * style_signal
            + 1.0 * bool(term and term in metadata)
            + 2.0 * (str(garment.id) in preferred_ids)
            + 0.25 * (str(garment.id) in collection_ids)
            + 0.055 * sum(affinity.get(key, 0) for key in style_learning.keys(garment))
            - 0.30 * (_normalize(garment.primary_color or "") in previous_colors)
        )

    for category in by_category:
        by_category[category].sort(key=lambda garment: (-rank(garment), str(garment.id)))
        pinned = [garment for garment in by_category[category] if str(garment.id) in pinned_ids]
        if pinned:
            by_category[category] = pinned
        elif term := preferred_terms.get(category):
            by_category[category] = [
                garment for garment in by_category[category]
                if any(term in _normalize(field) for field in (garment.name, garment.subcategory or ""))
            ]

    # A dress replaces the tops+bottoms pair when the description calls for one.
    layer_plan: List[tuple] = []
    if "dresses" in required_categories or (by_category.get("dresses") and not (by_category.get("tops") and by_category.get("bottoms"))):
        layer_plan.append(("dress", "dresses"))
    else:
        layer_plan.append(("base", "tops"))
        layer_plan.append(("bottom", "bottoms"))
    layer_plan.append(("footwear", "footwear"))
    coldest = current.get("min_apparent_temperature")
    if coldest is None:
        coldest = temperature
    outerwear_requested = any(str(g.id) in preferred_ids | pinned_ids for g in by_category.get("outerwear", []))
    if (coldest is not None and coldest < 19) or precipitation or outerwear_requested:
        layer_plan.append(("outerwear", "outerwear"))
    for category, layer in (("accessories", "accessory_body"), ("jewelry", "accessory_body"),
                            ("bags", "bag"), ("eyewear", "eyewear"), ("headwear", "accessory_head")):
        pool = by_category.get(category, [])
        if pool and (any(str(g.id) in preferred_ids | pinned_ids for g in pool)
                     or abs(pool[0].formality - formality_target) <= 2):
            layer_plan.append((layer, category))

    plans: list[tuple[list[Garment], float]] = [([], 0.0)]
    missing = [category for _, category in layer_plan if not by_category.get(category)
               and category not in {"outerwear"}]
    for _, category in layer_plan:
        pool = by_category.get(category, [])
        if not pool:
            continue
        options = []
        for chosen, _ in plans:
            for garment in pool[:max(12, max_recommendations + len(excluded_looks))]:
                combination = [*chosen, garment]
                patterns = sum(bool(g.pattern and _normalize(g.pattern) not in {"liso", "solid", "sem estampa"})
                               for g in combination)
                fit = sum(rank(g) for g in combination) + 0.50 * _color_harmony(combination)
                options.append((combination, fit - 0.10 * max(0, patterns - 1)))
        plans = sorted(options, key=lambda option: option[1], reverse=True)[:max(30, max_recommendations + len(excluded_looks))]

    recommendations: List[dict] = []
    layer_by_category = {category: layer for layer, category in layer_plan}
    for chosen, _ in plans:
        if len(recommendations) == max_recommendations:
            break
        if not chosen or frozenset(str(g.id) for g in chosen) in excluded_looks:
            continue
        items: List[dict] = []
        for garment in chosen:
            layer = layer_by_category[garment.category]
            pool = by_category[garment.category]

            fit = _formality_fit(garment.formality, formality_target)
            details = []
            if str(garment.id) in preferred_ids:
                details.append("Você pediu para incluir esta peça.")
            elif fit >= 0.7:
                details.append("A formalidade da peça combina com a ocasião.")
            if garment.primary_color and _color_is_neutral(garment):
                details.append(f"O tom {garment.primary_color} funciona como base para as outras cores.")
            if precipitation and any("impermeavel" in _normalize(value) for value in (
                garment.name, garment.material or "", *(garment.tags or []),
            )):
                details.append("A impermeabilidade foi indicada no cadastro, o que ajuda com a previsão de chuva.")
            elif temperature is not None and _weather_fit(garment, temperature, precipitation) >= 0.8:
                details.append("A estação ou o material informado se adequa à faixa de temperatura considerada.")
            if not details:
                details.append("É uma das opções disponíveis para esta parte do look.")

            items.append({
                "garment_id": str(garment.id),
                "layer": layer,
                "reasoning": " ".join(details),
                "confidence": round(max(0.2, min(0.95, 0.4 + 0.5 * fit)), 2),
                "alternatives": [
                    str(alternative.id)
                    for alternative in pool
                    if alternative.id != garment.id
                ][:3],
            })

        if not items:
            continue

        occasion_match = sum(_occasion_fit(g, aliases) for g in chosen) / len(chosen)
        formality_match = sum(_formality_fit(g.formality, formality_target) for g in chosen) / len(chosen)
        weather_scores = [_weather_fit(g, temperature, precipitation) for g in chosen]
        weather_match = sum(weather_scores) / len(weather_scores)
        style_match = sum(_style_fit(g, style_prefs) for g in chosen) / len(chosen)
        color_harmony = _color_harmony(chosen)
        comfort_score = sum(_comfort_fit(g) for g in chosen) / len(chosen)

        score = 100 * (
            0.3 * occasion_match
            + 0.2 * formality_match
            + 0.2 * weather_match
            + 0.15 * color_harmony
            + 0.1 * style_match
            + 0.05 * comfort_score
        )

        warnings: List[str] = []
        formality_gap = min(abs(g.formality - formality_target) for g in chosen)
        if formality_gap > 2:
            warnings.append(
                f"Nenhuma peça do acervo está a menos de 2 pontos da formalidade alvo "
                f"({formality_target}/10)."
            )
        if not weather and not thermal_preference:
            warnings.append("Sem temperatura meteorológica para esta combinação.")
        if missing:
            warnings.append(
                "Categorias sem peças disponíveis: " + ", ".join(sorted(set(missing))) + "."
            )
        if any(score <= 0.3 for score in weather_scores) and (temperature is not None or precipitation):
            warnings.append("Algumas peças têm compatibilidade baixa com as condições consideradas.")

        reasoning_parts = [
            f"Formalidade alvo {formality_target}/10 (código \"{parsed_event.get('dress_code')}\")",
            f"ocasião \"{parsed_event.get('event_type')}\"",
        ]
        if weather and temperature is not None:
            reasoning_parts.append(
                f"clima {round(temperature)}°C"
                + (f" ({condition_description})" if condition_description else "")
            )
        reasoning_parts.append(f"{len({g.primary_color for g in chosen if g.primary_color})} cor(es) na combinação")
        description = (
            f"Combinação de {len(chosen)} peça(s) do seu guarda-roupa — "
            + "; ".join(reasoning_parts)
            + "."
        )

        recommendations.append({
            "id": str(uuid.uuid4()),
            "name": f"Look {len(recommendations) + 1} para {parsed_event.get('event_type', 'a ocasião')}",
            "description": description,
            "items": items,
            "score": round(score, 1),
            "occasion_match": round(occasion_match * 100, 1),
            "weather_match": round(weather_match * 100, 1),
            "style_match": round(style_match * 100, 1),
            "color_harmony": round(color_harmony * 100, 1),
            "comfort_score": round(comfort_score * 100, 1),
            "missing_categories": sorted(set(missing)),
            "warnings": warnings,
            "reasoning": " ".join(filter(None, (
                "A paleta mantém os tons próximos ou usa cores neutras como base." if color_harmony >= 0.9 else None,
                "A combinação distribui os níveis de formalidade entre as peças disponíveis.",
            ))),
        })

    return recommendations


def _item_ids(recommendation: dict) -> frozenset[str]:
    return frozenset(item["garment_id"] for item in recommendation["items"])


def _garment_context(garment: Garment) -> dict:
    fields = ("name", "category", "subcategory", "custom_category", "primary_color", "secondary_colors", "pattern",
              "material", "cut", "season", "style", "occasions", "formality", "condition", "tags",
              "wear_count", "is_favorite", "last_worn_at")
    return {"id": str(garment.id), **{field: getattr(garment, field, None) for field in fields}}


def _occasion_start(turns: list[str], forecast: Optional[dict]) -> Optional[datetime]:
    observed = ((forecast or {}).get("current") or {}).get("observed_at")
    if not observed:
        return None
    local_now = datetime.fromisoformat(observed)
    for turn in reversed(turns):
        text = _normalize(turn)
        hour = re.search(r"\b(?:as )?([01]?\d|2[0-3])(?:h([0-5]\d)?|:([0-5]\d))\b", text)
        day_offset = 2 if _contains(text, "depois de amanha") else int(_contains(text, "amanha"))
        period = next((time for key, time in (("noite", 19), ("jantar", 19), ("manha", 9),
                                                   ("tarde", 15), ("almoco", 12))
                       if _contains(text, key)), None)
        if hour:
            start = local_now.replace(hour=int(hour[1]), minute=int(hour[2] or hour[3] or 0))
        elif period is not None:
            start = local_now.replace(hour=period, minute=0)
        elif day_offset:
            start = local_now.replace(hour=12, minute=0)
        else:
            continue
        start = start.replace(second=0, microsecond=0) + timedelta(days=day_offset)
        return start if start > local_now else local_now
    return None


def _local_revision(parsed: dict, turns: list[str], previous: set[str], garments: list[Garment]) -> None:
    requirements = parsed["requirements"]
    preferred = {}
    avoided = set()
    terms = {}
    style = None
    changed = set()
    formality = requirements["formality"]
    substitutions = {
        "bermuda": "bottoms", "saia": "bottoms", "calca": "bottoms", "short": "bottoms",
        "camiseta": "tops", "camisa": "tops", "tenis": "footwear", "bota": "footwear",
        "vestido": "dresses", "jaqueta": "outerwear", "casaco": "outerwear",
    }
    for description in turns:
        text = _normalize(description)
        if "mais formal" in text:
            formality = min(10, formality + 2)
        elif "mais casual" in text or "menos formal" in text:
            formality = max(1, formality - 2)
        if _contains(text, "discreto") or _contains(text, "discreta"):
            style = "discreto"
        if "1980" in text or "anos 80" in text:
            style = "80"
        if any(_contains(text, word) for word in ("quente", "calor")):
            requirements["thermal_preference"] = "hot"
        if any(_contains(text, word) for word in ("frio", "fria")):
            requirements["thermal_preference"] = "cold"
        if any(_contains(text, word) for word in ("chuva", "chovendo", "garoa")):
            requirements["expects_rain"] = True
        if " por " in text and _contains(text, "troque"):
            replacement = text.split(" por ", 1)[1]
            for term, category in substitutions.items():
                if _contains(replacement, term):
                    terms[category] = term
                    changed.add(category)
                    if category == "dresses":
                        requirements["required_categories"] = ["dresses", "footwear"]
                    elif category in {"tops", "bottoms"}:
                        requirements["required_categories"] = ["tops", "bottoms", "footwear"]
                    break
        negated = re.search(r"\b(?:sem|retire|tire|evite|muito quente para)\b", text)
        for garment in sorted(garments, key=lambda item: len(item.name), reverse=True):
            name = _normalize(garment.name).strip()
            color = _normalize(garment.primary_color or "")
            subtype = _normalize(garment.subcategory or "")
            short_match = color and any(
                word in name or word in subtype
                for word, category in substitutions.items()
                if category == garment.category and _contains(text, f"{word} {color}")
            )
            if not (len(name) >= 3 and _contains(text, name) or short_match):
                continue
            if negated:
                avoided.add(str(garment.id))
                if preferred.get(garment.category) == str(garment.id):
                    preferred.pop(garment.category)
            else:
                preferred[garment.category] = str(garment.id)
                avoided.discard(str(garment.id))
                if garment.category == "dresses":
                    requirements["required_categories"] = ["dresses", "footwear"]
                elif garment.category in {"tops", "bottoms"}:
                    requirements["required_categories"] = ["tops", "bottoms", "footwear"]
            changed.add(garment.category)
            break
        if negated and any(_contains(text, word) for word in ("jaqueta", "casaco", "sobreposicao")):
            changed.add("outerwear")
            if " por " not in text:
                avoided.update(str(g.id) for g in garments if g.category == "outerwear")
    requirements.update(preferred_ids=list(preferred.values()), avoided_ids=list(avoided),
                        preferred_terms=terms, style_request=style, formality=formality)
    parsed.update(formality=formality, dress_code=_dress_code_for(formality))
    latest = _normalize(turns[-1])
    if "outras cores" in latest or "cores diferentes" in latest:
        requirements["previous_colors"] = sorted({
            _normalize(g.primary_color) for g in garments if str(g.id) in previous and g.primary_color
        })
    if previous and any(_contains(latest, word) for word in ("troque", "substitua", "use", "retire", "tire", "sem")):
        if {"tops", "bottoms", "dresses"} & changed:
            changed.add("dresses")
        requirements["pinned_ids"] = [str(g.id) for g in garments if str(g.id) in previous and g.category not in changed]


def _model_looks(answer: fashion_ai.Consultation, parsed: dict, garments: list[Garment],
                 style_prefs: Optional[StylePreferences], weather: Optional[dict], maximum: int) -> list[dict]:
    by_id = {item.id: item for item in garments}
    seen = {frozenset(ids) for ids in parsed["requirements"].get("excluded_looks", [])}
    recommendations = []
    for look in answer.looks:
        ids = [item.id for item in look.items]
        if len(set(ids)) != len(ids) or any(item_id not in by_id for item_id in ids):
            continue
        selected = [by_id[item_id] for item_id in ids]
        categories = {garment.category for garment in selected}
        signature = frozenset(str(item_id) for item_id in ids)
        if len(categories) != len(selected) or signature in seen or "other" in categories:
            continue
        if "dresses" in categories and categories & {"tops", "bottoms"}:
            continue
        requirements = {
            **parsed["requirements"], "avoid_categories": [], "avoided_ids": [],
            "pinned_ids": list(signature), "preferred_terms": {},
            "required_categories": ["dresses", "footwear"] if "dresses" in categories else ["tops", "bottoms", "footwear"],
        }
        results = generate_recommendations({**parsed, "requirements": requirements}, selected, style_prefs, weather, 1)
        if not results or _item_ids(results[0]) != signature:
            continue
        recommendation = results[0]
        proposed = {str(item.id): item for item in look.items}
        for item in recommendation["items"]:
            details = proposed[item["garment_id"]]
            item["reasoning"] = details.reasoning
            item["alternatives"] = list(dict.fromkeys(
                str(candidate) for candidate in details.alternatives
                if candidate in by_id and candidate not in ids
                and by_id[candidate].category == by_id[details.id].category
            ))
        recommendation.update(name=look.name, description=look.explanation, reasoning=look.explanation)
        recommendations.append(recommendation)
        seen.add(signature)
        if len(recommendations) >= maximum:
            break
    return recommendations


def _add_real_photos(recommendations: list[dict], garments: list[Garment], include_alternatives: bool = True) -> None:
    by_id = {str(item.id): item for item in garments}
    for look in recommendations:
        for item in look["items"]:
            garment = by_id[item["garment_id"]]
            photo = next((image for image in garment.images if image.is_primary), next(iter(garment.images), None))
            item["garment_name"] = garment.name
            item["photo_url"] = (photo.thumbnail_url or photo.url) if photo else None
            if not include_alternatives:
                item["alternatives"] = []


@router.post("/recommend", response_model=RecommendationResponse)
async def get_recommendations(
    request: RecommendationRequest,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
):
    user_id = uuid.UUID(current_user_id)
    garments = list((await db.scalars(
        select(Garment).where(Garment.user_id == user_id, Garment.is_archived.is_(False))
        .options(selectinload(Garment.images))
    )).all())
    description = request.event.description.strip()
    if len(description) < 5:
        raise HTTPException(status_code=422, detail="Descreva a ocasião ou mudança em pelo menos 5 caracteres.")
    ctx = dict(request.event.context or {})
    turns = [description]
    previous_ids: set[str] = set()
    shown: list[list[str]] = []
    if request.previous_history_id:
        previous = await db.scalar(select(RecommendationHistory).where(
            RecommendationHistory.id == request.previous_history_id, RecommendationHistory.user_id == user_id,
        ))
        if not previous:
            raise HTTPException(status_code=404, detail="Conversa não encontrada.")
        stored = previous.parsed_event.get("conversation", {})
        shown = stored.get("shown", [])[-40:]
        turns = stored.get("turns") or [previous.event_description]
        if not request.regenerate:
            turns = [turns[0], *turns[1:][-6:], description]
        saved_context = {key: value for key, value in stored.get("context", {}).items()
                         if key not in {"latitude", "longitude", "city", "country"}}
        ctx = {**saved_context, **ctx}
        old_looks = previous.recommendations or []
        previous_look = next((look for look in old_looks if look["id"] == str(request.previous_recommendation_id)), None)
        if request.previous_recommendation_id and not previous_look:
            raise HTTPException(status_code=422, detail="O look indicado não pertence a esta conversa.")
        previous_look = previous_look or (old_looks[0] if old_looks else None)
        if previous_look:
            previous_ids = set(_item_ids(previous_look))
        if request.regenerate or re.search(r"nao gostei|algo parecido|outr[oa] (?:look|opcao|combinacao)", _normalize(description)):
            shown = [*shown, *[list(_item_ids(look)) for look in old_looks]][-40:]

    style_prefs = await db.scalar(select(StylePreferences).where(StylePreferences.user_id == user_id))
    profile = await db.scalar(select(Profile).where(Profile.user_id == user_id))
    affinity = await style_learning.signals(db, user_id, garments, profile)
    if request.use_weather and (ctx.get("latitude") is None or ctx.get("longitude") is None):
        if profile and profile.latitude is not None and profile.longitude is not None:
            ctx.update(latitude=profile.latitude, longitude=profile.longitude, city=profile.default_city,
                       country=profile.default_country)
    full_forecast = None
    if request.use_weather and ctx.get("latitude") is not None and ctx.get("longitude") is not None:
        try:
            latitude, longitude = float(ctx["latitude"]), float(ctx["longitude"])
            if not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
                raise ValueError
            full_forecast, _ = await get_weather_cached(db, latitude, longitude, ctx.get("city"), ctx.get("country"))
        except (httpx.HTTPError, TypeError, ValueError, KeyError):
            pass

    starts_at = request.starts_at
    if starts_at is None and (stored_date := ctx.get("date")):
        try:
            starts_at = datetime.fromisoformat(stored_date)
        except (TypeError, ValueError):
            ctx.pop("date", None)
    duration = request.duration_hours or ctx.get("duration_hours") or 4
    if not isinstance(duration, int) or not 1 <= duration <= 24:
        duration = 4
    parsed = parse_event_description(turns[0], ctx)
    _local_revision(parsed, turns, previous_ids if not request.regenerate else set(), garments)
    if "algo parecido" in _normalize(description):
        parsed["requirements"]["preferred_ids"] = sorted(previous_ids)
    parsed["requirements"]["feedback_affinity"] = affinity
    collections: dict[str, list[str]] = {}
    for name, garment_id in await db.execute(
        select(Shelf.name, ShelfItem.garment_id).join(ShelfItem).where(Shelf.user_id == user_id)
    ):
        collections.setdefault(name, []).append(str(garment_id))
    text = _normalize(" ".join(turns))
    parsed["requirements"]["collection_ids"] = [
        garment_id for name, garment_ids in collections.items()
        if len(name.strip()) >= 3 and _contains(text, _normalize(name))
        for garment_id in garment_ids
    ]
    if request.preferred_garment_id:
        preferred = next((item for item in garments if item.id == request.preferred_garment_id), None)
        if not preferred:
            raise HTTPException(status_code=404, detail="A alternativa não está mais disponível no guarda-roupa.")
        requirements = parsed["requirements"]
        requirements["preferred_ids"] = [str(preferred.id)]
        requirements["pinned_ids"] = [
            str(preferred.id),
            *[str(item.id) for item in garments if str(item.id) in previous_ids and item.category != preferred.category],
        ]
        requirements["avoided_ids"] = [item for item in requirements["avoided_ids"] if item != str(preferred.id)]
    parsed["requirements"]["excluded_looks"] = shown
    provider, model = "local", "wardrobe-rules"
    answer = None
    if garments and fashion_ai.configured() and request.preferred_garment_id is None:
        forecast = full_forecast or {}
        try:
            answer = await fashion_ai.consult({
                "turns": turns,
                "reference_look": sorted(previous_ids),
                "excluded_looks": shown,
                "max_looks": request.max_recommendations,
                "starts_at": starts_at,
                "duration_hours": duration,
                "weather": {"location": {key: value for key, value in (forecast.get("location") or {}).items()
                                          if key in {"city", "country", "timezone"}}, "current": forecast.get("current"),
                            "hourly": [{key: hour.get(key) for key in ("time", "apparent_temperature",
                                "precipitation_probability", "condition")} for hour in forecast.get("hourly", [])]},
                "now": (forecast.get("current") or {}).get("observed_at") or datetime.utcnow().isoformat(),
                "preferences": {key: getattr(style_prefs, key) for key in
                                ("preferred_styles", "avoided_styles", "favorite_colors", "avoided_colors", "fit_preference")
                                if style_prefs is not None and hasattr(style_prefs, key)},
                "wardrobe": [_garment_context(garment) for garment in garments],
                "feedback_affinity": affinity,
                "collections": collections,
            })
        except fashion_ai.FashionAIUnavailable:
            parsed["assumptions"].append("O provedor de IA está temporariamente indisponível. Usei os critérios locais do acervo.")
    else:
        parsed["assumptions"].append("Consulta processada pelos critérios locais do acervo.")

    if answer:
        starts_at = request.starts_at or answer.starts_at or starts_at
        duration = request.duration_hours or answer.duration_hours or duration
        parsed.update(event_type=answer.event_type, formality=answer.formality,
                      dress_code=_dress_code_for(answer.formality))
        parsed["requirements"].update(formality=answer.formality, aliases=[answer.event_type])
    starts_at = starts_at or _occasion_start(turns, full_forecast)
    event_forecast = forecast_for_event(full_forecast, starts_at, duration)
    parsed["date_time"] = starts_at.isoformat() if starts_at else None
    if event_forecast:
        current = event_forecast["current"]
        parsed["weather"] = {**parsed["weather"], **current, "source": event_forecast.get("source")}
        if event_forecast.get("stale"):
            parsed["assumptions"].append("Previsão obtida da última atualização disponível em cache.")
        elif starts_at:
            parsed["assumptions"].append(f"Previsão consultada para um compromisso de {duration} h.")
    elif request.use_weather:
        parsed["assumptions"].append("Sem previsão disponível para a localização e o horário informados.")

    recommendations = _model_looks(answer, parsed, garments, style_prefs, event_forecast, request.max_recommendations) if answer else []
    if recommendations:
        provider, model = "openai", settings.OPENAI_MODEL
    else:
        if answer:
            parsed["assumptions"].append("Usei os critérios locais para montar uma combinação válida com o acervo.")
        recommendations = generate_recommendations(parsed, garments, style_prefs, event_forecast, request.max_recommendations)
    if not garments:
        parsed["assumptions"].append("Seu guarda-roupa está vazio. Para começar, cadastre um vestido ou partes de cima e de baixo, além de calçados.")
    elif not recommendations:
        parsed["assumptions"].append("O acervo não oferece outra combinação que atenda a este pedido.")

    _add_real_photos(recommendations, garments, request.include_alternatives)
    ctx.update(date=parsed["date_time"], duration_hours=duration)
    history = RecommendationHistory(
        user_id=user_id, event_description=description,
        parsed_event={**parsed, "conversation": {"turns": turns, "context": ctx, "shown": shown}},
        weather_data=event_forecast, recommendations=recommendations, provider=provider, model=model,
    )
    db.add(history)
    await db.flush()
    shopping_suggestions = []
    shopping_request = _normalize(description)
    shopping_opt_in = re.search(
        r"(?:quero|mande|de|mostre|inclua) sugest(?:ao|oes) de compras?|"
        r"o que (?:posso |devo )?comprar|sugira (?:uma |algumas )?compras",
        shopping_request,
    )
    if shopping_opt_in and not re.search(r"\b(?:nao quero|sem) (?:comprar|sugestoes de compra)", shopping_request):
        ideas = {
            "tops": "Uma parte de cima lisa em cor neutra ajuda a combinar com mais partes de baixo.",
            "bottoms": "Uma parte de baixo de corte reto é uma base versátil para as peças de cima.",
            "dresses": "Um vestido liso de corte simples pode servir para várias ocasiões com acessórios diferentes.",
            "footwear": "Um calçado confortável e de cor neutra amplia as combinações.",
            "outerwear": "Uma sobreposição leve e resistente à água é útil em dias de tempo variável.",
        }
        missing = recommendations[0]["missing_categories"] if recommendations else parsed["requirements"]["required_categories"]
        shopping_suggestions = [ideas[category] for category in missing if category in ideas]
        if not shopping_suggestions:
            shopping_suggestions.append("Seu acervo cobre as categorias necessárias para este look. Se quiser comprar, procure uma peça que também combine com os itens que você usa mais.")
    return RecommendationResponse(
        recommendations=recommendations, parsed_event=parsed, generated_at=datetime.utcnow(),
        provider=provider, model=model, history_id=history.id, shopping_suggestions=shopping_suggestions,
    )


@router.get("/daily-look", response_model=DailyLookResponse)
async def get_daily_look(
    latitude: Optional[float] = Query(None, ge=-90, le=90),
    longitude: Optional[float] = Query(None, ge=-180, le=180),
    city: Optional[str] = Query(None, max_length=100),
    temperature_c: Optional[float] = Query(None, ge=-60, le=60),
    exclude: Optional[str] = Query(None, max_length=2000, description="CSV de ids de peças já exibidas"),
    shown: Optional[str] = Query(None, max_length=6000, description="Combinações já exibidas"),
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
):
    """Look automático do dia para o painel: clima real + peças do acervo.

    - Localização: coordenadas explícitas > salva no perfil > nenhuma.
    - `exclude` valida ids (formato e dono) para a ação "outras sugestões".
    - Clima é aprimoramento: falha dele nunca bloqueia a sugestão.
    """
    user_uuid = uuid.UUID(current_user_id)

    # --- Validação de ids: formato e pertencimento ao usuário ---
    excluded_ids: set = set()
    if exclude:
        for chunk in exclude.split(","):
            raw_id = chunk.strip()
            if not raw_id:
                continue
            try:
                excluded_ids.add(uuid.UUID(raw_id))
            except ValueError:
                raise HTTPException(status_code=422, detail=f"Id de peça inválido: '{raw_id}'.")
        if excluded_ids:
            owned = await db.execute(
                select(Garment.id).where(Garment.user_id == user_uuid, Garment.id.in_(excluded_ids))
            )
            missing = excluded_ids - set(owned.scalars().all())
            if missing:
                raise HTTPException(
                    status_code=400,
                    detail="Peça fora do seu guarda-roupa: "
                    + ", ".join(sorted(str(item) for item in missing))
                    + ".",
                )

    # --- Acervo real do usuário (nunca inventa peça) ---
    result = await db.execute(
        select(Garment)
        .where(Garment.user_id == user_uuid, Garment.is_archived.is_(False))
        .options(selectinload(Garment.images))
    )
    garments = list(result.scalars().all())
    if not garments:
        raise HTTPException(status_code=400, detail="Adicione peças ao seu guarda-roupa primeiro.")

    notes: List[str] = []
    if excluded_ids:
        remaining = [g for g in garments if g.id not in excluded_ids]
        if remaining:
            garments = remaining
        else:
            notes.append("Todas as peças já foram sugeridas: repetindo combinações possíveis.")

    # --- Localização: explícita > salva no perfil > nenhuma ---
    profile = (
        await db.execute(select(Profile).where(Profile.user_id == user_uuid))
    ).scalar_one_or_none()

    location_source = "none"
    if latitude is not None and longitude is not None:
        latitude, longitude = round(latitude, 4), round(longitude, 4)
        location_source = (profile.location_source if profile else None) or "explicit"
        label = city or (profile.default_city if profile else None)
        country = profile.default_country if profile else "Brasil"
    elif profile and profile.latitude is not None and profile.longitude is not None:
        latitude, longitude = profile.latitude, profile.longitude
        location_source = profile.location_source or "profile"
        label = profile.default_city
        country = profile.default_country
    else:
        label, country = None, "Brasil"

    # --- Clima via cache da Open-Meteo (aprimoramento: falha não bloqueia) ---
    weather_data = None
    weather_from_cache = False
    if temperature_c is not None:
        notes.append(f"Sugestão baseada na temperatura informada ({temperature_c:g} °C).")
    elif latitude is not None and longitude is not None:
        from src.api.v1.weather import get_weather_cached

        try:
            weather_data, weather_from_cache = await get_weather_cached(
                db, latitude, longitude, label, country
            )
            if weather_from_cache:
                notes.append("Clima servido do cache da API.")
        except Exception:
            weather_data = None
            notes.append("Meteorologia indisponível agora: a sugestão não considerou o clima.")
    else:
        notes.append("Sem localização definida: a sugestão não considerou o clima.")

    # --- Evento do dia + enriquecimento com clima (mesmo caminho do /recommend) ---
    context: Dict = {"is_indoor": False}
    if latitude is not None and longitude is not None:
        context.update({"latitude": latitude, "longitude": longitude, "city": label, "country": country})
    parsed_event = parse_event_description("Look para o dia a dia de hoje", context)
    try:
        excluded_looks = [
            [str(uuid.UUID(part)) for part in look.split(",")]
            for look in (shown or "").split("|") if look
        ]
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="Combinação já exibida inválida.") from exc
    parsed_event["requirements"]["excluded_looks"] = excluded_looks

    if temperature_c is not None:
        parsed_event["weather"] = {"temperature": temperature_c, "source": "manual"}
    if weather_data:
        current = weather_data.get("current") or {}
        parsed_event["weather"] = {
            "temperature": current.get("temperature"),
            "condition": current.get("condition_description"),
            "precipitation": current.get("precipitation"),
            "wind_speed": current.get("wind_speed"),
            "humidity": current.get("humidity"),
            "source": weather_data.get("source"),
        }
        parsed_event["location"] = {
            **(parsed_event.get("location") or {}),
            "city": (weather_data.get("location") or {}).get("city"),
            "country": (weather_data.get("location") or {}).get("country"),
            "is_indoor": False,
        }
        temperature = current.get("temperature")
        if temperature is not None:
            parsed_event["requirements"]["warmth"] = (
                2 if temperature >= 27 else 5 if temperature >= 18 else 8
            )
            parsed_event["assumptions"].append(
                f"Clima consultado na Open-Meteo: {round(temperature)}°C, "
                f"{current.get('condition_description') or current.get('condition')}."
            )

    style_prefs = (
        await db.execute(select(StylePreferences).where(StylePreferences.user_id == user_uuid))
    ).scalar_one_or_none()
    parsed_event["requirements"]["feedback_affinity"] = await style_learning.signals(db, user_uuid, garments, profile)

    event_weather = forecast_for_event(weather_data, None)
    recommendations = generate_recommendations(parsed_event, garments, style_prefs, event_weather, 3)
    exhausted = not recommendations and bool(excluded_looks)
    if exhausted:
        notes.append("Você já viu as combinações disponíveis para esta sugestão.")
        parsed_event["requirements"]["excluded_looks"] = []
        recommendations = generate_recommendations(parsed_event, garments, style_prefs, event_weather, 3)
    if not recommendations:
        raise HTTPException(status_code=400, detail="Não foi possível montar um look com as peças atuais.")

    _add_real_photos(recommendations, garments)
    history = RecommendationHistory(
        user_id=user_uuid,
        event_description="Look automático do dia (painel)",
        parsed_event=parsed_event,
        weather_data=weather_data,
        recommendations=recommendations,
        provider="local",
        model="wardrobe-rules",
    )
    db.add(history)
    await db.flush()

    weather_summary = None
    if weather_data:
        daily = weather_data.get("daily") or []
        weather_summary = {
            "current": weather_data.get("current"),
            "today": daily[0] if daily else None,
            "source": weather_data.get("source"),
        }

    return DailyLookResponse(
        look=OutfitRecommendationResponse(**recommendations[0]),
        alternates=[OutfitRecommendationResponse(**r) for r in recommendations[1:]],
        parsed_event=ParsedEventResponse(**parsed_event),
        weather=weather_summary,
        weather_from_cache=weather_from_cache,
        location={
            "city": label,
            "country": country,
            "latitude": latitude,
            "longitude": longitude,
            "source": location_source,
        },
        notes=notes,
        exhausted=exhausted,
        generated_at=datetime.utcnow(),
    )


@router.post("/feedback")
async def submit_feedback(
    data: RecommendationFeedbackRequest,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db)
):
    look_id = str(data.recommendation_id)
    query = select(RecommendationHistory).where(RecommendationHistory.user_id == uuid.UUID(current_user_id))
    if data.history_id:
        query = query.where(RecommendationHistory.id == data.history_id)
    elif db.get_bind().dialect.name == "postgresql":
        query = query.where(cast(RecommendationHistory.recommendations, JSONB).contains([{"id": look_id}]))
    else:
        items = func.json_each(RecommendationHistory.recommendations).table_valued("value")
        query = query.where(select(1).select_from(items).where(func.json_extract(items.c.value, "$.id") == look_id).exists())
    history = await db.scalar(query.order_by(RecommendationHistory.created_at.desc()).limit(1).with_for_update())
    if history is None or not any(look["id"] == look_id for look in history.recommendations):
        raise HTTPException(status_code=404, detail="Recomendação não encontrada.")
    history.selected_recommendation_id = data.recommendation_id
    entry = data.model_dump(mode="json")
    history.feedback = {**entry, "by_look": {**style_learning.feedback_by_look(history), look_id: entry}}
    return {"message": "Feedback salvo", "feedback_id": str(history.id)}


@router.post("/analyze-garment", response_model=GarmentAnalysisResponse)
async def analyze_garment(
    request: GarmentAnalysisRequest,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db)
):
    from src.api.v1.garments import _media_to_path
    from src.services.image_processing import load_picture
    from starlette.concurrency import run_in_threadpool

    if not fashion_ai.configured():
        raise HTTPException(status_code=503, detail="A análise por IA ainda não foi configurada no servidor.")
    paths = [urlsplit(str(url)).path for url in request.images]
    image = await db.scalar(select(GarmentImage).join(Garment).where(
        Garment.user_id == uuid.UUID(current_user_id), GarmentImage.url.in_(paths),
    ).order_by(GarmentImage.is_primary.desc()).limit(1))
    if image is None:
        raise HTTPException(status_code=404, detail="Selecione uma foto cadastrada no seu guarda-roupa.")
    picture = await run_in_threadpool(load_picture, _media_to_path(image.url))
    if picture is None:
        raise HTTPException(status_code=415, detail="A foto salva não pôde ser lida.")
    try:
        metadata = await fashion_ai.analyze_photo(picture)
    except fashion_ai.FashionAIUnavailable as exc:
        raise HTTPException(status_code=502, detail="A análise por IA está temporariamente indisponível.") from exc
    return GarmentAnalysisResponse(
        **metadata.model_dump(), style=[], formality=None, season=[], occasions=[],
        condition=None, confidence=None, needs_review=True,
        review_reasons=["Confira categoria, cores, estampa, tecido aparente e modelagem."],
    )


@router.get("/history", response_model=List[dict])
async def get_recommendation_history(
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    consultations_only: bool = False,
):
    where = [RecommendationHistory.user_id == uuid.UUID(current_user_id)]
    if consultations_only:
        where.append(RecommendationHistory.parsed_event["conversation"].as_string().is_not(None))
    result = await db.execute(
        select(RecommendationHistory)
        .where(*where)
        .order_by(RecommendationHistory.created_at.desc())
        .limit(limit)
        .offset(offset)
    )
    history = result.scalars().all()
    return [
        {
            "id": str(h.id),
            "event_description": h.event_description,
            "recommendations_count": len(h.recommendations),
            "selected_recommendation_id": str(h.selected_recommendation_id) if h.selected_recommendation_id else None,
            "feedback": h.feedback,
            "provider": h.provider,
            "model": h.model,
            "created_at": h.created_at,
        }
        for h in history
    ]


@router.get("/history/{history_id}", response_model=RecommendationResponse)
async def reopen_recommendation(
    history_id: uuid.UUID,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
):
    user_id = uuid.UUID(current_user_id)
    history = await db.scalar(select(RecommendationHistory).where(
        RecommendationHistory.id == history_id,
        RecommendationHistory.user_id == user_id,
    ))
    if history is None:
        raise HTTPException(status_code=404, detail="Conversa não encontrada.")
    garment_ids = set(await db.scalars(select(Garment.id).where(
        Garment.user_id == user_id, Garment.is_archived.is_(False),
    )))
    active = {str(garment_id) for garment_id in garment_ids}
    ratings = style_learning.feedback_by_look(history)
    recommendations = [
        {**look, "rating": ratings.get(look["id"], {}).get("rating")}
        for look in history.recommendations if _item_ids(look) <= active
    ]
    parsed = history.parsed_event
    if len(recommendations) < len(history.recommendations):
        parsed = {**parsed, "assumptions": [
            *parsed.get("assumptions", []), "Alguns looks usavam peças que já não estão disponíveis.",
        ]}
    return RecommendationResponse(
        recommendations=recommendations, parsed_event=parsed, history_id=history.id,
        generated_at=history.created_at, provider=history.provider, model=history.model,
    )
