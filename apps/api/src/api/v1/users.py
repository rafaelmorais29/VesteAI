from fastapi import APIRouter, Depends, HTTPException, status, UploadFile, File
from fastapi.responses import FileResponse, Response
from starlette.concurrency import run_in_threadpool
from typing import Literal
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
import uuid
from pathlib import Path

from src.db.session import get_db
from src.models import User, Profile, AvatarProfile, StylePreferences
from src.schemas import (
    UserResponse, ProfileResponse, ProfileUpdate,
    AvatarProfileResponse, AvatarProfileCreate, AvatarProfileUpdate,
    StylePreferencesResponse, StylePreferencesUpdate
)
from src.core.security import get_current_user_id
from src.core.config import settings
from src.services import face_processing

router = APIRouter()

MAX_FACE_BYTES = 12 * 1024 * 1024  # 12 MB (fotos de celular em boa resolução)


@router.get("/me", response_model=UserResponse)
async def get_me(current_user: str = Depends(get_current_user_id), db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(User).where(User.id == uuid.UUID(current_user)))
    user = result.scalar_one_or_none()
    
    if not user:
        raise HTTPException(status_code=404, detail="Usuário não encontrado")
    return user


@router.get("/me/profile", response_model=ProfileResponse)
async def get_profile(current_user_id: str = Depends(get_current_user_id), db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Profile).where(Profile.user_id == uuid.UUID(current_user_id)))
    profile = result.scalar_one_or_none()
    
    if not profile:
        profile = Profile(user_id=uuid.UUID(current_user_id), display_name="Usuário")
        db.add(profile)
        await db.flush()
    
    return profile


@router.put("/me/profile", response_model=ProfileResponse)
async def update_profile(
    data: ProfileUpdate,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db)
):
    result = await db.execute(select(Profile).where(Profile.user_id == uuid.UUID(current_user_id)))
    profile = result.scalar_one_or_none()
    changes = data.model_dump(exclude_unset=True)
    required = {"display_name", "default_country", "timezone", "locale", "currency", "units",
                "marketing_opt_in", "geolocation_enabled", "learn_from_feedback", "weather_alerts"}
    if any(changes.get(key, True) is None for key in required):
        raise HTTPException(status_code=422, detail="Um campo obrigatório do perfil ficou sem valor.")
    if "display_name" in changes:
        changes["display_name"] = changes["display_name"].strip()
        if not changes["display_name"]:
            raise HTTPException(status_code=422, detail="Informe o nome exibido.")
    
    if not profile:
        changes.setdefault("display_name", "Usuário")
        profile = Profile(user_id=uuid.UUID(current_user_id), **changes)
        db.add(profile)
    else:
        for key, value in changes.items():
            setattr(profile, key, value)
    
    await db.flush()
    return profile


@router.get("/me/avatars", response_model=list[AvatarProfileResponse])
async def get_avatars(current_user_id: str = Depends(get_current_user_id), db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        select(AvatarProfile)
        .where(AvatarProfile.user_id == uuid.UUID(current_user_id))
        .order_by(AvatarProfile.is_default.desc(), AvatarProfile.created_at)
    )
    return result.scalars().all()


@router.post("/me/avatars", response_model=AvatarProfileResponse, status_code=status.HTTP_201_CREATED)
async def create_avatar(
    data: AvatarProfileCreate,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db)
):
    if data.is_default:
        await db.execute(
            AvatarProfile.__table__.update()
            .where(AvatarProfile.user_id == uuid.UUID(current_user_id))
            .values(is_default=False)
        )
    
    avatar = AvatarProfile(user_id=uuid.UUID(current_user_id), **data.model_dump())
    db.add(avatar)
    await db.flush()
    return avatar


@router.get("/me/avatars/{avatar_id}", response_model=AvatarProfileResponse)
async def get_avatar(avatar_id: uuid.UUID, current_user_id: str = Depends(get_current_user_id), db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        select(AvatarProfile).where(
            AvatarProfile.id == avatar_id,
            AvatarProfile.user_id == uuid.UUID(current_user_id)
        )
    )
    avatar = result.scalar_one_or_none()
    
    if not avatar:
        raise HTTPException(status_code=404, detail="Avatar não encontrado")
    return avatar


