"""Avatar proportions (calf + torso/legs ratio)

Adiciona ao perfil do avatar as duas medidas de proporção pedidas na
Tarefa 2: circunferência da panturrilha e a linha do entrepernas como
porcentagem da altura (proporção tronco × pernas). Ambas são anuláveis —
perfis antigos continuam válidos e o frontend deriva valores de estimate.

Revision ID: 002
Revises: 001
Create Date: 2026-10-21 00:00:00.000000

"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = '002'
down_revision = '001'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('avatar_profiles', sa.Column('calf_cm', sa.Float(), nullable=True))
    op.add_column('avatar_profiles', sa.Column('leg_proportion', sa.Float(), nullable=True))


def downgrade() -> None:
    op.drop_column('avatar_profiles', 'leg_proportion')
    op.drop_column('avatar_profiles', 'calf_cm')
