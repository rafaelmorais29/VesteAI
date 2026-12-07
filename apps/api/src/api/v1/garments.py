from fastapi import APIRouter, Depends, HTTPException, status, Query, UploadFile, File, Form
from fastapi.responses import FileResponse
from pydantic import ValidationError
from starlette.concurrency import run_in_threadpool
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, or_, update
from sqlalchemy.orm import selectinload
import io
import uuid
from datetime import datetime
from pathlib import Path
from typing import Optional, List, Dict
import math
import shutil

from PIL import Image, ImageOps
from pillow_heif import register_heif_opener

from src.db.session import get_db, list_contains
from src.models import Garment, GarmentImage, GarmentAsset
from src.schemas import (
    GarmentResponse, GarmentCreate, GarmentUpdate, GarmentFilters,
    GarmentImageResponse, GarmentAssetResponse
)
from src.core.security import get_current_user_id
from src.core.config import settings
from src.services import image_processing
from src.services import fashion_ai

router = APIRouter()
register_heif_opener()

IMAGE_FORMATS = {
    "JPEG": "jpg", "PNG": "png", "WEBP": "webp", "HEIF": "heic",
}


def original_folder(garment_id: uuid.UUID) -> Path:
    return Path(settings.UPLOAD_DIR) / ".originals" / str(garment_id)


async def read_photo(file: UploadFile) -> bytes:
    max_bytes = settings.MAX_FILE_SIZE_MB * 1024 * 1024
    raw = await file.read(max_bytes + 1)
    if len(raw) > max_bytes:
        raise HTTPException(status_code=413, detail=f"Imagem maior que {settings.MAX_FILE_SIZE_MB} MB.")
    return raw


def decode_photo(raw: bytes) -> tuple[Image.Image, str]:
    try:
        with Image.open(io.BytesIO(raw)) as source:
            suffix = IMAGE_FORMATS[source.format]
            if source.width * source.height > settings.MAX_IMAGE_DIMENSION ** 2 * 2:
                raise HTTPException(status_code=413, detail="A resolução da foto é muito alta.")
            source.load()
            oriented = ImageOps.exif_transpose(source)
            mode = "RGBA" if "A" in oriented.getbands() or "transparency" in oriented.info else "RGB"
            return oriented.convert(mode), suffix
    except (OSError, ValueError, KeyError, SyntaxError, Image.DecompressionBombError) as exc:
        raise HTTPException(status_code=415, detail="Envie uma foto JPG, PNG, WebP ou HEIC válida.") from exc


def save_photo(raw: bytes, garment_id: uuid.UUID, angle: str, primary: bool) -> GarmentImage:
    picture, suffix = decode_photo(raw)
    picture.thumbnail((1600, 1600))
    image_id = uuid.uuid4()
    folder = Path(settings.UPLOAD_DIR) / "garments" / str(garment_id)
    originals = original_folder(garment_id)
    main_path = folder / f"{image_id}.jpg"
    thumb_path = folder / f"{image_id}_thumb.jpg"
    cutout_path = folder / f"{image_id}_cut.png"
    original_path = originals / f"{image_id}.{suffix}"
    try:
        folder.mkdir(parents=True, exist_ok=True)
        originals.mkdir(parents=True, exist_ok=True)
        original_path.write_bytes(raw)
        preview = picture.convert("RGB")
        if picture.mode == "RGBA":
            preview = Image.new("RGB", picture.size, "white")
            preview.paste(picture, mask=picture.getchannel("A"))
        preview.save(main_path, "JPEG", quality=90, optimize=True)
        preview.thumbnail((520, 520))
        preview.save(thumb_path, "JPEG", quality=82, optimize=True)
        try:
            if picture.mode == "RGBA" and picture.getchannel("A").getextrema()[0] < 255:
                bounds = picture.getbbox()
                cutout, removed = (picture.crop(bounds), True) if bounds else (picture, False)
            else:
                cutout, removed = image_processing.remove_background(picture.convert("RGB"))
            if removed:
                cutout.save(cutout_path, "PNG", optimize=True)
        except (OSError, ValueError):
            cutout_path.unlink(missing_ok=True)
            removed = False
    except Exception:
        for path in (original_path, main_path, thumb_path, cutout_path):
            path.unlink(missing_ok=True)
        raise

    base = f"{settings.MEDIA_URL}/garments/{garment_id}"
    return GarmentImage(
        id=image_id, garment_id=garment_id, url=f"{base}/{main_path.name}",
        thumbnail_url=f"{base}/{thumb_path.name}",
        processed_url=f"{base}/{cutout_path.name}" if removed else None,
        angle=angle, is_primary=primary, width=picture.width, height=picture.height,
        file_size=main_path.stat().st_size, mime_type="image/jpeg", background_removed=removed,
    )

