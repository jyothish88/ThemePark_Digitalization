-- Debezium CDC (guide C5): stream only the tables whose changes trigger guest alerts.
-- REPLICA IDENTITY FULL puts the previous row in update events, so consumers can see the old status.
ALTER TABLE "rides" REPLICA IDENTITY FULL;--> statement-breakpoint
ALTER TABLE "reservations" REPLICA IDENTITY FULL;--> statement-breakpoint
ALTER TABLE "orders" REPLICA IDENTITY FULL;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'parkpal_cdc') THEN
    CREATE PUBLICATION parkpal_cdc FOR TABLE "rides", "reservations", "orders";
  END IF;
END $$;