@router.put("/me/avatars/{avatar_id}", response_model=AvatarProfileResponse)
async def update_avatar(
    avatar_id: uuid.UUID,
    data: AvatarProfileUpdate,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db)
):
    result = await db.execute(
        select(AvatarProfile).where(
            AvatarProfile.id == avatar_id,
            AvatarProfile.user_id == uuid.UUID(current_user_id)
        )
    )
    avatar = result.scalar_one_or_none()
    
    if not avatar:
        raise HTTPException(status_code=404, detail="Avatar não encontrado")
    
    changes = data.model_dump(exclude_unset=True)
    required = ("name", "is_default", "base_model_id", "body_type", "height_cm", "weight_kg", "skin_tone")
    if any(field in changes and changes[field] is None for field in required):
        raise HTTPException(status_code=422, detail="Preencha os campos obrigatórios do avatar.")

    if data.is_default and data.is_default != avatar.is_default:
        await db.execute(
            AvatarProfile.__table__.update()
            .where(AvatarProfile.user_id == uuid.UUID(current_user_id))
            .values(is_default=False)
        )
    
    for key, value in changes.items():
        setattr(avatar, key, value)
    
    await db.flush()
    return avatar


@router.delete("/me/avatars/{avatar_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_avatar(avatar_id: uuid.UUID, current_user_id: str = Depends(get_current_user_id), db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        select(AvatarProfile).where(
            AvatarProfile.id == avatar_id,
            AvatarProfile.user_id == uuid.UUID(current_user_id)
        )
    )
    avatar = result.scalar_one_or_none()
    
    if not avatar:
        raise HTTPException(status_code=404, detail="Avatar não encontrado")
    
    if avatar.is_default:
        raise HTTPException(status_code=400, detail="Não é possível excluir o avatar padrão")
    
    folder = Path(settings.UPLOAD_DIR) / "avatars" / str(avatar_id)
    assets = tuple(folder.glob("face_*"))
    await db.delete(avatar)
    await db.commit()
    for asset in assets:
        asset.unlink(missing_ok=True)


async def _load_owned_avatar(avatar_id: uuid.UUID, user_id: str, db: AsyncSession, *, lock: bool = False) -> AvatarProfile:
    query = select(AvatarProfile).where(
        AvatarProfile.id == avatar_id, AvatarProfile.user_id == uuid.UUID(user_id),
    )
    avatar = await db.scalar(query.with_for_update() if lock else query)
    if not avatar:
        raise HTTPException(status_code=404, detail="Avatar não encontrado")
    return avatar


def _face_file(avatar: AvatarProfile, url: str | None) -> Path | None:
    if not url:
        return None
    filename = Path(url).name
    if not filename.startswith("face_"):
        return None
    return Path(settings.UPLOAD_DIR) / "avatars" / str(avatar.id) / filename


@router.post("/me/face-preview")
async def preview_face_photo(file: UploadFile = File(...), current_user_id: str = Depends(get_current_user_id)):
    raw = await file.read(MAX_FACE_BYTES + 1)
    if len(raw) > MAX_FACE_BYTES:
        raise HTTPException(status_code=413, detail="Foto acima do limite de 12 MB.")
    try:
        preview = await run_in_threadpool(face_processing.face_preview, raw)
    except face_processing.FacePhotoError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return Response(content=preview, media_type="image/jpeg", headers={"Cache-Control": "private, no-store"})