# Ângulos que a API aceita. A lista é fechada para que nenhum upload seja
# classificado silenciosamente num rótulo que o provador não conhece — e para
# que a classificação seja sempre uma escolha explícita (nunca "adivinhada").
ALLOWED_ANGLES = {"front", "back", "left", "right", "detail"}

# Ângulos que entram no atlas 360° (detalhes ficam fora da textura cylindrical).
ATLAS_ANGLES = {"front", "back", "left", "right"}


def _validate_angle(angle: str) -> str:
    normalized = (angle or "").strip().lower()
    if normalized not in ALLOWED_ANGLES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=(
                f"Ângulo inválido: '{angle}'. Use um de: "
                f"{', '.join(sorted(ALLOWED_ANGLES))}."
            ),
        )
    return normalized


def _media_to_path(url: Optional[str]) -> Optional[Path]:
    if not url:
        return None
    relative = url.removeprefix(settings.MEDIA_URL).lstrip("/")
    return Path(settings.UPLOAD_DIR) / relative


def _load_views(images: List[GarmentImage]) -> Dict[str, Image.Image]:
    """Lê do disco as fotos da peça agrupadas pelo ângulo fotografado.

    Prefere o recorte processado (bbox da peça, sem margem de fundo): assim a
    peça ocupa a faixa da textura inteira em vez de flutuar num retângulo de
    fundo. Se o recorte não existir ou não puder ser lido, usa a original.
    """
    views: Dict[str, Image.Image] = {}
    for image in sorted(images, key=lambda item: (not item.is_primary, item.created_at)):
        # Fotos de detalhe não descrevem um lado da peça: ficam fora do atlas
        # (continuam anexadas à peça para consulta no painel de detalhes).
        if image.angle not in ATLAS_ANGLES:
            continue
        candidates = []
        if image.background_removed and image.processed_url:
            candidates.append(_media_to_path(image.processed_url))
        candidates.append(_media_to_path(image.url))

        for path in candidates:
            if not path or not path.exists():
                continue
            picture = image_processing.load_view_picture(path)
            if picture is not None:
                views.setdefault(image.angle, picture)
                break
    return views


