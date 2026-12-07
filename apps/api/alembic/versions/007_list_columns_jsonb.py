"""Match PostgreSQL list columns to the portable ORM schema."""

from alembic import op

revision = "007"
down_revision = "006"
branch_labels = None
depends_on = None

COLUMNS = {
    "style_preferences": (
        "preferred_styles", "avoided_styles", "favorite_colors", "avoided_colors",
        "preferred_occasions", "avoided_occasions",
    ),
    "garments": ("secondary_colors", "occasions", "tags"),
    "garment_assets": ("textures", "morph_targets"),
    "outfits": ("tags",),
    "recommendation_history": ("recommendations",),
}


def upgrade() -> None:
    for table, columns in COLUMNS.items():
        for column in columns:
            op.execute(f"""
                ALTER TABLE {table}
                ALTER COLUMN {column} DROP DEFAULT,
                ALTER COLUMN {column} TYPE jsonb USING to_jsonb({column}),
                ALTER COLUMN {column} SET DEFAULT '[]'::jsonb
            """)


def downgrade() -> None:
    op.execute("""
        CREATE FUNCTION pg_temp.vesteai_text_array(items jsonb) RETURNS varchar[]
        LANGUAGE sql IMMUTABLE STRICT
        AS $$ SELECT ARRAY(SELECT jsonb_array_elements_text(items))::varchar[] $$
    """)
    op.execute("""
        CREATE FUNCTION pg_temp.vesteai_json_array(items jsonb) RETURNS json[]
        LANGUAGE sql IMMUTABLE STRICT
        AS $$ SELECT ARRAY(SELECT jsonb_array_elements(items)::json) $$
    """)
    for table, columns in COLUMNS.items():
        for column in columns:
            item_type, converter = ("json", "json") if column == "recommendations" else ("varchar", "text")
            op.execute(f"""
                ALTER TABLE {table}
                ALTER COLUMN {column} DROP DEFAULT,
                ALTER COLUMN {column} TYPE {item_type}[] USING pg_temp.vesteai_{converter}_array({column}),
                ALTER COLUMN {column} SET DEFAULT '{{}}'::{item_type}[]
            """)
