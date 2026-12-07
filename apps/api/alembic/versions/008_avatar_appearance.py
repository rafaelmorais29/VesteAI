"""Persist avatar hair and eye customization independently of the portrait."""

import sqlalchemy as sa
from alembic import op

revision = "008"
down_revision = "007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("avatar_profiles", sa.Column("appearance", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("avatar_profiles", "appearance")