async def rebuild_visual_asset(
    db: AsyncSession, garment_id: uuid.UUID
) -> Optional[GarmentAsset]:
    """(Re)gera o ativo visual da peça a partir das fotos originais.

    A foto original nunca é alterada: o atlas é um arquivo novo. Se o
    processamento falhar, o estado fica `failed` com a mensagem — a peça e as
    imagens continuam intactas para nova tentativa.
    """
    result = await db.execute(
        select(GarmentImage).where(GarmentImage.garment_id == garment_id)
    )
    images = list(result.scalars().all())

    garment_result = await db.execute(
        select(Garment).where(Garment.id == garment_id)
    )
    garment = garment_result.scalar_one_or_none()
    if not garment:
        return None

    existing_result = await db.execute(
        select(GarmentAsset).where(GarmentAsset.garment_id == garment_id)
    )
    asset = existing_result.scalar_one_or_none()

    measurements = dict(garment.measurements or {})
    measurements.pop("photo_fit", None)
    measurements.pop("photo_sleeve_style", None)
    garment.measurements = measurements or None

    if not images:
        if asset:
            asset_path = _media_to_path(asset.url)
            if asset_path:
                asset_path.unlink(missing_ok=True)
            await db.delete(asset)
        garment.asset_status = "none"
        return None

    folder = Path(settings.UPLOAD_DIR) / "garments" / str(garment_id)
    texture_path = folder / "texture.jpg"

    try:
        views = await run_in_threadpool(_load_views, images)
        if not views:
            # Só existem fotos de detalhe: não há nenhum lado da peça para
            # projetar no atlas. A peça fica sem ativo (cor cadastrada no
            # provador) e marcada como incompleta — não é falha de
            # processamento, são ângulos essenciais que faltam.
            if asset:
                asset_path = _media_to_path(asset.url)
                if asset_path:
                    asset_path.unlink(missing_ok=True)
                await db.delete(asset)
            garment.asset_status = "incomplete_photos"
            await db.flush()
            return None

        upper = garment.category in {"tops", "outerwear", "dresses"}
        if upper:
            front = views.get("front")
            outline = await run_in_threadpool(image_processing.upper_outline, front) if front else None
            if outline:
                measurements["photo_sleeve_style"] = outline[0]
                if fit := await run_in_threadpool(image_processing.upper_photo_fit, front):
                    measurements["photo_fit"] = fit
            if front and front.mode == "RGBA" and not garment.primary_color:
                palette = await run_in_threadpool(image_processing.dominant_colors, front, 1)
                if palette:
                    garment.primary_color = palette[0]["hex"]
        garment.measurements = measurements or None
        panels = {}
        for angle, view in views.items():
            if upper and angle not in {"front", "back"}:
                continue
            panel = await run_in_threadpool(image_processing.fabric_panel, view, upper)
            if panel is not None:
                panels[angle] = panel
        provider = "local-fabric" if panels else "local-color"
        # Retain an asset even for an unreadable outline; the renderer uses
        # the registered material color and the original stays in the wardrobe.
        try:
            solid = Image.new("RGB", (8, 8), garment.primary_color or "#808080")
        except ValueError:
            solid = Image.new("RGB", (8, 8), "#808080")
        atlas = await run_in_threadpool(image_processing.build_texture_atlas,
                                      panels or {"front": solid}, fabric_panels=True)
        temporary_texture = folder / f"texture-{uuid.uuid4()}.tmp"
        try:
            await run_in_threadpool(image_processing.save_jpeg, atlas, temporary_texture)
            temporary_texture.replace(texture_path)
        finally:
            temporary_texture.unlink(missing_ok=True)

        version = (asset.version + 1) if asset else 1
        url = f"{settings.MEDIA_URL}/garments/{garment_id}/texture.jpg"

        angles_present = [img.angle for img in images]
        coverage_status, missing_angles, quality = image_processing.evaluate_photo_coverage(
            garment.category, angles_present
        )

        if asset is None:
            asset = GarmentAsset(
                garment_id=garment_id,
                url=url,
                format="texture",
                provider="local",
                status="completed",
            )
            db.add(asset)

        asset.url = url
        asset.format = "texture"
        asset.provider = provider
        asset.status = "completed"
        asset.version = version
        asset.quality = quality
        asset.file_size = texture_path.stat().st_size
        asset.textures = [
            image.url for image in sorted(images, key=lambda item: not item.is_primary)
        ]
        asset.error_message = (
            f"Reconstrução limitada. Ângulos recomendados ausentes: {', '.join(missing_angles)}"
            if missing_angles
            else None
        )
        asset.processing_completed_at = datetime.utcnow()
        garment.asset_status = coverage_status
    except Exception as exc:  # noqa: BLE001 - preserva a foto e registra a falha
        garment.asset_status = "failed"
        if asset is None:
            asset = GarmentAsset(
                garment_id=garment_id,
                url=f"{settings.MEDIA_URL}/garments/{garment_id}/texture.jpg",
                format="texture",
                provider="local",
                status="failed",
            )
            db.add(asset)
        asset.status = "failed"
        asset.error_message = str(exc)[:500]
    await db.flush()
    return asset


