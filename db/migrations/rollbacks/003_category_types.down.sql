-- Rollback for the expanded category-type check constraint.
-- Fails if any category still uses utilities, maintenance or others.
ALTER TABLE categories DROP CHECK chk_categories_type;
ALTER TABLE categories ADD CONSTRAINT chk_categories_type
  CHECK (type IN ('income', 'needs', 'wants', 'savings', 'transfer', 'interest'));
