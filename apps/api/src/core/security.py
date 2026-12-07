from datetime import datetime, timedelta
from typing import Optional
from jose import jwt, JWTError
from passlib.context import CryptContext
from fastapi import HTTPException, status, Depends
from fastapi.security import OAuth2PasswordBearer
from pydantic import BaseModel, ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from uuid import UUID

from src.core.config import settings
from src.db.session import get_db
from src.models import User


pwd_context = CryptContext(schemes=["bcrypt_sha256", "bcrypt"], deprecated="auto")
oauth2_scheme = OAuth2PasswordBearer(tokenUrl=f"{settings.API_V1_PREFIX}/auth/login")


class TokenData(BaseModel):
    sub: str
    email: str
    exp: int
    iat: int
    type: str = "access"
    ver: int = 0


class Token(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int


def verify_password(plain_password: str, hashed_password: str) -> bool:
    return pwd_context.verify(plain_password, hashed_password)


def get_password_hash(password: str) -> str:
    return pwd_context.hash(password)


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    if expires_delta:
        expire = datetime.utcnow() + expires_delta
    else:
        expire = datetime.utcnow() + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode.update({"exp": expire, "iat": datetime.utcnow(), "type": "access"})
    encoded_jwt = jwt.encode(to_encode, settings.SECRET_KEY, algorithm=settings.ALGORITHM)
    return encoded_jwt


def create_refresh_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    if expires_delta:
        expire = datetime.utcnow() + expires_delta
    else:
        expire = datetime.utcnow() + timedelta(days=30)
    to_encode.update({"exp": expire, "iat": datetime.utcnow(), "type": "refresh"})
    encoded_jwt = jwt.encode(to_encode, settings.SECRET_KEY, algorithm=settings.ALGORITHM)
    return encoded_jwt


def decode_token(token: str) -> TokenData:
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        data = TokenData(**payload)
        UUID(data.sub)
        return data
    except (JWTError, ValidationError, ValueError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sessão inválida ou expirada",
            headers={"WWW-Authenticate": "Bearer"},
        )


def create_token_pair(user_id: str, email: str, version: int = 0) -> Token:
    claims = {"sub": user_id, "email": email, "ver": version}
    access_token = create_access_token(claims)
    refresh_token = create_refresh_token(claims)
    return Token(
        access_token=access_token,
        refresh_token=refresh_token,
        expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    )


def create_account_link_token(user: User, purpose: str) -> str:
    now = datetime.utcnow()
    return jwt.encode({
        "sub": str(user.id), "email": user.email, "iat": now, "exp": now + timedelta(minutes=30),
        "type": purpose, "ver": user.session_version,
    }, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def create_recovery_token(user: User) -> str:
    return create_account_link_token(user, "password_reset")


async def get_current_user_id(token: str = Depends(oauth2_scheme), db: AsyncSession = Depends(get_db)) -> str:
    token_data = decode_token(token)
    account = None
    if token_data.type == "access":
        account = (await db.execute(
            select(User.session_version, User.email_verified).where(User.id == UUID(token_data.sub))
        )).one_or_none()
    if account is None or token_data.ver != account.session_version:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sessão inválida ou expirada",
            headers={"WWW-Authenticate": "Bearer"},
        )
    if settings.email_verification_required and not account.email_verified:
        raise HTTPException(status_code=403, detail="Confirme o e-mail antes de acessar sua conta.")
    return token_data.sub


async def get_current_user(token: str = Depends(oauth2_scheme)) -> TokenData:
    return decode_token(token)