@router.get("", response_model=dict)
async def list_garments(
    filters: GarmentFilters = Depends(),
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
    tags: list[str] | None = Query(None),
):
    user_uuid = uuid.UUID(current_user_id)
    
    query = select(Garment).where(Garment.user_id == user_uuid)
    count_query = select(func.count(Garment.id)).where(Garment.user_id == user_uuid)
    
    if filters.category:
        query = query.where(Garment.category == filters.category)
        count_query = count_query.where(Garment.category == filters.category)
    
    if filters.subcategory:
        query = query.where(Garment.subcategory == filters.subcategory)
        count_query = count_query.where(Garment.subcategory == filters.subcategory)

    if filters.custom_category:
        query = query.where(Garment.custom_category == filters.custom_category)
        count_query = count_query.where(Garment.custom_category == filters.custom_category)
    
    if filters.brand:
        query = query.where(Garment.brand.ilike(f"%{filters.brand}%"))
        count_query = count_query.where(Garment.brand.ilike(f"%{filters.brand}%"))
    
    if filters.primary_color:
        query = query.where(Garment.primary_color == filters.primary_color)
        count_query = count_query.where(Garment.primary_color == filters.primary_color)
    
    if filters.pattern:
        query = query.where(Garment.pattern.ilike(f"%{filters.pattern}%"))
        count_query = count_query.where(Garment.pattern.ilike(f"%{filters.pattern}%"))
    
    if filters.material:
        query = query.where(Garment.material.ilike(f"%{filters.material}%"))
        count_query = count_query.where(Garment.material.ilike(f"%{filters.material}%"))
    
    if filters.season:
        query = query.where(Garment.season == filters.season)
        count_query = count_query.where(Garment.season == filters.season)
    
    if filters.style:
        query = query.where(Garment.style == filters.style)
        count_query = count_query.where(Garment.style == filters.style)
    
    if filters.occasion:
        conditions = list_contains(Garment.occasions, [filters.occasion], db.get_bind().dialect.name)
        query = query.where(*conditions)
        count_query = count_query.where(*conditions)
    
    if filters.condition:
        query = query.where(Garment.condition == filters.condition)
        count_query = count_query.where(Garment.condition == filters.condition)
    
    if filters.label_size:
        query = query.where(Garment.label_size == filters.label_size)
        count_query = count_query.where(Garment.label_size == filters.label_size)
    
    if filters.is_favorite is not None:
        query = query.where(Garment.is_favorite == filters.is_favorite)
        count_query = count_query.where(Garment.is_favorite == filters.is_favorite)
    
    if filters.is_archived is not None:
        query = query.where(Garment.is_archived == filters.is_archived)
        count_query = count_query.where(Garment.is_archived == filters.is_archived)
    else:
        query = query.where(Garment.is_archived.is_(False))
        count_query = count_query.where(Garment.is_archived.is_(False))
    
    if filters.has_asset is not None:
        # "Tem ativo" = existe textura 360° real no disco. Peças `limited`
        # também têm atlas gerado (só faltam ângulos); `none` e
        # `incomplete_photos` ficam sem ativo, `failed` tem ativo quebrado.
        if filters.has_asset:
            query = query.where(Garment.asset_status.in_(["completed", "limited"]))
            count_query = count_query.where(
                Garment.asset_status.in_(["completed", "limited"])
            )
        else:
            query = query.where(
                Garment.asset_status.notin_(["completed", "limited"])
            )
            count_query = count_query.where(
                Garment.asset_status.notin_(["completed", "limited"])
            )
    
    if tags or filters.tags:
        conditions = list_contains(Garment.tags, tags or filters.tags, db.get_bind().dialect.name)
        query = query.where(*conditions)
        count_query = count_query.where(*conditions)
    
    if filters.search:
        search_term = f"%{filters.search}%"
        query = query.where(or_(
            Garment.name.ilike(search_term),
            Garment.brand.ilike(search_term),
            Garment.notes.ilike(search_term),
        ))
        count_query = count_query.where(or_(
            Garment.name.ilike(search_term),
            Garment.brand.ilike(search_term),
            Garment.notes.ilike(search_term),
        ))
    
    # Sorting
    sort_column = {
        "name": Garment.name, "category": Garment.category, "wearCount": Garment.wear_count,
        "lastWornAt": Garment.last_worn_at, "createdAt": Garment.created_at,
    }[filters.sort_by]
    if filters.sort_order == "desc":
        query = query.order_by(sort_column.desc())
    else:
        query = query.order_by(sort_column.asc())
    query = query.order_by(Garment.id)
    
    # Pagination
    total_result = await db.execute(count_query)
    total = total_result.scalar() or 0
    
    offset = (filters.page - 1) * filters.limit
    query = query.offset(offset).limit(filters.limit)
    
    # Load relationships
    query = query.options(
        selectinload(Garment.images),
        selectinload(Garment.asset)
    )
    
    result = await db.execute(query)
    garments = result.scalars().all()
    
    total_pages = math.ceil(total / filters.limit) if total > 0 else 0
    
    return {
        "data": [GarmentResponse.model_validate(garment) for garment in garments],
        "meta": {
            "page": filters.page,
            "limit": filters.limit,
            "total": total,
            "totalPages": total_pages,
        }
    }


