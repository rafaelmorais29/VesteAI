from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from sqlalchemy.orm import selectinload
import uuid
from typing import List

from src.db.session import get_db
from src.models import Shelf, ShelfItem, Garment
from src.schemas import (
    ShelfResponse, ShelfCreate, ShelfUpdate,
    ShelfItemResponse, AddToShelfRequest, ReorderShelfItemsRequest
)
from src.core.security import get_current_user_id

router = APIRouter()


@router.get("", response_model=List[ShelfResponse])
async def list_shelves(current_user_id: str = Depends(get_current_user_id), db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        select(Shelf)
        .where(Shelf.user_id == uuid.UUID(current_user_id))
        .order_by(Shelf.is_system.desc(), Shelf.sort_order, Shelf.created_at)
        .options(selectinload(Shelf.items))
    )
    return [
        ShelfResponse.model_validate(shelf).model_copy(update={"garment_count": len(shelf.items)})
        for shelf in result.scalars()
    ]


@router.post("", response_model=ShelfResponse, status_code=status.HTTP_201_CREATED)
async def create_shelf(
    data: ShelfCreate,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db)
):
    # Get max sort_order
    result = await db.execute(
        select(func.max(Shelf.sort_order)).where(Shelf.user_id == uuid.UUID(current_user_id))
    )
    max_sort = result.scalar() or 0
    
    shelf = Shelf(
        user_id=uuid.UUID(current_user_id),
        sort_order=max_sort + 1,
        **data.model_dump()
    )
    db.add(shelf)
    await db.flush()
    return shelf


@router.get("/{shelf_id}", response_model=ShelfResponse)
async def get_shelf(shelf_id: uuid.UUID, current_user_id: str = Depends(get_current_user_id), db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        select(Shelf)
        .where(Shelf.id == shelf_id, Shelf.user_id == uuid.UUID(current_user_id))
        .options(selectinload(Shelf.items))
    )
    shelf = result.scalar_one_or_none()
    
    if not shelf:
        raise HTTPException(status_code=404, detail="Prateleira não encontrada")
    return ShelfResponse.model_validate(shelf).model_copy(update={"garment_count": len(shelf.items)})


@router.get("/{shelf_id}/items", response_model=List[ShelfItemResponse])
async def list_shelf_items(
    shelf_id: uuid.UUID, current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
):
    shelf = await db.scalar(select(Shelf.id).where(Shelf.id == shelf_id, Shelf.user_id == uuid.UUID(current_user_id)))
    if shelf is None:
        raise HTTPException(status_code=404, detail="Coleção não encontrada.")
    return (await db.scalars(select(ShelfItem).where(ShelfItem.shelf_id == shelf_id)
                            .order_by(ShelfItem.sort_order, ShelfItem.id))).all()


@router.put("/{shelf_id}", response_model=ShelfResponse)
async def update_shelf(
    shelf_id: uuid.UUID,
    data: ShelfUpdate,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db)
):
    result = await db.execute(
        select(Shelf).where(Shelf.id == shelf_id, Shelf.user_id == uuid.UUID(current_user_id))
    )
    shelf = result.scalar_one_or_none()
    
    if not shelf:
        raise HTTPException(status_code=404, detail="Prateleira não encontrada")
    
    if shelf.is_system:
        raise HTTPException(status_code=400, detail="Não é possível modificar prateleiras do sistema")
    
    for key, value in data.model_dump(exclude_unset=True).items():
        setattr(shelf, key, value)
    
    await db.flush()
    return shelf


@router.delete("/{shelf_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_shelf(shelf_id: uuid.UUID, current_user_id: str = Depends(get_current_user_id), db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        select(Shelf).where(Shelf.id == shelf_id, Shelf.user_id == uuid.UUID(current_user_id))
    )
    shelf = result.scalar_one_or_none()
    
    if not shelf:
        raise HTTPException(status_code=404, detail="Prateleira não encontrada")
    
    if shelf.is_system:
        raise HTTPException(status_code=400, detail="Não é possível excluir prateleiras do sistema")
    
    await db.delete(shelf)


