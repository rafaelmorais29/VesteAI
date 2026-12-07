"""Derive small ranking signals from feedback in the owner's wardrobe."""

from collections import defaultdict
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models import Garment, Profile, RecommendationHistory


def feedback_by_look(history: RecommendationHistory) -> dict:
    saved = history.feedback or {}
    if isinstance(saved.get("by_look"), dict):
        return saved["by_look"]
    if saved.get("recommendation_id"):
        return {saved["recommendation_id"]: saved}
    return {}


def keys(garment: Garment) -> tuple[str, ...]:
    return tuple(key for key in (
        f"garment:{garment.id}",
        f"color:{garment.primary_color.strip().casefold()}" if garment.primary_color else None,
        f"style:{garment.style.strip().casefold()}" if garment.style else None,
    ) if key)


async def signals(db: AsyncSession, user_id: UUID, garments: list[Garment], profile: Profile | None) -> dict[str, float]:
    if profile is not None and not profile.learn_from_feedback:
        return {}
    active = {str(garment.id): garment for garment in garments}
    totals: dict[str, float] = defaultdict(float)
    histories = await db.scalars(select(RecommendationHistory).where(
        RecommendationHistory.user_id == user_id, RecommendationHistory.feedback.is_not(None),
    ).order_by(RecommendationHistory.created_at.desc()).limit(32))
    for index, history in enumerate(histories):
        feedback = feedback_by_look(history)
        for look in history.recommendations:
            rating = feedback.get(look["id"], {}).get("rating")
            if not isinstance(rating, int) or rating == 3:
                continue
            liked = (rating - 3) / 2
            influences = {
                key for item in look["items"] if item["garment_id"] in active
                for key in keys(active[item["garment_id"]])
            }
            for key in influences:
                totals[key] += 0.90 ** index * liked
    return {key: max(-2.0, min(2.0, score)) for key, score in totals.items()}
