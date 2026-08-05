-- Allow commission to be calculated on either net or total (GST-inclusive) amount.
CREATE TYPE "commission_base" AS ENUM ('net', 'total');

ALTER TABLE "bills"
ADD COLUMN "commission_base" "commission_base" NOT NULL DEFAULT 'total';
