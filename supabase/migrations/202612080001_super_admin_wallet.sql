-- Allow Super Admin personal wallets (school_id nullable for platform-level accounts)
ALTER TABLE public.wallet_account
  ALTER COLUMN school_id DROP NOT NULL;

ALTER TABLE public.wallet_transaction
  ALTER COLUMN school_id DROP NOT NULL;

-- Super Admin personal wallet: USER account type with user_id set, school_id can be null
-- Existing CHECK already allows (USER AND user_id IS NOT NULL) — school_id is now nullable for platform wallets

CREATE INDEX IF NOT EXISTS wallet_account_super_admin_idx
  ON public.wallet_account (user_id) WHERE account_type = 'USER' AND school_id IS NULL;

-- RLS: Super Admin can read/write their own platform wallet
CREATE POLICY IF NOT EXISTS wallet_account_super_admin_own
  ON public.wallet_account
  FOR ALL
  TO authenticated
  USING (account_type = 'USER' AND user_id = auth.uid())
  WITH CHECK (account_type = 'USER' AND user_id = auth.uid());

CREATE POLICY IF NOT EXISTS wallet_transaction_super_admin_own
  ON public.wallet_transaction
  FOR ALL
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());
