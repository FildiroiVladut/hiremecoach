ALTER TABLE "pipeline" ADD COLUMN "channel" text;--> statement-breakpoint
ALTER TABLE "pipeline" ADD COLUMN "contact_email" text;--> statement-breakpoint
ALTER TABLE "pipeline" ADD COLUMN "applied_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pipeline" ADD COLUMN "thread_id" text;--> statement-breakpoint
ALTER TABLE "pipeline" ADD COLUMN "last_activity_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pipeline" ADD COLUMN "next_follow_up_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pipeline" ADD COLUMN "follow_ups" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "pipeline" ADD COLUMN "outcome" text;--> statement-breakpoint
ALTER TABLE "pipeline" ADD COLUMN "tailored_id" integer;--> statement-breakpoint
ALTER TABLE "pipeline" ADD COLUMN "interview_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pipeline" ADD COLUMN "ghost_snooze_until" timestamp with time zone;