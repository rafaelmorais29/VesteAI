"""Avatar face personalization (photo + metrics)

Adiciona ao perfil do avatar a personalização facial por fotografia
(Tarefa: rosto por foto). Três colunas anuláveis — perfis antigos continuam
usando a cabeça padrão do manequim:

- face_photo_url: foto facial original armazenada em disco (privada).
- face_texture_url: textura processada projetada na cabeça 3D.
- face_metrics: proporções do rosto derivadas (blend do crânio).

Revision ID: 004
Revises: 003
Create Date: 2026-10-23 00:00:00.000000

"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = '004'
down_revision = '003'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('avatar_profiles', sa.Column('face_photo_url', sa.String(500), nullable=True))
    op.add_column('avatar_profiles', sa.Column('face_texture_url', sa.String(500), nullable=True))
    op.add_column('avatar_profiles', sa.Column('face_metrics', sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column('avatar_profiles', 'face_metrics')
    op.drop_column('avatar_profiles', 'face_texture_url')
    op.drop_column('avatar_profiles', 'face_photo_url')
