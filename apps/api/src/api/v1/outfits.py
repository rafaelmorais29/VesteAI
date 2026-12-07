from fastapi import APIRouter, Depends, HTTPException, status, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, or_
from sqlalchemy.orm import selectinload
import uuid
import math

from src.db.session import get_db, list_contains
from src.models import Outfit, OutfitItem, Garment, AvatarProfile
from src.schemas import (
    OutfitResponse, OutfitCreate, OutfitUpdate, OutfitFilters,
    OutfitItemResponse, OutfitItemCreate, OutfitItemUpdate
)
from src.core.security import get_current_user_id

router = APIRouter()


@router.get("", response_model=dict)
async def list_outfits(
    filters: OutfitFilters = Depends(),
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
    tags: list[str] | None = Query(None),
):
    user_uuid = uuid.UUID(current_user_id)
    
    query = select(Outfit).where(Outfit.user_id == user_uuid)
    count_query = select(func.count(Outfit.id)).where(Outfit.user_id == user_uuid)
    
    if filters.occasion:
        query = query.where(Outfit.occasion == filters.occasion)
        count_query = count_query.where(Outfit.occasion == filters.occasion)
    
    if filters.is_favorite is not None:
        query = query.where(Outfit.is_favorite == filters.is_favorite)
        count_query = count_query.where(Outfit.is_favorite == filters.is_favorite)
    
    if filters.is_archived is not None:
        query = query.where(Outfit.is_archived == filters.is_archived)
        count_query = count_query.where(Outfit.is_archived == filters.is_archived)
    else:
        query = query.where(Outfit.is_archived.is_(False))
        count_query = count_query.where(Outfit.is_archived.is_(False))
    
    if tags or filters.tags:
        conditions = list_contains(Outfit.tags, tags or filters.tags, db.get_bind().dialect.name)
        query = query.where(*conditions)
        count_query = count_query.where(*conditions)
    
    if filters.search:
        search_term = f"%{filters.search}%"
        query = query.where(or_(
            Outfit.name.ilike(search_term),
            Outfit.description.ilike(search_term),
            Outfit.notes.ilike(search_term),
        ))
        count_query = count_query.where(or_(
            Outfit.name.ilike(search_term),
            Outfit.description.ilike(search_term),
            Outfit.notes.ilike(search_term),
        ))
    
    sort_column = {
        "createdAt": Outfit.created_at, "name": Outfit.name, "wearCount": Outfit.wear_count,
        "lastWornAt": Outfit.last_worn_at, "rating": Outfit.rating,
    }[filters.sort_by]
    if filters.sort_order == "desc":
        query = query.order_by(sort_column.desc())
    else:
        query = query.order_by(sort_column.asc())
    
    query = query.order_by(Outfit.id)
    total_result = await db.execute(count_query)
    total = total_result.scalar() or 0
    
    offset = (filters.page - 1) * filters.limit
    query = query.offset(offset).limit(filters.limit)
    
    query = query.options(
        selectinload(Outfit.items).selectinload(OutfitItem.garment)
    )
    
    result = await db.execute(query)
    outfits = result.scalars().all()
    
    total_pages = math.ceil(total / filters.limit) if total > 0 else 0
    
    return {
        "data": [OutfitResponse.model_validate(outfit) for outfit in outfits],
        "meta": {
            "page": filters.page,
            "limit": filters.limit,
            "total": total,
            "totalPages": total_pages,
        }
    }


@router.post("", response_model=OutfitResponse, status_code=status.HTTP_201_CREATED)
async def create_outfit(
    data: OutfitCreate,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db)
):
    user_uuid = uuid.UUID(current_user_id)
    
    # Verify avatar if provided
    if data.avatar_id:
        result = await db.execute(
            select(AvatarProfile).where(AvatarProfile.id == data.avatar_id, AvatarProfile.user_id == user_uuid)
        )
        if not result.scalar_one_or_none():
            raise HTTPException(status_code=400, detail="Avatar não encontrado")
    
    # Verify all garments belong to user
    garment_ids = [item.garment_id for item in data.items]
    if garment_ids:
        result = await db.execute(
            select(Garment.id).where(Garment.id.in_(garment_ids), Garment.user_id == user_uuid)
        )
        valid_ids = set(result.scalars().all())
        if len(valid_ids) != len(garment_ids):
            raise HTTPException(status_code=400, detail="Uma ou mais peças não pertencem ao usuário")
    
    outfit = Outfit(
        user_id=user_uuid,
        avatar_id=data.avatar_id,
        name=data.name,
        description=data.description,
        occasion=data.occasion,
        tags=data.tags,
        notes=data.notes,
        is_favorite=data.is_favorite,
    )
    db.add(outfit)
    await db.flush()
    
    # Add items
    for item_data in data.items:
        item = OutfitItem(
            outfit_id=outfit.id,
            **item_data.model_dump()
        )
        db.add(item)
    
    await db.flush()
    await db.refresh(outfit, ["items"])
    return outfit


@router.get("/{outfit_id}", response_model=OutfitResponse)
async def get_outfit(outfit_id: uuid.UUID, current_user_id: str = Depends(get_current_user_id), db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        select(Outfit)
        .where(Outfit.id == outfit_id, Outfit.user_id == uuid.UUID(current_user_id))
        .options(selectinload(Outfit.items).selectinload(OutfitItem.garment))
    )
    outfit = result.scalar_one_or_none()
    
    if not outfit:
        raise HTTPException(status_code=404, detail="Look não encontrado")
    return outfit


