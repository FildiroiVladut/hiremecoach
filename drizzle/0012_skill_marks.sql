CREATE TABLE "skill_marks" (
	"user_id" uuid NOT NULL,
	"skill_id" text NOT NULL,
	"confirmed" boolean DEFAULT false NOT NULL,
	"user_level" integer,
	"hidden" boolean DEFAULT false NOT NULL,
	"excluded" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"added" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "skill_marks_user_id_skill_id_pk" PRIMARY KEY("user_id","skill_id")
);
--> statement-breakpoint
ALTER TABLE "skill_marks" ADD CONSTRAINT "skill_marks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;