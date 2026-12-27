CREATE TYPE "public"."announcement_status" AS ENUM('draft', 'published');--> statement-breakpoint
CREATE TYPE "public"."announcement_visibility" AS ENUM('members', 'department', 'rank', 'staff');--> statement-breakpoint
CREATE TYPE "public"."application_form_kind" AS ENUM('community', 'department');--> statement-breakpoint
CREATE TYPE "public"."application_form_status" AS ENUM('draft', 'open', 'closed');--> statement-breakpoint
CREATE TYPE "public"."application_response_event_type" AS ENUM('note', 'status_changed', 'interview', 'decision');--> statement-breakpoint
CREATE TYPE "public"."application_response_status" AS ENUM('submitted', 'under_review', 'interview', 'accepted', 'denied', 'withdrawn');--> statement-breakpoint
CREATE TYPE "public"."audit_action_type" AS ENUM('auth.user_mapped', 'auth.desktop_login_issued', 'auth.desktop_login_redeemed', 'community.created', 'community.updated', 'community.ownership_transferred', 'community.archived', 'member.invited', 'member.invite_cancelled', 'member.joined', 'member.approved', 'member.suspended', 'member.removed', 'member.banned', 'member.restored', 'member.notes_updated', 'leave.requested', 'leave.approved', 'leave.denied', 'leave.cancelled', 'hours.adjusted', 'warning.issued', 'warning.withdrawn', 'warning.appealed', 'warning.appeal_accepted', 'warning.appeal_denied', 'join_link.created', 'join_link.revoked', 'department.created', 'department.updated', 'department.archived', 'rank.created', 'rank.updated', 'rank.reordered', 'cad.settings_changed', 'discord.connected', 'discord.disconnected', 'discord.mapping_changed', 'discord.account_linked', 'discord.account_unlinked', 'discord.resynced', 'integration.connected', 'integration.disconnected', 'integration.key_rotated', 'integration.command_ran', 'record_schema.field_created', 'record_schema.field_updated', 'record_schema.field_deleted', 'record_schema.fields_reordered', 'dataset.created', 'dataset.updated', 'dataset.deleted', 'dataset.entry_created', 'dataset.entry_updated', 'dataset.entry_deleted', 'character.created', 'character.updated', 'character.archived', 'vehicle.created', 'vehicle.updated', 'vehicle.archived', 'vehicle.flagged', 'vehicle.flag_cleared', 'vehicle.note_added', 'vehicle.note_removed', 'unit.on_duty', 'unit.status_changed', 'unit.off_duty', 'call.created', 'call.updated', 'call.status_changed', 'call.unit_assigned', 'call.unit_cleared', 'call.note_added', 'panic.raised', 'panic.acknowledged', 'panic.cleared', 'call.closed', 'call.cancelled', 'bolo.created', 'bolo.updated', 'bolo.deactivated', 'incident.created', 'incident.updated', 'incident.filed', 'incident.archived', 'incident.patient_note_added', 'incident.patient_note_removed', 'incident.rescue_logged', 'incident.rescue_removed', 'license_type.created', 'license_type.updated', 'license_type.archived', 'license.issued', 'license.updated', 'license.revoked', 'record.created', 'record.updated', 'application.form_created', 'application.form_updated', 'application.form_archived', 'application.submitted', 'application.status_changed', 'application.note_added', 'application.accepted', 'application.denied', 'application.withdrawn', 'document.created', 'document.updated', 'document.archived', 'announcement.created', 'announcement.updated', 'announcement.archived', 'template.applied', 'media.image_registered', 'media.image_updated', 'media.image_archived', 'radio.channel_created', 'radio.channel_updated', 'radio.channel_deleted', 'radio.channel_moved', 'radio.channel_locked', 'radio.channel_unlocked', 'radio.access_changed', 'radio.member_moved', 'radio.member_muted', 'radio.member_disconnected');--> statement-breakpoint
CREATE TYPE "public"."audit_area" AS ENUM('auth', 'community', 'member', 'department', 'rank', 'cad', 'discord', 'integration', 'record_schema', 'dataset', 'record', 'application', 'document', 'announcement', 'media', 'radio');--> statement-breakpoint
CREATE TYPE "public"."bolo_type" AS ENUM('person', 'vehicle');--> statement-breakpoint
CREATE TYPE "public"."cad_incident_status" AS ENUM('draft', 'filed');--> statement-breakpoint
CREATE TYPE "public"."call_status" AS ENUM('pending', 'assigned', 'active', 'resolved', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."civilian_record_status" AS ENUM('active', 'served', 'expired', 'voided', 'issued', 'paid');--> statement-breakpoint
CREATE TYPE "public"."community_access_mode" AS ENUM('private', 'application', 'public');--> statement-breakpoint
CREATE TYPE "public"."dataset_kind" AS ENUM('penal_code', 'ten_codes', 'custom');--> statement-breakpoint
CREATE TYPE "public"."discord_connection_status" AS ENUM('connected', 'error', 'disconnected');--> statement-breakpoint
CREATE TYPE "public"."discord_mapping_direction" AS ENUM('exact', 'above', 'below');--> statement-breakpoint
CREATE TYPE "public"."discord_mapping_subject" AS ENUM('rank', 'department');--> statement-breakpoint
CREATE TYPE "public"."discord_sync_status" AS ENUM('ok', 'error', 'skipped');--> statement-breakpoint
CREATE TYPE "public"."document_status" AS ENUM('draft', 'published');--> statement-breakpoint
CREATE TYPE "public"."document_visibility" AS ENUM('members', 'department', 'rank', 'staff');--> statement-breakpoint
CREATE TYPE "public"."field_type" AS ENUM('text', 'number', 'money', 'date', 'boolean', 'select', 'lookup', 'image');--> statement-breakpoint
CREATE TYPE "public"."game_connection_status" AS ENUM('connected', 'error', 'disconnected');--> statement-breakpoint
CREATE TYPE "public"."game_provider" AS ENUM('erlc', 'custom');--> statement-breakpoint
CREATE TYPE "public"."image_scope" AS ENUM('community_brand', 'department_icon', 'rank_icon', 'cad_map', 'character_photo', 'record_image', 'general');--> statement-breakpoint
CREATE TYPE "public"."leave_status" AS ENUM('pending', 'approved', 'denied', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."license_status" AS ENUM('active', 'suspended', 'revoked', 'expired');--> statement-breakpoint
CREATE TYPE "public"."member_status" AS ENUM('active', 'suspended', 'removed', 'banned');--> statement-breakpoint
CREATE TYPE "public"."radio_channel_access_subject" AS ENUM('everyone', 'department', 'rank');--> statement-breakpoint
CREATE TYPE "public"."radio_metadata_action" AS ENUM('channel_joined', 'channel_left', 'transmit_started', 'transmit_stopped', 'connection_failed');--> statement-breakpoint
CREATE TYPE "public"."radio_transmit_mode" AS ENUM('open', 'single');--> statement-breakpoint
CREATE TYPE "public"."record_type" AS ENUM('character', 'vehicle', 'citation', 'warrant', 'arrest', 'license_type', 'dataset', 'application_form');--> statement-breakpoint
CREATE TABLE "announcements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"slug" text NOT NULL,
	"summary" text,
	"body" text DEFAULT '' NOT NULL,
	"status" "announcement_status" DEFAULT 'draft' NOT NULL,
	"pinned" boolean DEFAULT false NOT NULL,
	"published_at" timestamp with time zone,
	"visibility" "announcement_visibility" DEFAULT 'members' NOT NULL,
	"department_id" uuid,
	"visible_rank_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by_account_id" uuid,
	"updated_by_account_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"archived_by_account_id" uuid
);
--> statement-breakpoint
CREATE TABLE "application_forms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "application_form_kind" DEFAULT 'community' NOT NULL,
	"title" text NOT NULL,
	"slug" text NOT NULL,
	"description" text,
	"target_department_id" uuid,
	"status" "application_form_status" DEFAULT 'draft' NOT NULL,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"archived_by_account_id" uuid
);
--> statement-breakpoint
CREATE TABLE "application_response_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"response_id" uuid NOT NULL,
	"actor_account_id" uuid,
	"type" "application_response_event_type" NOT NULL,
	"body" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "application_responses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"form_id" uuid NOT NULL,
	"applicant_account_id" uuid NOT NULL,
	"status" "application_response_status" DEFAULT 'submitted' NOT NULL,
	"values" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_by_account_id" uuid,
	"decided_at" timestamp with time zone,
	"applicant_message" text,
	"result_membership_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_account_id" uuid,
	"area" "audit_area" NOT NULL,
	"action" "audit_action_type" NOT NULL,
	"object_type" text NOT NULL,
	"object_id" text,
	"reason" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cad_bolos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" "bolo_type" NOT NULL,
	"character_id" uuid,
	"vehicle_id" uuid,
	"title" text NOT NULL,
	"description" text,
	"reason" text,
	"active" boolean DEFAULT true NOT NULL,
	"expires_at" timestamp with time zone,
	"created_by_account_id" uuid,
	"deactivated_at" timestamp with time zone,
	"deactivated_by_account_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cad_call_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"call_id" uuid NOT NULL,
	"body" text NOT NULL,
	"author_account_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"archived_by_account_id" uuid
);
--> statement-breakpoint
CREATE TABLE "cad_calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"call_number" integer NOT NULL,
	"type" text NOT NULL,
	"priority" text NOT NULL,
	"description" text NOT NULL,
	"location" text,
	"postal" text,
	"plate" text,
	"status" "call_status" DEFAULT 'pending' NOT NULL,
	"external_ref" text,
	"closing_summary" text,
	"created_by_account_id" uuid,
	"resolved_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cad_incident_patient_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"incident_id" uuid NOT NULL,
	"patient_name" text,
	"patient_character_id" uuid,
	"chief_complaint" text,
	"vitals" jsonb,
	"transport" text,
	"narrative" text NOT NULL,
	"author_account_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"archived_by_account_id" uuid
);
--> statement-breakpoint
CREATE TABLE "cad_incident_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"incident_number" integer NOT NULL,
	"type" text NOT NULL,
	"status" "cad_incident_status" DEFAULT 'draft' NOT NULL,
	"call_id" uuid,
	"department_id" uuid,
	"title" text NOT NULL,
	"narrative" text,
	"location" text,
	"postal" text,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"filed_at" timestamp with time zone,
	"author_account_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"archived_by_account_id" uuid
);
--> statement-breakpoint
CREATE TABLE "cad_incident_rescue_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"incident_id" uuid NOT NULL,
	"description" text NOT NULL,
	"outcome" text,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"author_account_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"archived_by_account_id" uuid
);
--> statement-breakpoint
CREATE TABLE "cad_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"modules" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"map" jsonb,
	"fire_ems" jsonb,
	"history" jsonb,
	"unit_statuses" jsonb,
	"call_priorities" jsonb,
	"incident_types" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cad_settings_single_row" CHECK ("cad_settings"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "cad_unit_status_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"unit_id" uuid NOT NULL,
	"status" text NOT NULL,
	"note" text,
	"actor_account_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cad_units" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"membership_id" uuid NOT NULL,
	"department_id" uuid,
	"callsign" text,
	"status" text DEFAULT 'available' NOT NULL,
	"assigned_call_id" uuid,
	"notes" text,
	"on_duty_at" timestamp with time zone DEFAULT now() NOT NULL,
	"off_duty_at" timestamp with time zone,
	"created_by_account_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "characters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"membership_id" uuid NOT NULL,
	"display_name" text NOT NULL,
	"id_photo_url" text,
	"values" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_by_account_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"archived_by_account_id" uuid
);
--> statement-breakpoint
CREATE TABLE "civilian_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"record_type" "record_type" NOT NULL,
	"character_id" uuid NOT NULL,
	"status" "civilian_record_status",
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"issued_by_account_id" uuid,
	"values" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "community" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"owner_account_id" uuid NOT NULL,
	"name" text NOT NULL,
	"short_name" text,
	"description" text,
	"logo_url" text,
	"banner_url" text,
	"accent_color" text,
	"timezone" text DEFAULT 'UTC' NOT NULL,
	"week_starts_on" integer DEFAULT 1 NOT NULL,
	"warning_point_limit" integer,
	"discord_invite_url" text,
	"erlc_server_code" text,
	"access_mode" "community_access_mode" DEFAULT 'private' NOT NULL,
	"cad_enabled" boolean DEFAULT true NOT NULL,
	"radio_enabled" boolean DEFAULT true NOT NULL,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_single_row" CHECK ("community"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "community_images" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scope" "image_scope" NOT NULL,
	"url" text NOT NULL,
	"cdn_key" text,
	"label" text,
	"width" integer,
	"height" integer,
	"uploaded_by_account_id" uuid,
	"subject_type" text,
	"subject_id" uuid,
	"field_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"archived_by_account_id" uuid
);
--> statement-breakpoint
CREATE TABLE "community_memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"status" "member_status" DEFAULT 'active' NOT NULL,
	"display_name" text,
	"roblox_user_id" text,
	"roblox_username" text,
	"application_history" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"notes" text,
	"joined_at" timestamp with time zone,
	"removed_at" timestamp with time zone,
	"removed_by_account_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dataset_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dataset_id" uuid NOT NULL,
	"values" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "datasets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "dataset_kind" DEFAULT 'custom' NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"description" text,
	"label_field_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "departments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"short_name" text,
	"slug" text NOT NULL,
	"callsign_format" text,
	"color" text NOT NULL,
	"icon_url" text,
	"description" text,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"archived_by_account_id" uuid
);
--> statement-breakpoint
CREATE TABLE "discord_connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guild_id" text NOT NULL,
	"guild_name" text,
	"installed_by_account_id" uuid,
	"status" "discord_connection_status" DEFAULT 'connected' NOT NULL,
	"bot_permissions_ok" boolean DEFAULT false NOT NULL,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"last_error" text,
	"last_synced_at" timestamp with time zone,
	"connected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"archived_by_account_id" uuid
);
--> statement-breakpoint
CREATE TABLE "discord_member_state" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"connection_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"last_status" "discord_sync_status" DEFAULT 'skipped' NOT NULL,
	"last_error" text,
	"synced_role_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"last_synced_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "discord_role_mappings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"connection_id" uuid NOT NULL,
	"subject_type" "discord_mapping_subject" NOT NULL,
	"subject_id" uuid NOT NULL,
	"direction" "discord_mapping_direction" DEFAULT 'exact' NOT NULL,
	"discord_role_id" text NOT NULL,
	"discord_role_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "discord_sync_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"connection_id" uuid,
	"membership_id" uuid,
	"kind" text NOT NULL,
	"status" "discord_sync_status" NOT NULL,
	"detail" text,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "document_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"title" text NOT NULL,
	"summary" text,
	"body" text DEFAULT '' NOT NULL,
	"edited_by_account_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"slug" text NOT NULL,
	"summary" text,
	"body" text DEFAULT '' NOT NULL,
	"status" "document_status" DEFAULT 'draft' NOT NULL,
	"visibility" "document_visibility" DEFAULT 'members' NOT NULL,
	"department_id" uuid,
	"visible_rank_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"current_version" integer DEFAULT 1 NOT NULL,
	"created_by_account_id" uuid,
	"updated_by_account_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"archived_by_account_id" uuid
);
--> statement-breakpoint
CREATE TABLE "duty_adjustments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"membership_id" uuid NOT NULL,
	"department_id" uuid,
	"day" date NOT NULL,
	"minutes" integer NOT NULL,
	"reason" text NOT NULL,
	"created_by_account_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "game_connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" "game_provider" DEFAULT 'erlc' NOT NULL,
	"status" "game_connection_status" DEFAULT 'disconnected' NOT NULL,
	"credentials" jsonb,
	"key_hint" text,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"connected_by_account_id" uuid,
	"last_error" text,
	"last_synced_at" timestamp with time zone,
	"last_event_at" timestamp with time zone,
	"last_command_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"archived_by_account_id" uuid
);
--> statement-breakpoint
CREATE TABLE "join_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"department_id" uuid,
	"rank_id" uuid,
	"max_uses" integer,
	"uses" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_by_account_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "join_links_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "leave_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"membership_id" uuid NOT NULL,
	"starts_on" date NOT NULL,
	"ends_on" date NOT NULL,
	"reason" text NOT NULL,
	"status" "leave_status" DEFAULT 'pending' NOT NULL,
	"answer" text,
	"decided_by_account_id" uuid,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "leave_requests_order" CHECK ("leave_requests"."ends_on" >= "leave_requests"."starts_on")
);
--> statement-breakpoint
CREATE TABLE "license_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"archived_by_account_id" uuid
);
--> statement-breakpoint
CREATE TABLE "licenses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"license_type_id" uuid NOT NULL,
	"character_id" uuid NOT NULL,
	"status" "license_status" DEFAULT 'active' NOT NULL,
	"values" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"issued_by_account_id" uuid,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"revoked_by_account_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "member_department_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"membership_id" uuid NOT NULL,
	"department_id" uuid NOT NULL,
	"assigned_by_account_id" uuid,
	"callsign" text,
	"assigned_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_at" timestamp with time zone,
	"removed_by_account_id" uuid
);
--> statement-breakpoint
CREATE TABLE "member_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"membership_id" uuid NOT NULL,
	"actor_account_id" uuid,
	"action" "audit_action_type" NOT NULL,
	"reason" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "member_rank_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"membership_id" uuid NOT NULL,
	"rank_id" uuid NOT NULL,
	"assigned_by_account_id" uuid,
	"assigned_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_at" timestamp with time zone,
	"removed_by_account_id" uuid
);
--> statement-breakpoint
CREATE TABLE "panic_alerts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"membership_id" uuid NOT NULL,
	"callsign" text,
	"name" text NOT NULL,
	"channel_id" uuid,
	"raised_at" timestamp with time zone DEFAULT now() NOT NULL,
	"acknowledged_at" timestamp with time zone,
	"acknowledged_by_account_id" uuid,
	"cleared_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "pending_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"roblox_user_id" text NOT NULL,
	"roblox_username" text NOT NULL,
	"department_id" uuid,
	"rank_id" uuid,
	"notes" text,
	"invited_by_account_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pending_members_roblox_user_id_unique" UNIQUE("roblox_user_id")
);
--> statement-breakpoint
CREATE TABLE "platform_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"display_name" text NOT NULL,
	"email" text,
	"roblox_user_id" text,
	"roblox_username" text,
	"discord_user_id" text,
	"discord_username" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "platform_image_assets" (
	"id" text PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"url" text NOT NULL,
	"cdn_key" text NOT NULL,
	"purposes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"content_type" text NOT NULL,
	"width" integer,
	"height" integer,
	"version" text NOT NULL,
	"hash" text NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "radio_channel_access" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"channel_id" uuid NOT NULL,
	"subject_type" "radio_channel_access_subject" NOT NULL,
	"subject_id" uuid,
	"can_join" boolean DEFAULT true NOT NULL,
	"can_speak" boolean DEFAULT false NOT NULL,
	"priority" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "radio_channel_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "radio_channels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category_id" uuid,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"description" text,
	"position" integer DEFAULT 0 NOT NULL,
	"locked" boolean DEFAULT false NOT NULL,
	"transmit_mode" "radio_transmit_mode" DEFAULT 'open' NOT NULL,
	"user_limit" integer,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_by_account_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"archived_by_account_id" uuid
);
--> statement-breakpoint
CREATE TABLE "radio_connection_metadata" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"membership_id" uuid,
	"channel_id" uuid,
	"action" "radio_metadata_action" NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "radio_member_mutes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"membership_id" uuid NOT NULL,
	"muted_by_account_id" uuid,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rank_hours" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rank_id" uuid NOT NULL,
	"weekly_minutes" integer,
	"since" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ranks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"department_id" uuid,
	"name" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"icon_url" text,
	"permissions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"is_admin" boolean DEFAULT false NOT NULL,
	"system_key" text,
	"weekly_minutes" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"archived_by_account_id" uuid
);
--> statement-breakpoint
CREATE TABLE "record_field_definitions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"record_type" "record_type" NOT NULL,
	"target_id" uuid,
	"key" text NOT NULL,
	"label" text NOT NULL,
	"type" "field_type" NOT NULL,
	"required" boolean DEFAULT false NOT NULL,
	"help_text" text,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"system" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	CONSTRAINT "session_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"image" text,
	"image_source_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vehicle_flags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vehicle_id" uuid NOT NULL,
	"label" text NOT NULL,
	"reason" text,
	"active" boolean DEFAULT true NOT NULL,
	"raised_by_account_id" uuid,
	"cleared_at" timestamp with time zone,
	"cleared_by_account_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vehicle_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vehicle_id" uuid NOT NULL,
	"body" text NOT NULL,
	"author_account_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"archived_by_account_id" uuid
);
--> statement-breakpoint
CREATE TABLE "vehicles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"character_id" uuid NOT NULL,
	"plate" text NOT NULL,
	"values" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_by_account_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	"archived_by_account_id" uuid
);
--> statement-breakpoint
CREATE TABLE "warnings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"membership_id" uuid NOT NULL,
	"department_id" uuid,
	"points" integer NOT NULL,
	"reason" text NOT NULL,
	"expires_at" timestamp with time zone,
	"issued_by_account_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"withdrawn_at" timestamp with time zone,
	"withdrawn_by_account_id" uuid,
	"appeal" text,
	"appealed_at" timestamp with time zone,
	"appeal_answer" text,
	"appeal_accepted_at" timestamp with time zone,
	"appeal_denied_at" timestamp with time zone,
	"appeal_decided_by_account_id" uuid
);
--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_created_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("created_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_updated_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("updated_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_forms" ADD CONSTRAINT "application_forms_target_department_id_departments_id_fk" FOREIGN KEY ("target_department_id") REFERENCES "public"."departments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_response_events" ADD CONSTRAINT "application_response_events_response_id_application_responses_id_fk" FOREIGN KEY ("response_id") REFERENCES "public"."application_responses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_response_events" ADD CONSTRAINT "application_response_events_actor_account_id_platform_accounts_id_fk" FOREIGN KEY ("actor_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_responses" ADD CONSTRAINT "application_responses_form_id_application_forms_id_fk" FOREIGN KEY ("form_id") REFERENCES "public"."application_forms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_responses" ADD CONSTRAINT "application_responses_applicant_account_id_platform_accounts_id_fk" FOREIGN KEY ("applicant_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_responses" ADD CONSTRAINT "application_responses_decided_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("decided_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_responses" ADD CONSTRAINT "application_responses_result_membership_id_community_memberships_id_fk" FOREIGN KEY ("result_membership_id") REFERENCES "public"."community_memberships"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_account_id_platform_accounts_id_fk" FOREIGN KEY ("actor_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cad_bolos" ADD CONSTRAINT "cad_bolos_character_id_characters_id_fk" FOREIGN KEY ("character_id") REFERENCES "public"."characters"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cad_bolos" ADD CONSTRAINT "cad_bolos_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cad_bolos" ADD CONSTRAINT "cad_bolos_created_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("created_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cad_bolos" ADD CONSTRAINT "cad_bolos_deactivated_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("deactivated_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cad_call_notes" ADD CONSTRAINT "cad_call_notes_call_id_cad_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."cad_calls"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cad_call_notes" ADD CONSTRAINT "cad_call_notes_author_account_id_platform_accounts_id_fk" FOREIGN KEY ("author_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cad_calls" ADD CONSTRAINT "cad_calls_created_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("created_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cad_incident_patient_notes" ADD CONSTRAINT "cad_incident_patient_notes_incident_id_cad_incident_reports_id_fk" FOREIGN KEY ("incident_id") REFERENCES "public"."cad_incident_reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cad_incident_patient_notes" ADD CONSTRAINT "cad_incident_patient_notes_patient_character_id_characters_id_fk" FOREIGN KEY ("patient_character_id") REFERENCES "public"."characters"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cad_incident_patient_notes" ADD CONSTRAINT "cad_incident_patient_notes_author_account_id_platform_accounts_id_fk" FOREIGN KEY ("author_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cad_incident_reports" ADD CONSTRAINT "cad_incident_reports_call_id_cad_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."cad_calls"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cad_incident_reports" ADD CONSTRAINT "cad_incident_reports_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cad_incident_reports" ADD CONSTRAINT "cad_incident_reports_author_account_id_platform_accounts_id_fk" FOREIGN KEY ("author_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cad_incident_rescue_entries" ADD CONSTRAINT "cad_incident_rescue_entries_incident_id_cad_incident_reports_id_fk" FOREIGN KEY ("incident_id") REFERENCES "public"."cad_incident_reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cad_incident_rescue_entries" ADD CONSTRAINT "cad_incident_rescue_entries_author_account_id_platform_accounts_id_fk" FOREIGN KEY ("author_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cad_unit_status_history" ADD CONSTRAINT "cad_unit_status_history_unit_id_cad_units_id_fk" FOREIGN KEY ("unit_id") REFERENCES "public"."cad_units"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cad_unit_status_history" ADD CONSTRAINT "cad_unit_status_history_actor_account_id_platform_accounts_id_fk" FOREIGN KEY ("actor_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cad_units" ADD CONSTRAINT "cad_units_membership_id_community_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."community_memberships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cad_units" ADD CONSTRAINT "cad_units_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cad_units" ADD CONSTRAINT "cad_units_assigned_call_id_cad_calls_id_fk" FOREIGN KEY ("assigned_call_id") REFERENCES "public"."cad_calls"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cad_units" ADD CONSTRAINT "cad_units_created_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("created_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "characters" ADD CONSTRAINT "characters_membership_id_community_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."community_memberships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "characters" ADD CONSTRAINT "characters_created_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("created_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "civilian_records" ADD CONSTRAINT "civilian_records_character_id_characters_id_fk" FOREIGN KEY ("character_id") REFERENCES "public"."characters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "civilian_records" ADD CONSTRAINT "civilian_records_issued_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("issued_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community" ADD CONSTRAINT "community_owner_account_id_platform_accounts_id_fk" FOREIGN KEY ("owner_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_images" ADD CONSTRAINT "community_images_uploaded_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("uploaded_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_memberships" ADD CONSTRAINT "community_memberships_account_id_platform_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dataset_entries" ADD CONSTRAINT "dataset_entries_dataset_id_datasets_id_fk" FOREIGN KEY ("dataset_id") REFERENCES "public"."datasets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discord_connections" ADD CONSTRAINT "discord_connections_installed_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("installed_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discord_member_state" ADD CONSTRAINT "discord_member_state_connection_id_discord_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."discord_connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discord_member_state" ADD CONSTRAINT "discord_member_state_membership_id_community_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."community_memberships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discord_role_mappings" ADD CONSTRAINT "discord_role_mappings_connection_id_discord_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."discord_connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discord_sync_events" ADD CONSTRAINT "discord_sync_events_connection_id_discord_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."discord_connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discord_sync_events" ADD CONSTRAINT "discord_sync_events_membership_id_community_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."community_memberships"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_edited_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("edited_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_created_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("created_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_updated_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("updated_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duty_adjustments" ADD CONSTRAINT "duty_adjustments_membership_id_community_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."community_memberships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duty_adjustments" ADD CONSTRAINT "duty_adjustments_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duty_adjustments" ADD CONSTRAINT "duty_adjustments_created_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("created_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_connections" ADD CONSTRAINT "game_connections_connected_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("connected_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "join_links" ADD CONSTRAINT "join_links_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "join_links" ADD CONSTRAINT "join_links_rank_id_ranks_id_fk" FOREIGN KEY ("rank_id") REFERENCES "public"."ranks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "join_links" ADD CONSTRAINT "join_links_created_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("created_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_membership_id_community_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."community_memberships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_decided_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("decided_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "licenses" ADD CONSTRAINT "licenses_license_type_id_license_types_id_fk" FOREIGN KEY ("license_type_id") REFERENCES "public"."license_types"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "licenses" ADD CONSTRAINT "licenses_character_id_characters_id_fk" FOREIGN KEY ("character_id") REFERENCES "public"."characters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "licenses" ADD CONSTRAINT "licenses_issued_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("issued_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "licenses" ADD CONSTRAINT "licenses_revoked_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("revoked_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_department_assignments" ADD CONSTRAINT "member_department_assignments_membership_id_community_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."community_memberships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_department_assignments" ADD CONSTRAINT "member_department_assignments_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_department_assignments" ADD CONSTRAINT "member_department_assignments_assigned_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("assigned_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_history" ADD CONSTRAINT "member_history_membership_id_community_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."community_memberships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_history" ADD CONSTRAINT "member_history_actor_account_id_platform_accounts_id_fk" FOREIGN KEY ("actor_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_rank_assignments" ADD CONSTRAINT "member_rank_assignments_membership_id_community_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."community_memberships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_rank_assignments" ADD CONSTRAINT "member_rank_assignments_rank_id_ranks_id_fk" FOREIGN KEY ("rank_id") REFERENCES "public"."ranks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_rank_assignments" ADD CONSTRAINT "member_rank_assignments_assigned_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("assigned_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "panic_alerts" ADD CONSTRAINT "panic_alerts_membership_id_community_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."community_memberships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "panic_alerts" ADD CONSTRAINT "panic_alerts_channel_id_radio_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."radio_channels"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "panic_alerts" ADD CONSTRAINT "panic_alerts_acknowledged_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("acknowledged_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pending_members" ADD CONSTRAINT "pending_members_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pending_members" ADD CONSTRAINT "pending_members_rank_id_ranks_id_fk" FOREIGN KEY ("rank_id") REFERENCES "public"."ranks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pending_members" ADD CONSTRAINT "pending_members_invited_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("invited_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_accounts" ADD CONSTRAINT "platform_accounts_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "radio_channel_access" ADD CONSTRAINT "radio_channel_access_channel_id_radio_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."radio_channels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "radio_channels" ADD CONSTRAINT "radio_channels_category_id_radio_channel_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."radio_channel_categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "radio_channels" ADD CONSTRAINT "radio_channels_created_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("created_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "radio_connection_metadata" ADD CONSTRAINT "radio_connection_metadata_membership_id_community_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."community_memberships"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "radio_connection_metadata" ADD CONSTRAINT "radio_connection_metadata_channel_id_radio_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."radio_channels"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "radio_member_mutes" ADD CONSTRAINT "radio_member_mutes_membership_id_community_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."community_memberships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "radio_member_mutes" ADD CONSTRAINT "radio_member_mutes_muted_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("muted_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rank_hours" ADD CONSTRAINT "rank_hours_rank_id_ranks_id_fk" FOREIGN KEY ("rank_id") REFERENCES "public"."ranks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ranks" ADD CONSTRAINT "ranks_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_flags" ADD CONSTRAINT "vehicle_flags_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_flags" ADD CONSTRAINT "vehicle_flags_raised_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("raised_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_flags" ADD CONSTRAINT "vehicle_flags_cleared_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("cleared_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_notes" ADD CONSTRAINT "vehicle_notes_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicle_notes" ADD CONSTRAINT "vehicle_notes_author_account_id_platform_accounts_id_fk" FOREIGN KEY ("author_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_character_id_characters_id_fk" FOREIGN KEY ("character_id") REFERENCES "public"."characters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_created_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("created_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "warnings" ADD CONSTRAINT "warnings_membership_id_community_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."community_memberships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "warnings" ADD CONSTRAINT "warnings_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "warnings" ADD CONSTRAINT "warnings_issued_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("issued_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "warnings" ADD CONSTRAINT "warnings_withdrawn_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("withdrawn_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "warnings" ADD CONSTRAINT "warnings_appeal_decided_by_account_id_platform_accounts_id_fk" FOREIGN KEY ("appeal_decided_by_account_id") REFERENCES "public"."platform_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "announcements_slug_idx" ON "announcements" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "announcements_status_idx" ON "announcements" USING btree ("status");--> statement-breakpoint
CREATE INDEX "announcements_department_id_idx" ON "announcements" USING btree ("department_id");--> statement-breakpoint
CREATE UNIQUE INDEX "application_forms_slug_idx" ON "application_forms" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "application_forms_kind_idx" ON "application_forms" USING btree ("kind");--> statement-breakpoint
CREATE INDEX "application_response_events_response_created_idx" ON "application_response_events" USING btree ("response_id","created_at");--> statement-breakpoint
CREATE INDEX "application_responses_form_created_idx" ON "application_responses" USING btree ("form_id","created_at");--> statement-breakpoint
CREATE INDEX "application_responses_status_idx" ON "application_responses" USING btree ("status");--> statement-breakpoint
CREATE INDEX "application_responses_applicant_idx" ON "application_responses" USING btree ("applicant_account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "application_responses_active_applicant_form_idx" ON "application_responses" USING btree ("form_id","applicant_account_id") WHERE "application_responses"."status" in ('submitted', 'under_review', 'interview');--> statement-breakpoint
CREATE INDEX "audit_logs_created_idx" ON "audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_actor_account_id_idx" ON "audit_logs" USING btree ("actor_account_id");--> statement-breakpoint
CREATE INDEX "audit_logs_action_idx" ON "audit_logs" USING btree ("action");--> statement-breakpoint
CREATE INDEX "cad_bolos_active_idx" ON "cad_bolos" USING btree ("active");--> statement-breakpoint
CREATE INDEX "cad_bolos_character_id_idx" ON "cad_bolos" USING btree ("character_id");--> statement-breakpoint
CREATE INDEX "cad_bolos_vehicle_id_idx" ON "cad_bolos" USING btree ("vehicle_id");--> statement-breakpoint
CREATE INDEX "cad_call_notes_call_id_idx" ON "cad_call_notes" USING btree ("call_id");--> statement-breakpoint
CREATE INDEX "cad_calls_status_idx" ON "cad_calls" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "cad_calls_number_idx" ON "cad_calls" USING btree ("call_number");--> statement-breakpoint
CREATE UNIQUE INDEX "cad_calls_external_ref_idx" ON "cad_calls" USING btree ("external_ref") WHERE "cad_calls"."external_ref" is not null;--> statement-breakpoint
CREATE INDEX "cad_incident_patient_notes_incident_id_idx" ON "cad_incident_patient_notes" USING btree ("incident_id");--> statement-breakpoint
CREATE INDEX "cad_incident_reports_status_idx" ON "cad_incident_reports" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "cad_incident_reports_number_idx" ON "cad_incident_reports" USING btree ("incident_number");--> statement-breakpoint
CREATE INDEX "cad_incident_reports_call_id_idx" ON "cad_incident_reports" USING btree ("call_id");--> statement-breakpoint
CREATE INDEX "cad_incident_rescue_entries_incident_id_idx" ON "cad_incident_rescue_entries" USING btree ("incident_id");--> statement-breakpoint
CREATE INDEX "cad_unit_status_history_unit_id_idx" ON "cad_unit_status_history" USING btree ("unit_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cad_units_active_member_idx" ON "cad_units" USING btree ("membership_id") WHERE "cad_units"."off_duty_at" is null;--> statement-breakpoint
CREATE INDEX "cad_units_assigned_call_id_idx" ON "cad_units" USING btree ("assigned_call_id");--> statement-breakpoint
CREATE INDEX "characters_membership_id_idx" ON "characters" USING btree ("membership_id");--> statement-breakpoint
CREATE INDEX "civilian_records_type_idx" ON "civilian_records" USING btree ("record_type");--> statement-breakpoint
CREATE INDEX "civilian_records_character_id_idx" ON "civilian_records" USING btree ("character_id");--> statement-breakpoint
CREATE INDEX "community_images_scope_idx" ON "community_images" USING btree ("scope");--> statement-breakpoint
CREATE INDEX "community_images_key_idx" ON "community_images" USING btree ("cdn_key");--> statement-breakpoint
CREATE INDEX "community_images_subject_idx" ON "community_images" USING btree ("subject_type","subject_id");--> statement-breakpoint
CREATE UNIQUE INDEX "community_memberships_account_idx" ON "community_memberships" USING btree ("account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "community_memberships_slug_idx" ON "community_memberships" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "community_memberships_status_idx" ON "community_memberships" USING btree ("status");--> statement-breakpoint
CREATE INDEX "dataset_entries_dataset_created_idx" ON "dataset_entries" USING btree ("dataset_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "datasets_slug_idx" ON "datasets" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "datasets_kind_idx" ON "datasets" USING btree ("kind") WHERE "datasets"."kind" <> 'custom';--> statement-breakpoint
CREATE UNIQUE INDEX "departments_name_idx" ON "departments" USING btree ("name") WHERE "departments"."archived_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "departments_slug_idx" ON "departments" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "discord_connections_guild_idx" ON "discord_connections" USING btree ("guild_id");--> statement-breakpoint
CREATE UNIQUE INDEX "discord_member_state_membership_connection_idx" ON "discord_member_state" USING btree ("membership_id","connection_id");--> statement-breakpoint
CREATE UNIQUE INDEX "discord_role_mappings_subject_role_idx" ON "discord_role_mappings" USING btree ("connection_id","subject_type","subject_id","direction","discord_role_id");--> statement-breakpoint
CREATE INDEX "discord_role_mappings_connection_id_idx" ON "discord_role_mappings" USING btree ("connection_id");--> statement-breakpoint
CREATE INDEX "discord_sync_events_created_idx" ON "discord_sync_events" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "document_versions_document_version_idx" ON "document_versions" USING btree ("document_id","version");--> statement-breakpoint
CREATE INDEX "document_versions_document_created_idx" ON "document_versions" USING btree ("document_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "documents_slug_idx" ON "documents" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "documents_status_idx" ON "documents" USING btree ("status");--> statement-breakpoint
CREATE INDEX "documents_department_id_idx" ON "documents" USING btree ("department_id");--> statement-breakpoint
CREATE INDEX "duty_adjustments_member_day_idx" ON "duty_adjustments" USING btree ("membership_id","day");--> statement-breakpoint
CREATE UNIQUE INDEX "game_connections_provider_idx" ON "game_connections" USING btree ("provider");--> statement-breakpoint
CREATE INDEX "join_links_created_idx" ON "join_links" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "leave_requests_member_idx" ON "leave_requests" USING btree ("membership_id","starts_on");--> statement-breakpoint
CREATE INDEX "leave_requests_status_idx" ON "leave_requests" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "license_types_slug_idx" ON "license_types" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "licenses_character_id_idx" ON "licenses" USING btree ("character_id");--> statement-breakpoint
CREATE INDEX "licenses_license_type_id_idx" ON "licenses" USING btree ("license_type_id");--> statement-breakpoint
CREATE UNIQUE INDEX "member_department_assignments_active_idx" ON "member_department_assignments" USING btree ("membership_id","department_id") WHERE "member_department_assignments"."removed_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "member_department_assignments_callsign_idx" ON "member_department_assignments" USING btree ("department_id","callsign") WHERE "member_department_assignments"."removed_at" is null and "member_department_assignments"."callsign" is not null;--> statement-breakpoint
CREATE INDEX "member_department_assignments_department_id_idx" ON "member_department_assignments" USING btree ("department_id");--> statement-breakpoint
CREATE INDEX "member_history_membership_created_idx" ON "member_history" USING btree ("membership_id","created_at");--> statement-breakpoint
CREATE INDEX "member_history_created_idx" ON "member_history" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "member_rank_assignments_active_idx" ON "member_rank_assignments" USING btree ("membership_id","rank_id") WHERE "member_rank_assignments"."removed_at" is null;--> statement-breakpoint
CREATE INDEX "member_rank_assignments_rank_id_idx" ON "member_rank_assignments" USING btree ("rank_id");--> statement-breakpoint
CREATE UNIQUE INDEX "panic_alerts_open_member_idx" ON "panic_alerts" USING btree ("membership_id") WHERE "panic_alerts"."cleared_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "platform_accounts_user_id_idx" ON "platform_accounts" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "platform_accounts_email_idx" ON "platform_accounts" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "platform_accounts_discord_user_id_idx" ON "platform_accounts" USING btree ("discord_user_id");--> statement-breakpoint
CREATE INDEX "radio_channel_access_channel_id_idx" ON "radio_channel_access" USING btree ("channel_id");--> statement-breakpoint
CREATE UNIQUE INDEX "radio_channel_access_channel_subject_idx" ON "radio_channel_access" USING btree ("channel_id","subject_type","subject_id") WHERE "radio_channel_access"."subject_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "radio_channel_access_channel_everyone_idx" ON "radio_channel_access" USING btree ("channel_id") WHERE "radio_channel_access"."subject_type" = 'everyone';--> statement-breakpoint
CREATE INDEX "radio_channel_categories_position_idx" ON "radio_channel_categories" USING btree ("position");--> statement-breakpoint
CREATE UNIQUE INDEX "radio_channels_slug_idx" ON "radio_channels" USING btree ("slug") WHERE "radio_channels"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "radio_channels_position_idx" ON "radio_channels" USING btree ("category_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "radio_channels_default_idx" ON "radio_channels" USING btree ("is_default") WHERE "radio_channels"."is_default" and "radio_channels"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "radio_connection_metadata_created_idx" ON "radio_connection_metadata" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "radio_connection_metadata_channel_id_idx" ON "radio_connection_metadata" USING btree ("channel_id");--> statement-breakpoint
CREATE INDEX "radio_connection_metadata_membership_id_idx" ON "radio_connection_metadata" USING btree ("membership_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "radio_member_mutes_membership_idx" ON "radio_member_mutes" USING btree ("membership_id");--> statement-breakpoint
CREATE INDEX "rank_hours_rank_idx" ON "rank_hours" USING btree ("rank_id","since");--> statement-breakpoint
CREATE INDEX "ranks_department_position_idx" ON "ranks" USING btree ("department_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "ranks_system_key_idx" ON "ranks" USING btree ("system_key") WHERE "ranks"."system_key" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "record_field_definitions_singleton_key_idx" ON "record_field_definitions" USING btree ("record_type","key") WHERE "record_field_definitions"."target_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "record_field_definitions_target_key_idx" ON "record_field_definitions" USING btree ("record_type","target_id","key") WHERE "record_field_definitions"."target_id" is not null;--> statement-breakpoint
CREATE INDEX "record_field_definitions_scope_position_idx" ON "record_field_definitions" USING btree ("record_type","target_id","position");--> statement-breakpoint
CREATE INDEX "session_user_id_idx" ON "session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "vehicle_flags_vehicle_id_idx" ON "vehicle_flags" USING btree ("vehicle_id");--> statement-breakpoint
CREATE INDEX "vehicle_notes_vehicle_id_idx" ON "vehicle_notes" USING btree ("vehicle_id");--> statement-breakpoint
CREATE UNIQUE INDEX "vehicles_plate_idx" ON "vehicles" USING btree ("plate") WHERE "vehicles"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "vehicles_character_id_idx" ON "vehicles" USING btree ("character_id");--> statement-breakpoint
CREATE INDEX "warnings_member_idx" ON "warnings" USING btree ("membership_id","created_at");--> statement-breakpoint
CREATE INDEX "warnings_open_appeal_idx" ON "warnings" USING btree ("appealed_at") WHERE "warnings"."appealed_at" is not null and "warnings"."appeal_accepted_at" is null and "warnings"."appeal_denied_at" is null;