@router.post("", response_model=GarmentResponse, status_code=status.HTTP_201_CREATED)
async def create_garment(
    data: GarmentCreate,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db)
):
    garment = Garment(user_id=uuid.UUID(current_user_id), **data.model_dump())
    db.add(garment)
    await db.flush()
    await db.refresh(garment, ["images", "asset"])
    return garment


@router.post("/with-photos", response_model=GarmentResponse, status_code=201)
async def create_garment_with_photos(
    metadata: str = Form(...),
    angles: List[str] = Form(...),
    photos: List[UploadFile] = File(...),
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
):
    if len(photos) != len(angles) or not 1 <= len(photos) <= 12:
        raise HTTPException(status_code=422, detail="Envie de 1 a 12 fotos e informe o ângulo de cada uma.")
    angles = [_validate_angle(angle) for angle in angles]
    try:
        data = GarmentCreate.model_validate_json(metadata)
    except ValidationError as exc:
        raise HTTPException(status_code=422, detail="Confira os dados da peça antes de salvar.") from exc

    garment = Garment(id=uuid.uuid4(), user_id=uuid.UUID(current_user_id), **data.model_dump())
    primary_index = angles.index("front") if "front" in angles else 0
    images = []
    try:
        for index, (file, angle) in enumerate(zip(photos, angles)):
            raw = await read_photo(file)
            images.append(await run_in_threadpool(save_photo, raw, garment.id, angle, index == primary_index))
        db.add(garment)
        await db.flush()
        db.add_all(images)
        await db.flush()
        await rebuild_visual_asset(db, garment.id)
        await db.refresh(garment, ["images", "asset"])
        await db.commit()
    except Exception:
        for image in images:
            delete_photo_files(image)
        (Path(settings.UPLOAD_DIR) / "garments" / str(garment.id) / "texture.jpg").unlink(missing_ok=True)
        raise
    return garment


