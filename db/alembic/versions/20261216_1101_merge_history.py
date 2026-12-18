"""Join the history preview (based on 0014) and public Lite installations.

Both branches only add independent tables/columns. Keep the original revision
ID so databases from the preview never try to add the history columns twice.
"""

revision = '0017_merge_history'
down_revision = ('0016_intents', '0015_history_import')
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