@router.get("/me/avatars/{avatar_id}/face-assets/{kind}")
async def avatar_face_asset(
    avatar_id: uuid.UUID,
    kind: Literal["original", "texture"],
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
):
    avatar = await _load_owned_avatar(avatar_id, current_user_id, db)
    target = _face_file(avatar, avatar.face_photo_url if kind == "original" else avatar.face_texture_url)
    if target is None or not target.is_file():
        raise HTTPException(status_code=404, detail="Foto facial indisponível.")
    return FileResponse(target, headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"})


@router.post("/me/avatars/{avatar_id}/face", response_model=AvatarProfileResponse)
async def upload_face_photo(
    avatar_id: uuid.UUID,
    file: UploadFile | None = File(None),
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
):
    avatar = await _load_owned_avatar(avatar_id, current_user_id, db, lock=True)
    previous_original = _face_file(avatar, avatar.face_photo_url)
    previous_texture = _face_file(avatar, avatar.face_texture_url)
    if file is not None:
        raw = await file.read(MAX_FACE_BYTES + 1)
    elif previous_original and previous_original.is_file():
        with previous_original.open("rb") as original:
            raw = original.read(MAX_FACE_BYTES + 1)
    else:
        raise HTTPException(status_code=422, detail="Selecione uma fotografia facial.")
    if not raw:
        raise HTTPException(status_code=400, detail="Arquivo vazio.")
    if len(raw) > MAX_FACE_BYTES:
        raise HTTPException(status_code=413, detail="Foto acima do limite de 12 MB.")

    try:
        metrics, extension, material = await run_in_threadpool(face_processing.analyze_face, raw)
    except face_processing.FacePhotoError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except face_processing.FaceModelUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    folder = Path(settings.UPLOAD_DIR) / "avatars" / str(avatar_id)
    folder.mkdir(parents=True, exist_ok=True)
    revision = uuid.uuid4().hex
    new_original = folder / f"face_original_{revision}.{extension}" if file is not None else None
    new_texture = folder / f"face_material_{revision}.png"
    try:
        new_texture.write_bytes(material)
        if new_original:
            new_original.write_bytes(raw)
            avatar.face_photo_url = f"{settings.MEDIA_URL}/avatars/{avatar_id}/{new_original.name}"
        metrics["previous_skin_tone"] = _skin_without_face(avatar)
        avatar.skin_tone = metrics["skin_tone"]
        metrics["material_revision"] = revision
        avatar.face_texture_url = f"{settings.MEDIA_URL}/avatars/{avatar_id}/{new_texture.name}"
        appearance = dict(avatar.appearance or {})
        previous = avatar.face_metrics or {}
        metrics["previous_hair"] = previous.get("previous_hair", "short") if appearance.get("hair") == "photo" else appearance.get("hair", "short")
        if metrics.get("hair"):
            avatar.appearance = {**appearance, "hair": "photo"}
        elif appearance.get("hair") == "photo":
            avatar.appearance = {**appearance, "hair": metrics["previous_hair"]}
        avatar.face_metrics = metrics
        await db.commit()
    except Exception:
        new_texture.unlink(missing_ok=True)
        if new_original:
            new_original.unlink(missing_ok=True)
        raise

    obsolete = [previous_texture, previous_original if new_original else None]
    for old in obsolete:
        if old:
            old.unlink(missing_ok=True)
    return avatar


def _skin_without_face(avatar: AvatarProfile) -> str:
    metrics = avatar.face_metrics or {}
    if avatar.skin_tone == metrics.get("skin_tone"):
        return metrics.get("previous_skin_tone") or avatar.skin_tone
    return avatar.skin_tone


@router.delete("/me/avatars/{avatar_id}/face", response_model=AvatarProfileResponse)
async def remove_face_photo(
    avatar_id: uuid.UUID,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
):
    avatar = await _load_owned_avatar(avatar_id, current_user_id, db, lock=True)
    folder = Path(settings.UPLOAD_DIR) / "avatars" / str(avatar_id)
    assets = tuple(folder.glob("face_*"))
    avatar.skin_tone = _skin_without_face(avatar)
    avatar.face_photo_url = None
    avatar.face_texture_url = None
    if (avatar.appearance or {}).get("hair") == "photo":
        avatar.appearance = {**avatar.appearance, "hair": (avatar.face_metrics or {}).get("previous_hair", "short")}
    avatar.face_metrics = None
    await db.commit()
    for asset in assets:
        asset.unlink(missing_ok=True)
    return avatar


@router.get("/me/style-preferences", response_model=StylePreferencesResponse)
async def get_style_preferences(current_user_id: str = Depends(get_current_user_id), db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(StylePreferences).where(StylePreferences.user_id == uuid.UUID(current_user_id)))
    prefs = result.scalar_one_or_none()
    
    if not prefs:
        prefs = StylePreferences(user_id=uuid.UUID(current_user_id))
        db.add(prefs)
        await db.flush()
    
    return prefs


@router.put("/me/style-preferences", response_model=StylePreferencesResponse)
async def update_style_preferences(
    data: StylePreferencesUpdate,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db)
):
    result = await db.execute(select(StylePreferences).where(StylePreferences.user_id == uuid.UUID(current_user_id)))
    prefs = result.scalar_one_or_none()
    
    if not prefs:
        prefs = StylePreferences(user_id=uuid.UUID(current_user_id), **data.model_dump(exclude_unset=True))
        db.add(prefs)
    else:
        for key, value in data.model_dump(exclude_unset=True).items():
            setattr(prefs, key, value)
    
    await db.flush()
    return prefs
