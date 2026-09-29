-- Day-end cash close history

CREATE TABLE "cash_daily_balances" (
    "id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "opening_balance" DECIMAL(18,2) NOT NULL,
    "total_income" DECIMAL(18,2) NOT NULL,
    "total_expense" DECIMAL(18,2) NOT NULL,
    "closing_balance" DECIMAL(18,2) NOT NULL,
    "closed_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cash_daily_balances_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "cash_daily_balances_date_key" ON "cash_daily_balances"("date");
CREATE INDEX "cash_daily_balances_date_idx" ON "cash_daily_balances"("date" DESC);
