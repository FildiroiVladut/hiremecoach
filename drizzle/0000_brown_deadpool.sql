CREATE TABLE "career_directions" (
	"id" serial PRIMARY KEY NOT NULL,
	"profile_id" integer NOT NULL,
	"role" text NOT NULL,
	"domain" text NOT NULL,
	"seniority" text NOT NULL,
	"why" text NOT NULL,
	"missing" text NOT NULL,
	"keywords" jsonb NOT NULL,
	"required_skills" jsonb NOT NULL,
	"market_demand" text NOT NULL,
	"fit_parts" jsonb NOT NULL,
	"fit" integer NOT NULL,
	"estimated_interest" integer NOT NULL,
	"interest" integer,
	"unexpected" boolean NOT NULL,
	"explore" boolean NOT NULL,
	"learning_path" text NOT NULL,
	"months_to_learn" integer NOT NULL,
	"confirmed" boolean DEFAULT false NOT NULL,
	"auto_apply" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "experiences" (
	"id" serial PRIMARY KEY NOT NULL,
	"profile_id" integer NOT NULL,
	"key" text NOT NULL,
	"kind" text NOT NULL,
	"role" text NOT NULL,
	"organization" text NOT NULL,
	"start_year" integer NOT NULL,
	"end_year" integer,
	"description" text NOT NULL,
	"result" text NOT NULL,
	"enjoyment" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "profile_skills" (
	"id" serial PRIMARY KEY NOT NULL,
	"profile_id" integer NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"level" integer NOT NULL,
	"self_rating" integer,
	"inferred" boolean NOT NULL,
	"calibration" text,
	"market_demand" text NOT NULL,
	"evidence_note" text NOT NULL,
	"experience_keys" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "profiles" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"quiz_answers" jsonb NOT NULL,
	"summary" text NOT NULL,
	"strengths" jsonb NOT NULL,
	"gaps" jsonb NOT NULL,
	"cv_vs_reality" jsonb NOT NULL,
	"analyzed_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "career_directions" ADD CONSTRAINT "career_directions_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "experiences" ADD CONSTRAINT "experiences_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profile_skills" ADD CONSTRAINT "profile_skills_profile_id_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;