"""Profile location source (gps/manual) + geolocation consent

Tarefa 3: registra como o usuário definiu a localização (gps = navegador,
manual = cidade buscada) e se ele permitiu a geolocalização. As coordenadas
já existiam (latitude/longitude); estas colunas apenas explicam a origem e o
consentimento. Anuláveis/defaults — perfis antigos continuam válidos.

Revision ID: 003
Revises: 002
Create Date: 2026-10-21 00:00:00.000000

"""
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = '003'
down_revision = '002'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('profiles', sa.Column('location_source', sa.String(10), nullable=True))
    op.add_column(
        'profiles',
        sa.Column('geolocation_enabled', sa.Boolean(), nullable=False, server_default=sa.false()),
    )


def downgrade() -> None:
    op.drop_column('profiles', 'geolocation_enabled')
    op.drop_column('profiles', 'location_source')