@router.get("/{garment_id}", response_model=GarmentResponse)
async def get_garment(garment_id: uuid.UUID, current_user_id: str = Depends(get_current_user_id), db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        select(Garment)
        .where(Garment.id == garment_id, Garment.user_id == uuid.UUID(current_user_id))
        .options(selectinload(Garment.images), selectinload(Garment.asset))
    )
    garment = result.scalar_one_or_none()
    
    if not garment:
        raise HTTPException(status_code=404, detail="Peça não encontrada")
    return garment


@router.put("/{garment_id}", response_model=GarmentResponse)
async def update_garment(
    garment_id: uuid.UUID,
    data: GarmentUpdate,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db)
):
    result = await db.execute(select(Garment).where(
        Garment.id == garment_id, Garment.user_id == uuid.UUID(current_user_id)
    ).with_for_update())
    garment = result.scalar_one_or_none()
    
    if not garment:
        raise HTTPException(status_code=404, detail="Peça não encontrada")
    
    changes = data.model_dump(exclude_unset=True)
    mandatory = {"name", "category", "secondary_colors", "material_composition", "occasions",
                 "formality", "condition", "currency", "tags", "is_favorite", "is_archived"}
    if any(changes.get(key, True) is None for key in mandatory):
        raise HTTPException(status_code=422, detail="Um campo obrigatório ficou sem valor.")
    category_changed = changes.get("category", garment.category) != garment.category
    for key, value in changes.items():
        setattr(garment, key, value)
    
    await db.flush()
    if category_changed:
        await rebuild_visual_asset(db, garment_id)
    await db.refresh(garment, ["images", "asset"])
    return garment


@router.post("/{garment_id}/wear", response_model=GarmentResponse)
async def record_wear(
    garment_id: uuid.UUID, current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
):
    garment = await db.scalar(
        update(Garment).where(Garment.id == garment_id, Garment.user_id == uuid.UUID(current_user_id))
        .values(wear_count=Garment.wear_count + 1, last_worn_at=datetime.utcnow())
        .returning(Garment)
    )
    if not garment:
        raise HTTPException(status_code=404, detail="Peça não encontrada.")
    await db.refresh(garment, ["images", "asset"])
    return garment


@router.delete("/{garment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_garment(garment_id: uuid.UUID, current_user_id: str = Depends(get_current_user_id), db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        select(Garment).where(Garment.id == garment_id, Garment.user_id == uuid.UUID(current_user_id)).with_for_update()
    )
    garment = result.scalar_one_or_none()
    
    if not garment:
        raise HTTPException(status_code=404, detail="Peça não encontrada")

    folder = Path(settings.UPLOAD_DIR) / "garments" / str(garment_id)
    await db.delete(garment)
    await db.commit()
    shutil.rmtree(folder, ignore_errors=True)
    shutil.rmtree(original_folder(garment_id), ignore_errors=True)


@router.post("/{garment_id}/images", response_model=GarmentImageResponse, status_code=status.HTTP_201_CREATED)
async def upload_garment_image(
    garment_id: uuid.UUID,
    file: UploadFile = File(...),
    angle: str = Form("front"),
    is_primary: bool = Form(False),
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db)
):
    result = await db.execute(
        select(Garment).where(Garment.id == garment_id, Garment.user_id == uuid.UUID(current_user_id)).with_for_update()
    )
    garment = result.scalar_one_or_none()

    if not garment:
        raise HTTPException(status_code=404, detail="Peça não encontrada")

    angle = _validate_angle(angle)
    existing = await db.scalar(
        select(func.count(GarmentImage.id)).where(GarmentImage.garment_id == garment_id)
    )
    image = await run_in_threadpool(save_photo, await read_photo(file), garment_id, angle, is_primary or not existing)
    try:
        if image.is_primary:
            await db.execute(
                GarmentImage.__table__.update()
                .where(GarmentImage.garment_id == garment_id)
                .values(is_primary=False)
            )
        db.add(image)
        await db.flush()
        await rebuild_visual_asset(db, garment_id)
        await db.refresh(image)
        await db.commit()
    except Exception:
        delete_photo_files(image)
        raise
    return image


