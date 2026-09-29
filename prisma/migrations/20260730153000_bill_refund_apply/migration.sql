-- Refund eligibility is opt-in for outward bill settlement expenses.
ALTER TABLE "bills"
ADD COLUMN "refund_apply" BOOLEAN NOT NULL DEFAULT false;
