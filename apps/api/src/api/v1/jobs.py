from fastapi import APIRouter, Depends, HTTPException, status, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
import uuid
from datetime import datetime, timezone
from typing import Optional
import math

from src.db.session import get_db
from src.models import GenerationJob
from src.schemas import GenerationJobResponse, JobStatusResponse
from src.core.security import get_current_user_id

router = APIRouter()


@router.get("", response_model=dict)
async def list_jobs(
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
    status_filter: Optional[str] = Query(None, alias="status"),
    type_filter: Optional[str] = Query(None, alias="type"),
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100)
):
    query = select(GenerationJob).where(GenerationJob.user_id == uuid.UUID(current_user_id))
    count_query = select(func.count(GenerationJob.id)).where(GenerationJob.user_id == uuid.UUID(current_user_id))
    
    if status_filter:
        query = query.where(GenerationJob.status == status_filter)
        count_query = count_query.where(GenerationJob.status == status_filter)
    
    if type_filter:
        query = query.where(GenerationJob.type == type_filter)
        count_query = count_query.where(GenerationJob.type == type_filter)
    
    query = query.order_by(GenerationJob.created_at.desc())
    
    total_result = await db.execute(count_query)
    total = total_result.scalar() or 0
    
    offset = (page - 1) * limit
    query = query.offset(offset).limit(limit)
    
    result = await db.execute(query)
    jobs = result.scalars().all()
    
    total_pages = math.ceil(total / limit) if total > 0 else 0
    
    return {
        "data": [GenerationJobResponse.model_validate(job) for job in jobs],
        "meta": {
            "page": page,
            "limit": limit,
            "total": total,
            "totalPages": total_pages,
        }
    }


@router.post("")
async def create_job(
    current_user_id: str = Depends(get_current_user_id),
):
    raise HTTPException(status_code=503, detail="A geração em fila está indisponível.")


@router.get("/{job_id}", response_model=JobStatusResponse)
async def get_job_status(
    job_id: uuid.UUID,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db)
):
    result = await db.execute(
        select(GenerationJob)
        .where(GenerationJob.id == job_id, GenerationJob.user_id == uuid.UUID(current_user_id))
    )
    job = result.scalar_one_or_none()
    
    if not job:
        raise HTTPException(status_code=404, detail="Job não encontrado")
    
    # Estimate time remaining based on status
    estimated = None
    if job.status == "processing" and 0 < job.progress < 100 and job.started_at:
        started = job.started_at if job.started_at.tzinfo else job.started_at.replace(tzinfo=timezone.utc)
        elapsed = max(0, (datetime.now(timezone.utc) - started).total_seconds())
        estimated = int((elapsed / job.progress) * (100 - job.progress))
    
    return JobStatusResponse(job=job, estimated_time_remaining=estimated)


@router.delete("/{job_id}", status_code=status.HTTP_204_NO_CONTENT)
async def cancel_job(
    job_id: uuid.UUID,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db)
):
    result = await db.execute(
        select(GenerationJob)
        .where(GenerationJob.id == job_id, GenerationJob.user_id == uuid.UUID(current_user_id))
    )
    job = result.scalar_one_or_none()
    
    if not job:
        raise HTTPException(status_code=404, detail="Job não encontrado")
    
    if job.status in ["completed", "failed", "cancelled"]:
        raise HTTPException(status_code=400, detail="Job já finalizado")
    
    job.status = "cancelled"
    job.completed_at = datetime.utcnow()
