from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import func, or_, select, update
from sqlalchemy.exc import IntegrityError
from starlette.concurrency import run_in_threadpool
import uuid

from src.core.config import settings
from src.db.session import get_db
from src.models import User, Profile
from src.schemas import (
    Token, RegisterRequest, ResetPasswordRequest, ConfirmPasswordResetRequest,
    UpdatePasswordRequest, UserResponse, VerificationPending, ConfirmEmailRequest,
)
from src.core.security import (
    verify_password, get_password_hash, create_account_link_token, create_token_pair, create_recovery_token, decode_token,
    get_current_user_id, get_current_user, TokenData
)
from src.services import recovery_email

router = APIRouter()


@router.post("/login", response_model=Token | VerificationPending)
async def login(background: BackgroundTasks, form_data: OAuth2PasswordRequestForm = Depends(), db: AsyncSession = Depends(get_db)):
    email = form_data.username.strip()
    user = await db.scalar(select(User).where(User.email == email))
    if user is None:
        user = await db.scalar(select(User).where(func.lower(User.email) == email.lower()).order_by(User.created_at))
    
    if not user or not await run_in_threadpool(verify_password, form_data.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Credenciais inválidas",
            headers={"WWW-Authenticate": "Bearer"},
        )
    
    if settings.email_verification_required and not user.email_verified:
        if not recovery_email.configured():
            raise HTTPException(status_code=503, detail="A confirmação por e-mail está indisponível.")
        now = datetime.now(timezone.utc)
        pending = await db.scalar(update(User).where(
            User.id == user.id, User.session_version == user.session_version, User.email_verified.is_(False),
            or_(User.recovery_requested_at.is_(None), User.recovery_requested_at < now - timedelta(minutes=2)),
        ).values(recovery_requested_at=now).returning(User.id).execution_options(synchronize_session=False))
        if pending:
            token = create_account_link_token(user, "email_verification")
            email = user.email
            await db.commit()
            background.add_task(recovery_email.send_verification, email, token)
        return VerificationPending()
    return create_token_pair(str(user.id), user.email, user.session_version)


@router.post("/register", response_model=Token | VerificationPending, status_code=status.HTTP_201_CREATED)
async def register(data: RegisterRequest, background: BackgroundTasks, db: AsyncSession = Depends(get_db)):
    if settings.email_verification_required and not recovery_email.configured():
        raise HTTPException(status_code=503, detail="A confirmação por e-mail está indisponível.")
    email = data.email.lower()
    result = await db.execute(select(User.id).where(func.lower(User.email) == email).limit(1))
    if result.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="E-mail já cadastrado",
        )
    
    user = User(
        email=email,
        password_hash=await run_in_threadpool(get_password_hash, data.password),
        full_name=data.full_name,
        recovery_requested_at=datetime.now(timezone.utc) if settings.email_verification_required else None,
    )
    db.add(user)
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        if await db.scalar(select(User.id).where(User.email == email)):
            raise HTTPException(status_code=400, detail="E-mail já cadastrado") from exc
        raise
    
    profile = Profile(
        user_id=user.id,
        display_name=data.full_name[:50],
    )
    db.add(profile)
    
    if settings.email_verification_required:
        token = create_account_link_token(user, "email_verification")
        await db.commit()
        background.add_task(recovery_email.send_verification, email, token)
        return VerificationPending()

    return create_token_pair(str(user.id), user.email, user.session_version)


@router.post("/verify-email")
async def verify_email(data: ConfirmEmailRequest, db: AsyncSession = Depends(get_db)):
    claims = decode_token(data.token)
    if claims.type != "email_verification":
        raise HTTPException(status_code=400, detail="Link de confirmação inválido.")
    pending = (
        User.id == uuid.UUID(claims.sub), User.email == claims.email,
        User.session_version == claims.ver, User.email_verified.is_(False),
    )
    password_hash = await db.scalar(select(User.password_hash).where(*pending))
    if not password_hash or not await run_in_threadpool(verify_password, data.password, password_hash):
        raise HTTPException(status_code=400, detail="Senha ou link inválido. Entre com sua senha ou recupere a conta.")
    changed = await db.scalar(update(User).where(*pending).values(
        email_verified=True, session_version=User.session_version + 1, recovery_requested_at=None,
    ).returning(User.id))
    if changed is None:
        raise HTTPException(status_code=400, detail="Link já usado ou inválido. Entre para solicitar outro.")
    return {"message": "E-mail confirmado. Agora você pode entrar."}


