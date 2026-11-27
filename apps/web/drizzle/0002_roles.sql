ALTER TABLE "members" ADD COLUMN "modules" text;--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN "location_ids" text;--> statement-breakpoint
-- Phase 1 roles → new roles: manager → admin (all owner modules), staff → cashier.
UPDATE "members" SET "location_ids" = '[' || "location_id" || ']' WHERE "location_id" IS NOT NULL AND "location_ids" IS NULL;--> statement-breakpoint
UPDATE "members" SET "role" = 'admin', "modules" = '["sales","financials","receivables","payables","inventory","customers","settings"]' WHERE "role" = 'manager';--> statement-breakpoint
UPDATE "members" SET "role" = 'cashier' WHERE "role" = 'staff';