def delete_photo_files(image: GarmentImage) -> None:
    for url in (image.url, image.thumbnail_url, image.processed_url):
        path = _media_to_path(url)
        if path:
            path.unlink(missing_ok=True)
    for path in original_folder(image.garment_id).glob(f"{image.id}.*"):
        path.unlink(missing_ok=True)


@router.get("/{garment_id}/images/{image_id}/original")
async def download_original(
    garment_id: uuid.UUID,
    image_id: uuid.UUID,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
):
    image = await db.scalar(
        select(GarmentImage).join(Garment)
        .where(GarmentImage.id == image_id, Garment.id == garment_id,
               Garment.user_id == uuid.UUID(current_user_id))
    )
    if image is None:
        raise HTTPException(status_code=404, detail="Foto não encontrada.")
    path = next(original_folder(garment_id).glob(f"{image_id}.*"), None)
    if path is None:
        raise HTTPException(status_code=404, detail="Esta foto anterior ao novo cadastro tem apenas a versão otimizada.")
    return FileResponse(path, filename=f"{image.angle}{path.suffix}", headers={"Cache-Control": "private, no-store"})


@router.patch("/{garment_id}/images/{image_id}", response_model=GarmentImageResponse)
async def update_garment_image_angle(
    garment_id: uuid.UUID,
    image_id: uuid.UUID,
    angle: Optional[str] = Form(None),
    is_primary: Optional[bool] = Form(None),
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db)
):
    result = await db.execute(
        select(GarmentImage)
        .join(Garment)
        .where(
            GarmentImage.id == image_id,
            Garment.id == garment_id,
            Garment.user_id == uuid.UUID(current_user_id),
        ).with_for_update(of=Garment)
    )
    image = result.scalar_one_or_none()
    if not image:
        raise HTTPException(status_code=404, detail="Imagem não encontrada")

    if angle is not None:
        image.angle = _validate_angle(angle)
    if is_primary is not None:
        if is_primary:
            await db.execute(
                GarmentImage.__table__.update()
                .where(GarmentImage.garment_id == garment_id, GarmentImage.id != image_id)
                .values(is_primary=False)
            )
        image.is_primary = is_primary

    await db.flush()
    await rebuild_visual_asset(db, garment_id)
    await db.refresh(image)
    return image


@router.delete("/{garment_id}/images/{image_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_garment_image(
    garment_id: uuid.UUID,
    image_id: uuid.UUID,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db)
):
    result = await db.execute(
        select(GarmentImage)
        .join(Garment)
        .where(GarmentImage.id == image_id, Garment.id == garment_id, Garment.user_id == uuid.UUID(current_user_id))
        .with_for_update(of=Garment)
    )
    image = result.scalar_one_or_none()
    
    if not image:
        raise HTTPException(status_code=404, detail="Imagem não encontrada")

    garment_id_value = image.garment_id
    await db.delete(image)
    await db.flush()

    # Sem a foto principal o ativo é remontado (ou removido) — nada fica
    # apontando para um arquivo inexistente.
    if image.is_primary:
        replacement = await db.scalar(
            select(GarmentImage).where(GarmentImage.garment_id == garment_id_value)
            .order_by((GarmentImage.angle == "front").desc(), GarmentImage.created_at).limit(1)
        )
        if replacement:
            replacement.is_primary = True
            await db.flush()
    await rebuild_visual_asset(db, garment_id_value)
    await db.commit()
    delete_photo_files(image)


