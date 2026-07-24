/*
  Warnings:

  - You are about to drop the column `skip_rules` on the `import_jobs` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "bank_type_aliases" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "import_job_rows" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "import_jobs" DROP COLUMN "skip_rules",
ADD COLUMN     "skipRules" JSONB NOT NULL DEFAULT '{}',
ALTER COLUMN "id" DROP DEFAULT;
