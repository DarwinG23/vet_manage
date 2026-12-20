CREATE TABLE "expired_batches_report_runs" (
    "id" UUID NOT NULL,
    "manager_id" UUID NOT NULL,
    "generated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lot_count" INTEGER NOT NULL,
    "total_units" INTEGER NOT NULL,
    CONSTRAINT "expired_batches_report_runs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "expired_batches_report_runs_manager_id_fkey"
      FOREIGN KEY ("manager_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "expired_batches_report_runs_generated_at_idx"
  ON "expired_batches_report_runs"("generated_at");

CREATE INDEX "expired_batches_report_runs_manager_id_generated_at_idx"
  ON "expired_batches_report_runs"("manager_id", "generated_at");
