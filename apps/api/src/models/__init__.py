import uuid
from datetime import datetime
from typing import Optional, List, Dict, Any
from sqlalchemy import (
    String, Text, Integer, Float, Boolean, DateTime, Date, ForeignKey,
    Index, UniqueConstraint, JSON
)
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.dialects.postgresql import UUID as PG_UUID, JSONB

from src.db.session import Base

# List columns are stored as JSON so the same schema works on PostgreSQL and on
# SQLite (local development). On PostgreSQL we prefer JSONB.
StringList = JSON().with_variant(JSONB(), "postgresql")
JSONList = JSON().with_variant(JSONB(), "postgresql")


class User(Base):
    __tablename__ = "users"
    
    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False, index=True)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    session_version: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    recovery_requested_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    full_name: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    avatar_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    role: Mapped[str] = mapped_column(String(20), default="user", nullable=False)
    email_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    last_sign_in_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    
    profile: Mapped[Optional["Profile"]] = relationship(back_populates="user", uselist=False, cascade="all, delete-orphan")
    avatar_profiles: Mapped[List["AvatarProfile"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    style_preferences: Mapped[Optional["StylePreferences"]] = relationship(back_populates="user", uselist=False, cascade="all, delete-orphan")
    garments: Mapped[List["Garment"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    shelves: Mapped[List["Shelf"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    outfits: Mapped[List["Outfit"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    generation_jobs: Mapped[List["GenerationJob"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    recommendation_history: Mapped[List["RecommendationHistory"]] = relationship(back_populates="user", cascade="all, delete-orphan")


class Profile(Base):
    __tablename__ = "profiles"
    
    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False)
    display_name: Mapped[str] = mapped_column(String(50), nullable=False)
    bio: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    birth_date: Mapped[Optional[datetime]] = mapped_column(Date, nullable=True)
    gender: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    height_cm: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    weight_kg: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    default_city: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    default_country: Mapped[str] = mapped_column(String(100), default="Brasil", nullable=False)
    latitude: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    longitude: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    # Tarefa 3: como a localização foi definida ("gps" = navegador, "manual" =
    # cidade buscada) e se a geolocalização do navegador foi permitida.
    # Coordenadas só existem se o usuário escolheu guardar.
    location_source: Mapped[Optional[str]] = mapped_column(String(10), nullable=True)
    geolocation_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    learn_from_feedback: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False, server_default="true")
    weather_alerts: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False, server_default="true")
    timezone: Mapped[str] = mapped_column(String(50), default="America/Sao_Paulo", nullable=False)
    locale: Mapped[str] = mapped_column(String(10), default="pt-BR", nullable=False)
    currency: Mapped[str] = mapped_column(String(3), default="BRL", nullable=False)
    units: Mapped[str] = mapped_column(String(10), default="metric", nullable=False)
    marketing_opt_in: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    
    user: Mapped["User"] = relationship(back_populates="profile")


class AvatarProfile(Base):
    __tablename__ = "avatar_profiles"
    
    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(50), default="Avatar Principal", nullable=False)
    is_default: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    base_model_id: Mapped[str] = mapped_column(String(100), nullable=False)
    body_shape: Mapped[str] = mapped_column(String(12), nullable=False, default="neutral", server_default="neutral")
    body_type: Mapped[str] = mapped_column(String(20), default="average", nullable=False)
    height_cm: Mapped[int] = mapped_column(Integer, nullable=False)
    weight_kg: Mapped[float] = mapped_column(Float, nullable=False)
    shoulders_cm: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    chest_cm: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    waist_cm: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    hips_cm: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    arm_length_cm: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    leg_length_cm: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    bicep_cm: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    thigh_cm: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    # Tarefa 2: panturrilha (circunferência) e proporção tronco × pernas
    # (linha do entrepernas como % da altura total, ex.: 47.5 = pernas com
    # 47.5% da altura). Ambas são opcionais: perfis antigos continuam válidos.
    calf_cm: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    leg_proportion: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    neck_cm: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    skin_tone: Mapped[str] = mapped_column(String(7), default="#E8C5A0", nullable=False)
    appearance: Mapped[Optional[Dict[str, str]]] = mapped_column(JSON, nullable=True)
    # Personalização facial por foto (Tarefa: rosto por fotografia). Opcional:
    # perfis sem face continuam usando a cabeça padrão do manequim.
    face_photo_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    face_texture_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    # Proporções do rosto derivadas da foto (blend paramétrico do crânio):
    # {width_ratio, jaw_width_ratio, face_height_ratio, symmetric, skin_rgb}.
    face_metrics: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    
    user: Mapped["User"] = relationship(back_populates="avatar_profiles")
    
    __table_args__ = (
        Index("ix_avatar_profiles_user_default", "user_id", "is_default"),
    )


class StylePreferences(Base):
    __tablename__ = "style_preferences"
    
    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False)
    preferred_styles: Mapped[List[str]] = mapped_column(StringList, default=list, nullable=False)
    avoided_styles: Mapped[List[str]] = mapped_column(StringList, default=list, nullable=False)
    favorite_colors: Mapped[List[str]] = mapped_column(StringList, default=list, nullable=False)
    avoided_colors: Mapped[List[str]] = mapped_column(StringList, default=list, nullable=False)
    comfort_priority: Mapped[int] = mapped_column(Integer, default=7, nullable=False)
    formality_preference: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    preferred_occasions: Mapped[List[str]] = mapped_column(StringList, default=list, nullable=False)
    avoided_occasions: Mapped[List[str]] = mapped_column(StringList, default=list, nullable=False)
    fit_preference: Mapped[str] = mapped_column(String(20), default="regular", nullable=False)
    layering_preference: Mapped[str] = mapped_column(String(20), default="moderate", nullable=False)
    accessory_level: Mapped[str] = mapped_column(String(20), default="moderate", nullable=False)
    shoe_preference: Mapped[str] = mapped_column(String(20), default="mixed", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    
    user: Mapped["User"] = relationship(back_populates="style_preferences")


class Garment(Base):
    __tablename__ = "garments"
    
    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    category: Mapped[str] = mapped_column(String(30), nullable=False, index=True)
    subcategory: Mapped[Optional[str]] = mapped_column(String(50), nullable=True, index=True)
    custom_category: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    cut: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    brand: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    primary_color: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    secondary_colors: Mapped[List[str]] = mapped_column(StringList, default=list, nullable=False)
    pattern: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    material: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    material_composition: Mapped[Dict[str, int]] = mapped_column(JSON, default=dict, nullable=False)
    label_size: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    measurements: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSON, nullable=True)
    season: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    style: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    occasions: Mapped[List[str]] = mapped_column(StringList, default=list, nullable=False)
    formality: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    condition: Mapped[str] = mapped_column(String(20), default="good", nullable=False)
    purchase_date: Mapped[Optional[datetime]] = mapped_column(Date, nullable=True)
    purchase_price: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    currency: Mapped[str] = mapped_column(String(3), default="BRL", nullable=False)
    tags: Mapped[List[str]] = mapped_column(StringList, default=list, nullable=False)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    is_favorite: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_archived: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    wear_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    last_worn_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    asset_status: Mapped[str] = mapped_column(String(20), default="none", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    
    user: Mapped["User"] = relationship(back_populates="garments")
    images: Mapped[List["GarmentImage"]] = relationship(back_populates="garment", cascade="all, delete-orphan")
    asset: Mapped[Optional["GarmentAsset"]] = relationship(back_populates="garment", uselist=False, cascade="all, delete-orphan")
    shelf_items: Mapped[List["ShelfItem"]] = relationship(back_populates="garment", cascade="all, delete-orphan")
    outfit_items: Mapped[List["OutfitItem"]] = relationship(back_populates="garment", cascade="all, delete-orphan")
    
    __table_args__ = (
        Index("ix_garments_user_category", "user_id", "category"),
        Index("ix_garments_user_favorite", "user_id", "is_favorite"),
        Index("ix_garments_user_archived", "user_id", "is_archived"),
    )


class GarmentImage(Base):
    __tablename__ = "garment_images"
    
    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    garment_id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("garments.id", ondelete="CASCADE"), nullable=False, index=True)
    url: Mapped[str] = mapped_column(String(500), nullable=False)
    thumbnail_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    angle: Mapped[str] = mapped_column(String(20), default="front", nullable=False)
    is_primary: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    width: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    height: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    file_size: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    mime_type: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    background_removed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    processed_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow, nullable=False)
    
    garment: Mapped["Garment"] = relationship(back_populates="images")
    
    __table_args__ = (
        Index("ix_garment_images_garment_primary", "garment_id", "is_primary"),
    )


class GarmentAsset(Base):
    __tablename__ = "garment_assets"
    
    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    garment_id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("garments.id", ondelete="CASCADE"), unique=True, nullable=False)
    url: Mapped[str] = mapped_column(String(500), nullable=False)
    format: Mapped[str] = mapped_column(String(10), default="glb", nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    provider: Mapped[str] = mapped_column(String(50), nullable=False)
    quality: Mapped[str] = mapped_column(String(20), default="medium", nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="pending", nullable=False)
    file_size: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    triangles: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    textures: Mapped[List[str]] = mapped_column(StringList, default=list, nullable=False)
    morph_targets: Mapped[List[str]] = mapped_column(StringList, default=list, nullable=False)
    error_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    processing_started_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    processing_completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    
    garment: Mapped["Garment"] = relationship(back_populates="asset")


class Shelf(Base):
    __tablename__ = "shelves"
    
    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(50), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    icon: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    cover_image_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    color: Mapped[str] = mapped_column(String(7), default="#6b21a8", nullable=False)
    is_system: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    garment_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    
    user: Mapped["User"] = relationship(back_populates="shelves")
    items: Mapped[List["ShelfItem"]] = relationship(back_populates="shelf", cascade="all, delete-orphan")
    
    __table_args__ = (
        Index("ix_shelves_user_sort", "user_id", "sort_order"),
    )


class ShelfItem(Base):
    __tablename__ = "shelf_items"
    
    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    shelf_id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("shelves.id", ondelete="CASCADE"), nullable=False, index=True)
    garment_id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("garments.id", ondelete="CASCADE"), nullable=False, index=True)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    added_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow, nullable=False)
    
    shelf: Mapped["Shelf"] = relationship(back_populates="items")
    garment: Mapped["Garment"] = relationship(back_populates="shelf_items")
    
    __table_args__ = (
        UniqueConstraint("shelf_id", "garment_id", name="uq_shelf_garment"),
        Index("ix_shelf_items_shelf_order", "shelf_id", "sort_order"),
    )


class Outfit(Base):
    __tablename__ = "outfits"
    
    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    avatar_id: Mapped[Optional[uuid.UUID]] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("avatar_profiles.id", ondelete="SET NULL"), nullable=True)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    occasion: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    tags: Mapped[List[str]] = mapped_column(StringList, default=list, nullable=False)
    preview_image_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    thumbnail_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    is_favorite: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_archived: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    wear_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    last_worn_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    rating: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    
    user: Mapped["User"] = relationship(back_populates="outfits")
    avatar: Mapped[Optional["AvatarProfile"]] = relationship()
    items: Mapped[List["OutfitItem"]] = relationship(back_populates="outfit", cascade="all, delete-orphan")
    
    __table_args__ = (
        Index("ix_outfits_user_favorite", "user_id", "is_favorite"),
        Index("ix_outfits_user_archived", "user_id", "is_archived"),
        Index("ix_outfits_user_occasion", "user_id", "occasion"),
    )