@router.post("/refresh", response_model=Token)
async def refresh_token(current_user: TokenData = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    if current_user.type != "refresh":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token inválido",
        )
    
    result = await db.execute(select(User).where(User.id == uuid.UUID(current_user.sub)))
    user = result.scalar_one_or_none()
    
    if not user or user.session_version != current_user.ver:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Usuário não encontrado",
        )
    
    if settings.email_verification_required and not user.email_verified:
        raise HTTPException(status_code=403, detail="Confirme o e-mail antes de acessar sua conta.")
    return create_token_pair(str(user.id), user.email, user.session_version)


@router.post("/logout")
async def logout(user_id: str = Depends(get_current_user_id), db: AsyncSession = Depends(get_db)):
    await db.execute(update(User).where(User.id == uuid.UUID(user_id)).values(session_version=User.session_version + 1))
    return {"message": "Sessões encerradas"}


@router.get("/recovery")
async def recovery_status():
    return {"available": recovery_email.configured()}


@router.post("/reset-password", status_code=202)
async def reset_password(data: ResetPasswordRequest, background: BackgroundTasks, db: AsyncSession = Depends(get_db)):
    if not recovery_email.configured():
        raise HTTPException(status_code=503, detail="A recuperação por e-mail está indisponível.")
    now = datetime.now(timezone.utc)
    key = await db.scalar(select(User.id).where(func.lower(User.email) == data.email.lower()).limit(1))
    if key:
        user = await db.scalar(update(User).where(
            User.id == key,
            or_(User.recovery_requested_at.is_(None), User.recovery_requested_at < now - timedelta(minutes=2)),
        ).values(recovery_requested_at=now).returning(User))
        if user:
            await db.commit()
            background.add_task(recovery_email.send, user.email, create_recovery_token(user))
    return {"message": "Se o e-mail estiver cadastrado, você receberá um link para redefinir a senha."}


@router.post("/reset-password/confirm")
async def confirm_reset(data: ConfirmPasswordResetRequest, db: AsyncSession = Depends(get_db)):
    claims = decode_token(data.token)
    if claims.type != "password_reset":
        raise HTTPException(status_code=400, detail="Link inválido ou expirado. Solicite outro link.")
    user_id = uuid.UUID(claims.sub)
    matches = (User.id == user_id, User.email == claims.email, User.session_version == claims.ver)
    if not await db.scalar(select(User.id).where(*matches)):
        raise HTTPException(status_code=400, detail="Link inválido ou expirado. Solicite outro link.")
    password_hash = await run_in_threadpool(get_password_hash, data.new_password)
    changed = await db.scalar(update(User).where(*matches).values(
        password_hash=password_hash, email_verified=True, session_version=User.session_version + 1,
        recovery_requested_at=None,
    ).returning(User.id))
    if not changed:
        raise HTTPException(status_code=400, detail="Link inválido ou expirado. Solicite outro link.")
    return {"message": "Senha redefinida. Entre com a nova senha."}


@router.put("/password")
async def update_password(
    data: UpdatePasswordRequest,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db)
):
    result = await db.execute(select(User).where(User.id == uuid.UUID(current_user_id)))
    user = result.scalar_one_or_none()
    
    if not user or not await run_in_threadpool(verify_password, data.current_password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Senha atual incorreta",
        )
    
    password_hash = await run_in_threadpool(get_password_hash, data.new_password)
    changed = await db.scalar(update(User).where(
        User.id == user.id, User.session_version == user.session_version,
    ).values(password_hash=password_hash, session_version=User.session_version + 1, recovery_requested_at=None).returning(User.id))
    if not changed:
        raise HTTPException(status_code=409, detail="A sessão foi alterada. Entre novamente.")
    return {"message": "Senha atualizada com sucesso"}


@router.get("/me", response_model=UserResponse)
async def get_current_user_info(current_user_id: str = Depends(get_current_user_id), db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(User).where(User.id == uuid.UUID(current_user_id)))
    user = result.scalar_one_or_none()
    
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Usuário não encontrado",
        )
    
    return user