@router.put("/{outfit_id}", response_model=OutfitResponse)
async def update_outfit(
    outfit_id: uuid.UUID,
    data: OutfitUpdate,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db)
):
    result = await db.execute(
        select(Outfit).where(Outfit.id == outfit_id, Outfit.user_id == uuid.UUID(current_user_id))
    )
    outfit = result.scalar_one_or_none()
    
    if not outfit:
        raise HTTPException(status_code=404, detail="Look não encontrado")
    
    changes = data.model_dump(exclude_unset=True)
    required = ("name", "tags", "is_favorite", "is_archived")
    if any(field in changes and changes[field] is None for field in required):
        raise HTTPException(status_code=422, detail="Preencha os campos obrigatórios do look.")
    if data.avatar_id and not await db.scalar(select(AvatarProfile.id).where(
        AvatarProfile.id == data.avatar_id, AvatarProfile.user_id == uuid.UUID(current_user_id)
    )):
        raise HTTPException(status_code=404, detail="Avatar não encontrado")

    for key, value in changes.items():
        setattr(outfit, key, value)
    
    await db.flush()
    await db.refresh(outfit, ["items"])
    return outfit


@router.delete("/{outfit_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_outfit(outfit_id: uuid.UUID, current_user_id: str = Depends(get_current_user_id), db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        select(Outfit).where(Outfit.id == outfit_id, Outfit.user_id == uuid.UUID(current_user_id))
    )
    outfit = result.scalar_one_or_none()
    
    if not outfit:
        raise HTTPException(status_code=404, detail="Look não encontrado")
    
    await db.delete(outfit)


@router.post("/{outfit_id}/items", response_model=OutfitItemResponse, status_code=status.HTTP_201_CREATED)
async def add_outfit_item(
    outfit_id: uuid.UUID,
    data: OutfitItemCreate,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db)
):
    result = await db.execute(
        select(Outfit).where(Outfit.id == outfit_id, Outfit.user_id == uuid.UUID(current_user_id))
    )
    outfit = result.scalar_one_or_none()
    
    if not outfit:
        raise HTTPException(status_code=404, detail="Look não encontrado")
    
    # Verify garment belongs to user
    result = await db.execute(
        select(Garment).where(Garment.id == data.garment_id, Garment.user_id == uuid.UUID(current_user_id))
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=400, detail="Peça não encontrada")
    
    item = OutfitItem(outfit_id=outfit_id, **data.model_dump())
    db.add(item)
    await db.flush()
    return item


@router.put("/{outfit_id}/items/{item_id}", response_model=OutfitItemResponse)
async def update_outfit_item(
    outfit_id: uuid.UUID,
    item_id: uuid.UUID,
    data: OutfitItemUpdate,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db)
):
    result = await db.execute(
        select(OutfitItem)
        .join(Outfit)
        .where(OutfitItem.id == item_id, OutfitItem.outfit_id == outfit_id, Outfit.user_id == uuid.UUID(current_user_id))
    )
    item = result.scalar_one_or_none()
    
    if not item:
        raise HTTPException(status_code=404, detail="Item do look não encontrado")
    
    for key, value in data.model_dump(exclude_unset=True).items():
        if key != "id":
            setattr(item, key, value)
    
    await db.flush()
    return item


@router.delete("/{outfit_id}/items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_outfit_item(
    outfit_id: uuid.UUID,
    item_id: uuid.UUID,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db)
):
    result = await db.execute(
        select(OutfitItem)
        .join(Outfit)
        .where(OutfitItem.id == item_id, OutfitItem.outfit_id == outfit_id, Outfit.user_id == uuid.UUID(current_user_id))
    )
    item = result.scalar_one_or_none()
    
    if not item:
        raise HTTPException(status_code=404, detail="Item do look não encontrado")
    
    await db.delete(item)


@router.post("/{outfit_id}/duplicate", response_model=OutfitResponse, status_code=status.HTTP_201_CREATED)
async def duplicate_outfit(
    outfit_id: uuid.UUID,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db)
):
    result = await db.execute(
        select(Outfit)
        .where(Outfit.id == outfit_id, Outfit.user_id == uuid.UUID(current_user_id))
        .options(selectinload(Outfit.items))
    )
    outfit = result.scalar_one_or_none()
    
    if not outfit:
        raise HTTPException(status_code=404, detail="Look não encontrado")
    
    new_outfit = Outfit(
        user_id=uuid.UUID(current_user_id),
        avatar_id=outfit.avatar_id,
        name=f"{outfit.name} (Cópia)",
        description=outfit.description,
        occasion=outfit.occasion,
        tags=outfit.tags,
        notes=outfit.notes,
    )
    db.add(new_outfit)
    await db.flush()
    
    for item in outfit.items:
        new_item = OutfitItem(
            outfit_id=new_outfit.id,
            garment_id=item.garment_id,
            layer=item.layer,
            sort_order=item.sort_order,
            position=item.position,
            is_visible=item.is_visible,
        )
        db.add(new_item)
    
    await db.flush()
    await db.refresh(new_outfit, ["items"])
    return new_outfit