@router.post("/{garment_id}/reprocess", response_model=dict)
async def reprocess_garment_visuals(
    garment_id: uuid.UUID,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db)
):
    """Reprocessa o ativo visual a partir das fotos já cadastradas.

    Caminho de recuperação quando o processamento falhou (ex.: servidor sem
    memória) — nenhuma foto nova é necessária e nada original é descartado.
    """
    result = await db.execute(
        select(Garment).where(Garment.id == garment_id, Garment.user_id == uuid.UUID(current_user_id)).with_for_update()
    )
    garment = result.scalar_one_or_none()
    if not garment:
        raise HTTPException(status_code=404, detail="Peça não encontrada")

    image_count = await db.execute(
        select(func.count(GarmentImage.id)).where(GarmentImage.garment_id == garment_id)
    )
    if (image_count.scalar() or 0) == 0:
        raise HTTPException(status_code=400, detail="Adicione uma foto antes de reprocessar.")

    asset = await rebuild_visual_asset(db, garment_id)
    return {
        "asset_status": garment.asset_status,
        "asset": GarmentAssetResponse.model_validate(asset) if asset else None,
    }


@router.post("/analyze-photo", response_model=dict)
async def analyze_photo_preview(
    file: UploadFile = File(...),
    use_ai: bool = Form(False),
    current_user_id: str = Depends(get_current_user_id),
):
    """Analisa uma foto antes do cadastro (prévia de conferência).

    Mede paleta e proporção do arquivo enviado com Pillow, localmente. Não
    adivinha categoria nem substitui a imagem por outra: devolve o que foi
    medido para o usuário conferir antes de salvar.
    """
    picture, _ = await run_in_threadpool(decode_photo, await read_photo(file))
    picture.thumbnail((1200, 1200))
    measured = await run_in_threadpool(image_processing.analyze_picture, picture)
    if use_ai:
        if not fashion_ai.configured():
            raise HTTPException(status_code=503, detail="A análise por IA ainda não foi configurada no servidor.")
        try:
            metadata = await fashion_ai.analyze_photo(picture)
        except fashion_ai.FashionAIUnavailable as exc:
            raise HTTPException(status_code=502, detail="A análise por IA está temporariamente indisponível.") from exc
        measured["suggestions"] = metadata.model_dump()
    return measured


@router.post("/{garment_id}/analyze", response_model=dict)
async def analyze_garment(
    garment_id: uuid.UUID,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db)
):
    """Analisa a peça usando a foto realmente enviada (e não uma descrição).

    A cor principal sugerida sai da paleta medida no recorte da peça; a
    categoria continua sendo a informada no cadastro, porque classificá-la por
    visão exigiria um modelo treinado para isso.
    """
    result = await db.execute(
        select(Garment).where(Garment.id == garment_id, Garment.user_id == uuid.UUID(current_user_id))
    )
    garment = result.scalar_one_or_none()

    if not garment:
        raise HTTPException(status_code=404, detail="Peça não encontrada")

    images = await db.execute(
        select(GarmentImage)
        .where(GarmentImage.garment_id == garment_id)
        .order_by(GarmentImage.is_primary.desc(), GarmentImage.created_at.asc())
    )
    primary = images.scalars().first()
    if primary is None:
        raise HTTPException(status_code=400, detail="Cadastre uma foto para analisar a peça.")

    path = _media_to_path(primary.url)
    picture = image_processing.load_picture(path) if path else None
    if picture is None:
        raise HTTPException(status_code=415, detail="A foto salva não pôde ser lida.")

    analysis = image_processing.analyze_picture(picture)
    dominant = analysis.get("dominant_color") or {}

    return {
        "garment_id": str(garment.id),
        "source_image": {
            "id": str(primary.id),
            "url": primary.url,
            "processed_url": primary.processed_url,
            "background_removed": primary.background_removed,
        },
        "analysis": analysis,
        "suggestions": {
            "primary_color": dominant.get("name"),
            "primary_color_hex": dominant.get("hex"),
            "color_confidence": dominant.get("share"),
            "note": (
                "Cor medida no recorte da peça enviada. Confira antes de aplicar: "
                "a medição não substitui o seu olhar sobre a foto."
            ),
        },
        "asset_status": garment.asset_status,
    }