@router.post("/{shelf_id}/items", response_model=List[ShelfItemResponse])
async def add_to_shelf(
    shelf_id: uuid.UUID,
    data: AddToShelfRequest,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db)
):
    # Verify shelf ownership
    result = await db.execute(
        select(Shelf).where(Shelf.id == shelf_id, Shelf.user_id == uuid.UUID(current_user_id))
    )
    shelf = result.scalar_one_or_none()
    
    if not shelf:
        raise HTTPException(status_code=404, detail="Prateleira não encontrada")
    
    # Verify garments belong to user
    result = await db.execute(
        select(Garment.id).where(Garment.id.in_(data.garment_ids), Garment.user_id == uuid.UUID(current_user_id))
    )
    valid_garment_ids = set(result.scalars().all())
    
    invalid_ids = set(data.garment_ids) - valid_garment_ids
    if invalid_ids:
        raise HTTPException(status_code=400, detail=f"Peças não encontradas: {invalid_ids}")
    
    # Get max sort_order
    result = await db.execute(
        select(func.max(ShelfItem.sort_order)).where(ShelfItem.shelf_id == shelf_id)
    )
    max_sort = result.scalar() or 0
    
    items = []
    for i, garment_id in enumerate(dict.fromkeys(data.garment_ids)):
        # Check if already in shelf
        result = await db.execute(
            select(ShelfItem).where(ShelfItem.shelf_id == shelf_id, ShelfItem.garment_id == garment_id)
        )
        existing = result.scalar_one_or_none()
        
        if existing:
            existing.sort_order = max_sort + i + 1
            items.append(existing)
        else:
            item = ShelfItem(
                shelf_id=shelf_id,
                garment_id=garment_id,
                sort_order=max_sort + i + 1,
            )
            db.add(item)
            items.append(item)
    
    # Update garment count
    await db.flush()
    shelf.garment_count = await db.scalar(select(func.count()).select_from(ShelfItem).where(ShelfItem.shelf_id == shelf_id))
    return items


@router.delete("/{shelf_id}/items/{garment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_from_shelf(
    shelf_id: uuid.UUID,
    garment_id: uuid.UUID,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db)
):
    result = await db.execute(
        select(ShelfItem)
        .join(Shelf)
        .where(ShelfItem.shelf_id == shelf_id, ShelfItem.garment_id == garment_id, Shelf.user_id == uuid.UUID(current_user_id))
    )
    item = result.scalar_one_or_none()
    
    if not item:
        raise HTTPException(status_code=404, detail="Item não encontrado na prateleira")
    
    await db.delete(item)
    
    # Update garment count
    result = await db.execute(select(Shelf).where(Shelf.id == shelf_id))
    shelf = result.scalar_one()
    await db.flush()
    shelf.garment_count = await db.scalar(select(func.count()).select_from(ShelfItem).where(ShelfItem.shelf_id == shelf_id))


@router.put("/{shelf_id}/reorder")
async def reorder_shelf_items(
    shelf_id: uuid.UUID,
    data: ReorderShelfItemsRequest,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db)
):
    result = await db.execute(
        select(Shelf).where(Shelf.id == shelf_id, Shelf.user_id == uuid.UUID(current_user_id))
    )
    shelf = result.scalar_one_or_none()
    
    if not shelf:
        raise HTTPException(status_code=404, detail="Prateleira não encontrada")
    
    for item_data in data.items:
        result = await db.execute(
            select(ShelfItem).where(
                ShelfItem.shelf_id == shelf_id,
                ShelfItem.garment_id == item_data["garmentId"]
            )
        )
        item = result.scalar_one_or_none()
        if item:
            item.sort_order = item_data["sortOrder"]
    
    return {"message": "Ordem atualizada"}
