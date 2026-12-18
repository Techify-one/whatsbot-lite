"""history import

Revision ID: 0015_history_import
Revises: 0014_contact_ai_disabled_at
Create Date: 2026-12-16 11:00:29.096125+00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '0015_history_import'
down_revision: Union[str, Sequence[str], None] = '0014_contact_ai_disabled_at'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('history_import',
        sa.Column('slot', sa.Text(), nullable=False),
        sa.Column('account', sa.Text(), nullable=False),
        sa.Column('run_id', sa.Text(), nullable=False),
        sa.Column('status', sa.Text(), nullable=False),
        sa.Column('updated_at', sa.Float(), nullable=False),
        sa.Column('summary', sa.Text(), nullable=False),
        sa.PrimaryKeyConstraint('slot')
    )
    with op.batch_alter_table('messages', schema=None) as batch_op:
        batch_op.add_column(sa.Column('history_account', sa.Text(), nullable=True))
        batch_op.add_column(sa.Column('history_jid', sa.Text(), nullable=True))
        batch_op.add_column(sa.Column('history_size', sa.BigInteger(), nullable=True))
        batch_op.create_index('idx_history_source', ['history_account', 'contact_id', 'msg_id'], unique=True)



def downgrade() -> None:
    with op.batch_alter_table('messages', schema=None) as batch_op:
        batch_op.drop_index('idx_history_source')
        batch_op.drop_column('history_size')
        batch_op.drop_column('history_jid')
        batch_op.drop_column('history_account')

    op.drop_table('history_import')
