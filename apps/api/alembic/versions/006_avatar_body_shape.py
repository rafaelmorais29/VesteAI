"""Store the avatar silhouette independently of body measurements."""

from alembic import op
import sqlalchemy as sa

revision = "006"
down_revision = "005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "avatar_profiles",
        sa.Column("body_shape", sa.String(12), nullable=False, server_default="neutral"),
    )


def downgrade() -> None:
    op.drop_column("avatar_profiles", "body_shape")