class OutfitItem(Base):
    __tablename__ = "outfit_items"
    
    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    outfit_id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("outfits.id", ondelete="CASCADE"), nullable=False, index=True)
    garment_id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("garments.id", ondelete="CASCADE"), nullable=False, index=True)
    layer: Mapped[str] = mapped_column(String(30), nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    position: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSON, nullable=True)
    is_visible: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow, nullable=False)
    
    outfit: Mapped["Outfit"] = relationship(back_populates="items")
    garment: Mapped["Garment"] = relationship(back_populates="outfit_items")
    
    __table_args__ = (
        Index("ix_outfit_items_outfit_layer", "outfit_id", "layer"),
    )


class WeatherCache(Base):
    __tablename__ = "weather_cache"
    
    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    latitude: Mapped[float] = mapped_column(Float, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, nullable=False)
    city: Mapped[str] = mapped_column(String(100), nullable=False)
    country: Mapped[str] = mapped_column(String(100), nullable=False)
    data: Mapped[Dict[str, Any]] = mapped_column(JSON, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow, nullable=False)
    
    __table_args__ = (
        Index("ix_weather_cache_location", "latitude", "longitude"),
    )


class GenerationJob(Base):
    __tablename__ = "generation_jobs"
    
    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    type: Mapped[str] = mapped_column(String(30), nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="queued", nullable=False, index=True)
    progress: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    input_data: Mapped[Dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    output_data: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSON, nullable=True)
    error: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    max_attempts: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    provider: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    started_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    
    user: Mapped["User"] = relationship(back_populates="generation_jobs")
    
    __table_args__ = (
        Index("ix_generation_jobs_user_status", "user_id", "status"),
    )


class RecommendationHistory(Base):
    __tablename__ = "recommendation_history"
    
    id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    event_description: Mapped[str] = mapped_column(Text, nullable=False)
    parsed_event: Mapped[Dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    weather_data: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSON, nullable=True)
    recommendations: Mapped[List[Dict[str, Any]]] = mapped_column(JSONList, default=list, nullable=False)
    selected_recommendation_id: Mapped[Optional[uuid.UUID]] = mapped_column(PG_UUID(as_uuid=True), nullable=True)
    feedback: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSON, nullable=True)
    provider: Mapped[str] = mapped_column(String(20), nullable=False)
    model: Mapped[str] = mapped_column(String(50), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=datetime.utcnow, nullable=False)
    
    user: Mapped["User"] = relationship(back_populates="recommendation_history")
