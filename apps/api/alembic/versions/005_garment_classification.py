"""Store the user's custom category and garment cut.

Revision ID: 005
Revises: 004
"""

from alembic import op
import sqlalchemy as sa

revision = "005"
down_revision = "004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("garments", sa.Column("custom_category", sa.String(50), nullable=True))
    op.add_column("garments", sa.Column("cut", sa.String(50), nullable=True))


def downgrade() -> None:
    op.drop_column("garments", "cut")
    op.drop_column("garments", "custom_category")
