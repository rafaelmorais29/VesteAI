"""Initial migration

Revision ID: 001
Revises: 
Create Date: 2024-01-01 00:00:00.000000

"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision = '001'
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Enable UUID extension
    op.execute('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"')
    
    # Users table
    op.create_table(
        'users',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text('uuid_generate_v4()')),
        sa.Column('email', sa.String(255), unique=True, nullable=False, index=True),
        sa.Column('password_hash', sa.String(255), nullable=False),
        sa.Column('full_name', sa.String(100), nullable=True),
        sa.Column('avatar_url', sa.String(500), nullable=True),
        sa.Column('role', sa.String(20), nullable=False, server_default='user'),
        sa.Column('email_verified', sa.Boolean(), nullable=False, server_default='false'),
        sa.Column('last_sign_in_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
    )
    
    # Profiles table
    op.create_table(
        'profiles',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text('uuid_generate_v4()')),
        sa.Column('user_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('users.id', ondelete='CASCADE'), unique=True, nullable=False),
        sa.Column('display_name', sa.String(50), nullable=False),
        sa.Column('bio', sa.Text(), nullable=True),
        sa.Column('birth_date', sa.Date(), nullable=True),
        sa.Column('gender', sa.String(30), nullable=True),
        sa.Column('height_cm', sa.Integer(), nullable=True),
        sa.Column('weight_kg', sa.Float(), nullable=True),
        sa.Column('default_city', sa.String(100), nullable=True),
        sa.Column('default_country', sa.String(100), nullable=False, server_default='Brasil'),
        sa.Column('latitude', sa.Float(), nullable=True),
        sa.Column('longitude', sa.Float(), nullable=True),
        sa.Column('timezone', sa.String(50), nullable=False, server_default='America/Sao_Paulo'),
        sa.Column('locale', sa.String(10), nullable=False, server_default='pt-BR'),
        sa.Column('currency', sa.String(3), nullable=False, server_default='BRL'),
        sa.Column('units', sa.String(10), nullable=False, server_default='metric'),
        sa.Column('marketing_opt_in', sa.Boolean(), nullable=False, server_default='false'),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
    )
    
    # Avatar profiles table
    op.create_table(
        'avatar_profiles',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text('uuid_generate_v4()')),
        sa.Column('user_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('name', sa.String(50), nullable=False, server_default='Avatar Principal'),
        sa.Column('is_default', sa.Boolean(), nullable=False, server_default='true'),
        sa.Column('base_model_id', sa.String(100), nullable=False),
        sa.Column('body_type', sa.String(20), nullable=False, server_default='average'),
        sa.Column('height_cm', sa.Integer(), nullable=False),
        sa.Column('weight_kg', sa.Float(), nullable=False),
        sa.Column('shoulders_cm', sa.Float(), nullable=True),
        sa.Column('chest_cm', sa.Float(), nullable=True),
        sa.Column('waist_cm', sa.Float(), nullable=True),
        sa.Column('hips_cm', sa.Float(), nullable=True),
        sa.Column('arm_length_cm', sa.Float(), nullable=True),
        sa.Column('leg_length_cm', sa.Float(), nullable=True),
        sa.Column('bicep_cm', sa.Float(), nullable=True),
        sa.Column('thigh_cm', sa.Float(), nullable=True),
        sa.Column('neck_cm', sa.Float(), nullable=True),
        sa.Column('skin_tone', sa.String(7), nullable=False, server_default='#E8C5A0'),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
    )
    op.create_index('ix_avatar_profiles_user_default', 'avatar_profiles', ['user_id', 'is_default'])
    
    # Style preferences table
    op.create_table(
        'style_preferences',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text('uuid_generate_v4()')),
        sa.Column('user_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('users.id', ondelete='CASCADE'), unique=True, nullable=False),
        sa.Column('preferred_styles', postgresql.ARRAY(sa.String()), nullable=False, server_default='{}'),
        sa.Column('avoided_styles', postgresql.ARRAY(sa.String()), nullable=False, server_default='{}'),
        sa.Column('favorite_colors', postgresql.ARRAY(sa.String()), nullable=False, server_default='{}'),
        sa.Column('avoided_colors', postgresql.ARRAY(sa.String()), nullable=False, server_default='{}'),
        sa.Column('comfort_priority', sa.Integer(), nullable=False, server_default='7'),
        sa.Column('formality_preference', sa.Integer(), nullable=False, server_default='5'),
        sa.Column('preferred_occasions', postgresql.ARRAY(sa.String()), nullable=False, server_default='{}'),
        sa.Column('avoided_occasions', postgresql.ARRAY(sa.String()), nullable=False, server_default='{}'),
        sa.Column('fit_preference', sa.String(20), nullable=False, server_default='regular'),
        sa.Column('layering_preference', sa.String(20), nullable=False, server_default='moderate'),
        sa.Column('accessory_level', sa.String(20), nullable=False, server_default='moderate'),
        sa.Column('shoe_preference', sa.String(20), nullable=False, server_default='mixed'),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
    )
    
    # Garments table
    op.create_table(
        'garments',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text('uuid_generate_v4()')),
        sa.Column('user_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('name', sa.String(100), nullable=False),
        sa.Column('category', sa.String(30), nullable=False, index=True),
        sa.Column('subcategory', sa.String(50), nullable=True, index=True),
        sa.Column('brand', sa.String(100), nullable=True),
        sa.Column('primary_color', sa.String(50), nullable=True),
        sa.Column('secondary_colors', postgresql.ARRAY(sa.String()), nullable=False, server_default='{}'),
        sa.Column('pattern', sa.String(100), nullable=True),
        sa.Column('material', sa.String(100), nullable=True),
        sa.Column('material_composition', sa.JSON(), nullable=False, server_default='{}'),
        sa.Column('label_size', sa.String(20), nullable=True),
        sa.Column('measurements', sa.JSON(), nullable=True),
        sa.Column('season', sa.String(20), nullable=True),
        sa.Column('style', sa.String(30), nullable=True),
        sa.Column('occasions', postgresql.ARRAY(sa.String()), nullable=False, server_default='{}'),
        sa.Column('formality', sa.Integer(), nullable=False, server_default='5'),
        sa.Column('condition', sa.String(20), nullable=False, server_default='good'),
        sa.Column('purchase_date', sa.Date(), nullable=True),
        sa.Column('purchase_price', sa.Float(), nullable=True),
        sa.Column('currency', sa.String(3), nullable=False, server_default='BRL'),
        sa.Column('tags', postgresql.ARRAY(sa.String()), nullable=False, server_default='{}'),
        sa.Column('notes', sa.Text(), nullable=True),
        sa.Column('is_favorite', sa.Boolean(), nullable=False, server_default='false'),
        sa.Column('is_archived', sa.Boolean(), nullable=False, server_default='false'),
        sa.Column('wear_count', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('last_worn_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('asset_status', sa.String(20), nullable=False, server_default='none'),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
    )
    op.create_index('ix_garments_user_category', 'garments', ['user_id', 'category'])
    op.create_index('ix_garments_user_favorite', 'garments', ['user_id', 'is_favorite'])
    op.create_index('ix_garments_user_archived', 'garments', ['user_id', 'is_archived'])
    
    # Garment images table
    op.create_table(
        'garment_images',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text('uuid_generate_v4()')),
        sa.Column('garment_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('garments.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('url', sa.String(500), nullable=False),
        sa.Column('thumbnail_url', sa.String(500), nullable=True),
        sa.Column('angle', sa.String(20), nullable=False, server_default='front'),
        sa.Column('is_primary', sa.Boolean(), nullable=False, server_default='false'),
        sa.Column('width', sa.Integer(), nullable=True),
        sa.Column('height', sa.Integer(), nullable=True),
        sa.Column('file_size', sa.Integer(), nullable=True),
        sa.Column('mime_type', sa.String(50), nullable=True),
        sa.Column('background_removed', sa.Boolean(), nullable=False, server_default='false'),
        sa.Column('processed_url', sa.String(500), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
    )
    op.create_index('ix_garment_images_garment_primary', 'garment_images', ['garment_id', 'is_primary'])
    
    # Garment assets table
    op.create_table(
        'garment_assets',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text('uuid_generate_v4()')),
        sa.Column('garment_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('garments.id', ondelete='CASCADE'), unique=True, nullable=False),
        sa.Column('url', sa.String(500), nullable=False),
        sa.Column('format', sa.String(10), nullable=False, server_default='glb'),
        sa.Column('version', sa.Integer(), nullable=False, server_default='1'),
        sa.Column('provider', sa.String(50), nullable=False),
        sa.Column('quality', sa.String(20), nullable=False, server_default='medium'),
        sa.Column('status', sa.String(20), nullable=False, server_default='pending'),
        sa.Column('file_size', sa.Integer(), nullable=True),
        sa.Column('triangles', sa.Integer(), nullable=True),
        sa.Column('textures', postgresql.ARRAY(sa.String()), nullable=False, server_default='{}'),
        sa.Column('morph_targets', postgresql.ARRAY(sa.String()), nullable=False, server_default='{}'),
        sa.Column('error_message', sa.Text(), nullable=True),
        sa.Column('processing_started_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('processing_completed_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
    )
    
    # Shelves table
    op.create_table(
        'shelves',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text('uuid_generate_v4()')),
        sa.Column('user_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('name', sa.String(50), nullable=False),
        sa.Column('description', sa.Text(), nullable=True),
        sa.Column('icon', sa.String(50), nullable=True),
        sa.Column('cover_image_url', sa.String(500), nullable=True),
        sa.Column('color', sa.String(7), nullable=False, server_default='#6b21a8'),
        sa.Column('is_system', sa.Boolean(), nullable=False, server_default='false'),
        sa.Column('sort_order', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('garment_count', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
    )
    op.create_index('ix_shelves_user_sort', 'shelves', ['user_id', 'sort_order'])
    
    # Shelf items table
    op.create_table(
        'shelf_items',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text('uuid_generate_v4()')),
        sa.Column('shelf_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('shelves.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('garment_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('garments.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('sort_order', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('added_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
    )
    op.create_unique_constraint('uq_shelf_garment', 'shelf_items', ['shelf_id', 'garment_id'])
    op.create_index('ix_shelf_items_shelf_order', 'shelf_items', ['shelf_id', 'sort_order'])
    
    # Outfits table
    op.create_table(
        'outfits',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text('uuid_generate_v4()')),
        sa.Column('user_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('avatar_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('avatar_profiles.id', ondelete='SET NULL'), nullable=True),
        sa.Column('name', sa.String(100), nullable=False),
        sa.Column('description', sa.Text(), nullable=True),
        sa.Column('occasion', sa.String(100), nullable=True),
        sa.Column('tags', postgresql.ARRAY(sa.String()), nullable=False, server_default='{}'),
        sa.Column('preview_image_url', sa.String(500), nullable=True),
        sa.Column('thumbnail_url', sa.String(500), nullable=True),
        sa.Column('is_favorite', sa.Boolean(), nullable=False, server_default='false'),
        sa.Column('is_archived', sa.Boolean(), nullable=False, server_default='false'),
        sa.Column('wear_count', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('last_worn_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('rating', sa.Integer(), nullable=True),
        sa.Column('notes', sa.Text(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
    )
    op.create_index('ix_outfits_user_favorite', 'outfits', ['user_id', 'is_favorite'])
    op.create_index('ix_outfits_user_archived', 'outfits', ['user_id', 'is_archived'])
    op.create_index('ix_outfits_user_occasion', 'outfits', ['user_id', 'occasion'])
    
    # Outfit items table
    op.create_table(
        'outfit_items',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text('uuid_generate_v4()')),
        sa.Column('outfit_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('outfits.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('garment_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('garments.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('layer', sa.String(30), nullable=False),
        sa.Column('sort_order', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('position', sa.JSON(), nullable=True),
        sa.Column('is_visible', sa.Boolean(), nullable=False, server_default='true'),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
    )
    op.create_index('ix_outfit_items_outfit_layer', 'outfit_items', ['outfit_id', 'layer'])
    
    # Weather cache table
    op.create_table(
        'weather_cache',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text('uuid_generate_v4()')),
        sa.Column('latitude', sa.Float(), nullable=False),
        sa.Column('longitude', sa.Float(), nullable=False),
        sa.Column('city', sa.String(100), nullable=False),
        sa.Column('country', sa.String(100), nullable=False),
        sa.Column('data', sa.JSON(), nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False, index=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
    )
    op.create_index('ix_weather_cache_location', 'weather_cache', ['latitude', 'longitude'])
    
    # Generation jobs table
    op.create_table(
        'generation_jobs',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text('uuid_generate_v4()')),
        sa.Column('user_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('type', sa.String(30), nullable=False),
        sa.Column('status', sa.String(20), nullable=False, server_default='queued', index=True),
        sa.Column('progress', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('input_data', sa.JSON(), nullable=False, server_default='{}'),
        sa.Column('output_data', sa.JSON(), nullable=True),
        sa.Column('error', sa.Text(), nullable=True),
        sa.Column('attempts', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('max_attempts', sa.Integer(), nullable=False, server_default='3'),
        sa.Column('provider', sa.String(50), nullable=True),
        sa.Column('started_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('completed_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
    )
    op.create_index('ix_generation_jobs_user_status', 'generation_jobs', ['user_id', 'status'])
    
    # Recommendation history table
    op.create_table(
        'recommendation_history',
        sa.Column('id', postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text('uuid_generate_v4()')),
        sa.Column('user_id', postgresql.UUID(as_uuid=True), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False, index=True),
        sa.Column('event_description', sa.Text(), nullable=False),
        sa.Column('parsed_event', sa.JSON(), nullable=False, server_default='{}'),
        sa.Column('weather_data', sa.JSON(), nullable=True),
        sa.Column('recommendations', postgresql.ARRAY(sa.JSON()), nullable=False, server_default='{}'),
        sa.Column('selected_recommendation_id', postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column('feedback', sa.JSON(), nullable=True),
        sa.Column('provider', sa.String(20), nullable=False),
        sa.Column('model', sa.String(50), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.text('now()')),
    )


def downgrade() -> None:
    op.drop_table('recommendation_history')
    op.drop_table('generation_jobs')
    op.drop_table('weather_cache')
    op.drop_table('outfit_items')
    op.drop_table('outfits')
    op.drop_table('shelf_items')
    op.drop_table('shelves')
    op.drop_table('garment_assets')
    op.drop_table('garment_images')
    op.drop_table('garments')
    op.drop_table('style_preferences')
    op.drop_table('avatar_profiles')
    op.drop_table('profiles')
    op.drop_table('users')
    op.execute('DROP EXTENSION IF EXISTS "uuid-ossp"')