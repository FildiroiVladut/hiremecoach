CREATE TABLE "tailored" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"job_id" integer NOT NULL,
	"version" integer NOT NULL,
	"cv" jsonb NOT NULL,
	"letter" jsonb NOT NULL,
	"locked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tailored" ADD CONSTRAINT "tailored_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tailored" ADD CONSTRAINT "tailored_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tailored_user_job_version_idx" ON "tailored" USING btree ("user_id","job_id","version");--> statement-breakpoint
CREATE INDEX "tailored_user_locked_idx" ON "tailored" USING btree ("user_id","locked_at");