
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "allocations": {
                  Row: {
                    "created_at": string,"from_date": string,"id": string,"percent": number,"project_id": string,"to_date": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"from_date": string,"id"?: string,"percent": number,"project_id": string,"to_date"?: string | null,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"from_date"?: string,"id"?: string,"percent"?: number,"project_id"?: string,"to_date"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "allocations_membership_fk"
      columns: ["project_id","user_id"]
isOneToOne: false
      referencedRelation: "project_members"
      referencedColumns: ["project_id","user_id"]
    },{
      foreignKeyName: "allocations_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "allocations_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"app_settings": {
                  Row: {
                    "allowed_email_domains": (string)[],"id": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "allowed_email_domains"?: (string)[],"id"?: boolean
                  }
                  Update: {
                    "allowed_email_domains"?: (string)[],"id"?: boolean
                  }
                  Relationships: [
                    
                  ]
                },"audit_log": {
                  Row: {
                    "action": string,"actor_id": string | null,"at": string,"detail": Json | null,"entity": string,"entity_id": string | null,"id": number
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"at"?: string,"detail"?: Json | null,"entity": string,"entity_id"?: string | null,"id"?: never
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"at"?: string,"detail"?: Json | null,"entity"?: string,"entity_id"?: string | null,"id"?: never
                  }
                  Relationships: [
                    
                  ]
                },"blockers": {
                  Row: {
                    "category": Database["public"]['Enums']["blocker_category"],"description": string,"id": string,"note": string | null,"owner_id": string | null,"raised_at": string,"raised_by": string | null,"resolved_at": string | null,"work_item_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category"?: Database["public"]['Enums']["blocker_category"],"description": string,"id"?: string,"note"?: string | null,"owner_id"?: string | null,"raised_at"?: string,"raised_by"?: string | null,"resolved_at"?: string | null,"work_item_id": string
                  }
                  Update: {
                    "category"?: Database["public"]['Enums']["blocker_category"],"description"?: string,"id"?: string,"note"?: string | null,"owner_id"?: string | null,"raised_at"?: string,"raised_by"?: string | null,"resolved_at"?: string | null,"work_item_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "blockers_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "blockers_raised_by_fkey"
      columns: ["raised_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "blockers_work_item_id_fkey"
      columns: ["work_item_id"]
isOneToOne: false
      referencedRelation: "work_items"
      referencedColumns: ["id"]
    }
                  ]
                },"daily_updates": {
                  Row: {
                    "blockers_text": string,"created_at": string,"date": string,"id": string,"status": Database["public"]['Enums']["daily_status"],"today_item_ids": (string)[],"updated_at": string,"user_id": string,"yesterday": string
                  }
                  ComputedFields: never
                  Insert: {
                    "blockers_text"?: string,"created_at"?: string,"date": string,"id"?: string,"status"?: Database["public"]['Enums']["daily_status"],"today_item_ids"?: (string)[],"updated_at"?: string,"user_id": string,"yesterday"?: string
                  }
                  Update: {
                    "blockers_text"?: string,"created_at"?: string,"date"?: string,"id"?: string,"status"?: Database["public"]['Enums']["daily_status"],"today_item_ids"?: (string)[],"updated_at"?: string,"user_id"?: string,"yesterday"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "daily_updates_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"holidays": {
                  Row: {
                    "date": string,"location": string,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "date": string,"location": string,"name": string
                  }
                  Update: {
                    "date"?: string,"location"?: string,"name"?: string
                  }
                  Relationships: [
                    
                  ]
                },"invitation_projects": {
                  Row: {
                    "invitation_id": string,"project_id": string,"project_role": Database["public"]['Enums']["project_role"]
                  }
                  ComputedFields: never
                  Insert: {
                    "invitation_id": string,"project_id": string,"project_role"?: Database["public"]['Enums']["project_role"]
                  }
                  Update: {
                    "invitation_id"?: string,"project_id"?: string,"project_role"?: Database["public"]['Enums']["project_role"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "invitation_projects_invitation_id_fkey"
      columns: ["invitation_id"]
isOneToOne: false
      referencedRelation: "invitations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invitation_projects_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    }
                  ]
                },"invitations": {
                  Row: {
                    "accepted_at": string | null,"accepted_user_id": string | null,"created_at": string,"email": string,"expires_at": string,"global_role": Database["public"]['Enums']["global_role"],"id": string,"invited_by": string | null,"lead_id": string | null,"name": string | null,"revoked_at": string | null,"team_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"accepted_user_id"?: string | null,"created_at"?: string,"email": string,"expires_at"?: string,"global_role"?: Database["public"]['Enums']["global_role"],"id"?: string,"invited_by"?: string | null,"lead_id"?: string | null,"name"?: string | null,"revoked_at"?: string | null,"team_id"?: string | null
                  }
                  Update: {
                    "accepted_at"?: string | null,"accepted_user_id"?: string | null,"created_at"?: string,"email"?: string,"expires_at"?: string,"global_role"?: Database["public"]['Enums']["global_role"],"id"?: string,"invited_by"?: string | null,"lead_id"?: string | null,"name"?: string | null,"revoked_at"?: string | null,"team_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "invitations_accepted_user_id_fkey"
      columns: ["accepted_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invitations_invited_by_fkey"
      columns: ["invited_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invitations_lead_id_fkey"
      columns: ["lead_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invitations_team_id_fkey"
      columns: ["team_id"]
isOneToOne: false
      referencedRelation: "teams"
      referencedColumns: ["id"]
    }
                  ]
                },"item_events": {
                  Row: {
                    "actor_id": string | null,"after": Json | null,"at": string,"before": Json | null,"comment": string | null,"event_type": Database["public"]['Enums']["item_event_type"],"id": number,"work_item_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"after"?: Json | null,"at"?: string,"before"?: Json | null,"comment"?: string | null,"event_type": Database["public"]['Enums']["item_event_type"],"id"?: never,"work_item_id": string
                  }
                  Update: {
                    "actor_id"?: string | null,"after"?: Json | null,"at"?: string,"before"?: Json | null,"comment"?: string | null,"event_type"?: Database["public"]['Enums']["item_event_type"],"id"?: never,"work_item_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "item_events_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "item_events_work_item_id_fkey"
      columns: ["work_item_id"]
isOneToOne: false
      referencedRelation: "work_items"
      referencedColumns: ["id"]
    }
                  ]
                },"leave": {
                  Row: {
                    "created_at": string,"date": string,"id": string,"portion": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"date": string,"id"?: string,"portion": number,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"date"?: string,"id"?: string,"portion"?: number,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "leave_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"non_project_time": {
                  Row: {
                    "category": Database["public"]['Enums']["np_category"],"created_at": string,"date": string | null,"hours": number,"id": string,"user_id": string,"weekday": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "category": Database["public"]['Enums']["np_category"],"created_at"?: string,"date"?: string | null,"hours": number,"id"?: string,"user_id": string,"weekday"?: number | null
                  }
                  Update: {
                    "category"?: Database["public"]['Enums']["np_category"],"created_at"?: string,"date"?: string | null,"hours"?: number,"id"?: string,"user_id"?: string,"weekday"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "non_project_time_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"email": string,"global_role": Database["public"]['Enums']["global_role"],"hours_per_day": number,"id": string,"location": string | null,"name": string,"timezone": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email": string,"global_role"?: Database["public"]['Enums']["global_role"],"hours_per_day"?: number,"id": string,"location"?: string | null,"name": string,"timezone"?: string
                  }
                  Update: {
                    "created_at"?: string,"email"?: string,"global_role"?: Database["public"]['Enums']["global_role"],"hours_per_day"?: number,"id"?: string,"location"?: string | null,"name"?: string,"timezone"?: string
                  }
                  Relationships: [
                    
                  ]
                },"project_members": {
                  Row: {
                    "project_id": string,"project_role": Database["public"]['Enums']["project_role"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "project_id": string,"project_role"?: Database["public"]['Enums']["project_role"],"user_id": string
                  }
                  Update: {
                    "project_id"?: string,"project_role"?: Database["public"]['Enums']["project_role"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_members_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"projects": {
                  Row: {
                    "client_code": string,"created_at": string,"created_by": string | null,"default_estimate_h": number,"id": string,"item_seq": number,"key": string,"name": string,"rocketlane_project_id": string | null,"stale_days": number
                  }
                  ComputedFields: never
                  Insert: {
                    "client_code": string,"created_at"?: string,"created_by"?: string | null,"default_estimate_h"?: number,"id"?: string,"item_seq"?: number,"key": string,"name": string,"rocketlane_project_id"?: string | null,"stale_days"?: number
                  }
                  Update: {
                    "client_code"?: string,"created_at"?: string,"created_by"?: string | null,"default_estimate_h"?: number,"id"?: string,"item_seq"?: number,"key"?: string,"name"?: string,"rocketlane_project_id"?: string | null,"stale_days"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "projects_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"stages": {
                  Row: {
                    "counts_in_load": boolean,"id": number,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "counts_in_load": boolean,"id": number,"name": string
                  }
                  Update: {
                    "counts_in_load"?: boolean,"id"?: number,"name"?: string
                  }
                  Relationships: [
                    
                  ]
                },"standup_sessions": {
                  Row: {
                    "attendance": NonNullable<Json>,"created_by": string | null,"date": string,"ended_at": string | null,"id": string,"lead_id": string | null,"parking_lot": NonNullable<Json>,"per_person_secs": NonNullable<Json>,"started_at": string,"summary": string | null,"team_id": string | null,"team_ids": string[]
                  }
                  ComputedFields: never
                  Insert: {
                    "attendance"?: NonNullable<Json>,"created_by"?: string | null,"date": string,"ended_at"?: string | null,"id"?: string,"lead_id"?: string | null,"parking_lot"?: NonNullable<Json>,"per_person_secs"?: NonNullable<Json>,"started_at"?: string,"summary"?: string | null,"team_id"?: string | null,"team_ids"?: string[]
                  }
                  Update: {
                    "attendance"?: NonNullable<Json>,"created_by"?: string | null,"date"?: string,"ended_at"?: string | null,"id"?: string,"lead_id"?: string | null,"parking_lot"?: NonNullable<Json>,"per_person_secs"?: NonNullable<Json>,"started_at"?: string,"summary"?: string | null,"team_id"?: string | null,"team_ids"?: string[]
                  }
                  Relationships: [
                    {
      foreignKeyName: "standup_sessions_lead_id_fkey"
      columns: ["lead_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "standup_sessions_team_id_fkey"
      columns: ["team_id"]
isOneToOne: false
      referencedRelation: "teams"
      referencedColumns: ["id"]
    }
                  ]
                },"team_leads": {
                  Row: {
                    "team_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "team_id": string,"user_id": string
                  }
                  Update: {
                    "team_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "team_leads_team_id_fkey"
      columns: ["team_id"]
isOneToOne: false
      referencedRelation: "teams"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "team_leads_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"team_members": {
                  Row: {
                    "lead_id": string | null,"team_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "lead_id"?: string | null,"team_id": string,"user_id": string
                  }
                  Update: {
                    "lead_id"?: string | null,"team_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "team_members_lead_id_fkey"
      columns: ["lead_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "team_members_lead_is_team_lead_fk"
      columns: ["team_id","lead_id"]
isOneToOne: false
      referencedRelation: "team_leads"
      referencedColumns: ["team_id","user_id"]
    },{
      foreignKeyName: "team_members_team_id_fkey"
      columns: ["team_id"]
isOneToOne: false
      referencedRelation: "teams"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "team_members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"teams": {
                  Row: {
                    "created_at": string,"id": string,"name": string,"standup_time": string,"timebox_min": number,"timezone": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"name": string,"standup_time"?: string,"timebox_min"?: number,"timezone"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"name"?: string,"standup_time"?: string,"timebox_min"?: number,"timezone"?: string
                  }
                  Relationships: [
                    
                  ]
                },"work_items": {
                  Row: {
                    "assignee_id": string | null,"closed_at": string | null,"created_at": string,"created_by": string | null,"due_date": string | null,"estimate_h": number | null,"external_ref": string | null,"id": string,"is_blocked": boolean,"key": string | null,"last_synced_at": string | null,"project_id": string,"remaining_h": number | null,"rocketlane_task_id": string | null,"stage": number,"stage_since": string,"title": string,"type": Database["public"]['Enums']["item_type"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assignee_id"?: string | null,"closed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"due_date"?: string | null,"estimate_h"?: number | null,"external_ref"?: string | null,"id"?: string,"is_blocked"?: boolean,"key"?: string | null,"last_synced_at"?: string | null,"project_id": string,"remaining_h"?: number | null,"rocketlane_task_id"?: string | null,"stage"?: number,"stage_since"?: string,"title": string,"type"?: Database["public"]['Enums']["item_type"],"updated_at"?: string
                  }
                  Update: {
                    "assignee_id"?: string | null,"closed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"due_date"?: string | null,"estimate_h"?: number | null,"external_ref"?: string | null,"id"?: string,"is_blocked"?: boolean,"key"?: string | null,"last_synced_at"?: string | null,"project_id"?: string,"remaining_h"?: number | null,"rocketlane_task_id"?: string | null,"stage"?: number,"stage_since"?: string,"title"?: string,"type"?: Database["public"]['Enums']["item_type"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "work_items_assignee_id_fkey"
      columns: ["assignee_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "work_items_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "work_items_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "work_items_stage_fkey"
      columns: ["stage"]
isOneToOne: false
      referencedRelation: "stages"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "allocation_intervals":
{ Args: { "p_user_ids": (string)[] }; Returns: {
              "from_date": string,"percent": number,"to_date": string,"user_id": string
            }[]
                           },
"availability_inputs":
{ Args: { "p_from": string,"p_to": string,"p_user_ids": (string)[] }; Returns: {
              "data": Json,"user_id": string
            }[]
                           },
"create_invitation":
{ Args: { "p_email": string,"p_global_role": Database["public"]['Enums']["global_role"],"p_lead_id": string,"p_name": string,"p_projects": Json,"p_team_id": string }; Returns: string
                           },
"hook_before_user_created":
{ Args: { "event": Json }; Returns: Json
                           },
"invitation_preview":
{ Args: { "p_id": string }; Returns: {
              "email": string,"expires_at": string,"inviter_name": string,"status": string
            }[]
                           },
"log_sign_in":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"revoke_invitation":
{ Args: { "p_id": string }; Returns: undefined
                           },
"user_directory":
{ Args: Record<PropertyKey, never>; Returns: {
              "email": string,"id": string,"name": string
            }[]
                           }
          }
          Enums: {
            "blocker_category": "dependency"|"environment"|"access"|"requirement"|"client"|"technical"|"other","daily_status": "on_track"|"at_risk"|"blocked"|"on_leave","global_role": "user"|"system_admin","item_event_type": "created"|"stage_changed"|"assignee_changed"|"estimate_changed"|"remaining_changed"|"due_changed"|"title_changed"|"closed"|"reopened"|"blocker_raised"|"blocker_resolved"|"picked_today"|"comment"|"synced","item_type": "story"|"bug"|"task"|"support","np_category": "training"|"pre_sales"|"internal_meeting"|"interview"|"other","project_role": "admin"|"member"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "blocker_category": ["dependency", "environment", "access", "requirement", "client", "technical", "other"],"daily_status": ["on_track", "at_risk", "blocked", "on_leave"],"global_role": ["user", "system_admin"],"item_event_type": ["created", "stage_changed", "assignee_changed", "estimate_changed", "remaining_changed", "due_changed", "title_changed", "closed", "reopened", "blocker_raised", "blocker_resolved", "picked_today", "comment", "synced"],"item_type": ["story", "bug", "task", "support"],"np_category": ["training", "pre_sales", "internal_meeting", "interview", "other"],"project_role": ["admin", "member"]
          }
        }
} as const
