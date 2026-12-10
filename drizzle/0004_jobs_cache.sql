CREATE TABLE "job_fetches" (
	"id" serial PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"query_key" text NOT NULL,
	"job_ids" jsonb NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" serial PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"external_id" text NOT NULL,
	"url" text NOT NULL,
	"title" text NOT NULL,
	"company" text NOT NULL,
	"location" text NOT NULL,
	"remote" boolean DEFAULT false NOT NULL,
	"posted_at" timestamp with time zone,
	"raw" jsonb NOT NULL,
	"parsed" jsonb,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "job_fetches_source_at_idx" ON "job_fetches" USING btree ("source","at");--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_source_external_idx" ON "jobs" USING btree ("source","external_id");