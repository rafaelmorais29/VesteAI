"""Persist account settings and invalidate sessions after password changes."""

from alembic import op
import sqlalchemy as sa

revision = "009"
down_revision = "008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("session_version", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("users", sa.Column("recovery_requested_at", sa.DateTime(timezone=True), nullable=True))
    for name in ("learn_from_feedback", "weather_alerts"):
        op.add_column("profiles", sa.Column(name, sa.Boolean(), nullable=False, server_default=sa.true()))


def downgrade() -> None:
    for name in ("weather_alerts", "learn_from_feedback"):
        op.drop_column("profiles", name)
    op.drop_column("users", "recovery_requested_at")
    op.drop_column("users", "session_version")
