-- Bank import: pause for unknown Expense Category / Sub Category mapping
ALTER TYPE "import_job_status" ADD VALUE IF NOT EXISTS 'needs_category_mapping';
