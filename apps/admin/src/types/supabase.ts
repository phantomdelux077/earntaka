export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      account_deletion_requests: {
        Row: {
          created_at: string
          id: string
          reason: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          reason?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          reason?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      admin_users: {
        Row: {
          created_at: string
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          role?: string
          user_id: string
        }
        Update: {
          created_at?: string
          role?: string
          user_id?: string
        }
        Relationships: []
      }
      audit_logs: {
        Row: {
          action: string
          admin_user_id: string | null
          after_state: Json | null
          before_state: Json | null
          created_at: string
          details: Json | null
          id: string
          target_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          admin_user_id?: string | null
          after_state?: Json | null
          before_state?: Json | null
          created_at?: string
          details?: Json | null
          id?: string
          target_user_id?: string | null
        }
        Update: {
          action?: string
          admin_user_id?: string | null
          after_state?: Json | null
          before_state?: Json | null
          created_at?: string
          details?: Json | null
          id?: string
          target_user_id?: string | null
        }
        Relationships: []
      }
      finance_transactions: {
        Row: {
          amount_cents: number
          created_at: string
          currency: string
          id: string
          notes: string | null
          provider: string | null
          provider_reference: string | null
          recorded_by: string | null
          reference_id: string | null
          transaction_type: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          currency?: string
          id?: string
          notes?: string | null
          provider?: string | null
          provider_reference?: string | null
          recorded_by?: string | null
          reference_id?: string | null
          transaction_type: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          currency?: string
          id?: string
          notes?: string | null
          provider?: string | null
          provider_reference?: string | null
          recorded_by?: string | null
          reference_id?: string | null
          transaction_type?: string
        }
        Relationships: []
      }
      ledger: {
        Row: {
          coins: number
          created_at: string
          description: string | null
          entry_type: string
          id: string
          reference_id: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          coins: number
          created_at?: string
          description?: string | null
          entry_type: string
          id?: string
          reference_id?: string | null
          user_id?: string | null
        }
        Update: {
          coins?: number
          created_at?: string
          description?: string | null
          entry_type?: string
          id?: string
          reference_id?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      offers: {
        Row: {
          country_codes: string[]
          created_at: string
          description: string | null
          device_targets: string[]
          id: string
          is_active: boolean
          metadata: NonNullable<Json>
          provider: string
          provider_offer_id: string
          reward_coins: number
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          country_codes?: string[]
          created_at?: string
          description?: string | null
          device_targets?: string[]
          id?: string
          is_active?: boolean
          metadata?: NonNullable<Json>
          provider: string
          provider_offer_id: string
          reward_coins?: number
          title: string
          updated_at?: string
        }
        Update: {
          country_codes?: string[]
          created_at?: string
          description?: string | null
          device_targets?: string[]
          id?: string
          is_active?: boolean
          metadata?: NonNullable<Json>
          provider?: string
          provider_offer_id?: string
          reward_coins?: number
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      offerwall_postbacks: {
        Row: {
          id: string
          is_duplicate: boolean
          metadata: NonNullable<Json>
          offer_id: string | null
          payout_cents: number | null
          processed_at: string | null
          provider: string
          provider_transaction_id: string
          received_at: string
          reward_coins: number
          signature_verified: boolean
          status: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          id?: string
          is_duplicate?: boolean
          metadata?: NonNullable<Json>
          offer_id?: string | null
          payout_cents?: number | null
          processed_at?: string | null
          provider: string
          provider_transaction_id: string
          received_at?: string
          reward_coins?: number
          signature_verified?: boolean
          status?: string
          user_id?: string | null
        }
        Update: {
          id?: string
          is_duplicate?: boolean
          metadata?: NonNullable<Json>
          offer_id?: string | null
          payout_cents?: number | null
          processed_at?: string | null
          provider?: string
          provider_transaction_id?: string
          received_at?: string
          reward_coins?: number
          signature_verified?: boolean
          status?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "offerwall_postbacks_offer_id_fkey"
            columns: ["offer_id"]
            isOneToOne: false
            referencedRelation: "offers"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_messages: {
        Row: {
          created_at: string
          id: string
          message: string
          sender_is_admin: boolean
          sender_name: string
          sender_title: string | null
          sender_country_code: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          message: string
          sender_is_admin?: boolean
          sender_name?: string
          sender_title?: string | null
          sender_country_code?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          message?: string
          sender_is_admin?: boolean
          sender_name?: string
          sender_title?: string | null
          sender_country_code?: string | null
          user_id?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          avatar_path: string | null
          country_code: string | null
          created_at: string
          display_name: string | null
          id: string
          username: string
        }
        ComputedFields: never
        Insert: {
          avatar_path?: string | null
          country_code?: string | null
          created_at?: string
          display_name?: string | null
          id: string
          username: string
        }
        Update: {
          avatar_path?: string | null
          country_code?: string | null
          created_at?: string
          display_name?: string | null
          id?: string
          username?: string
        }
        Relationships: []
      }
      provider_events: {
        Row: {
          coins: number | null
          created_at: string
          id: string
          payload: Json | null
          provider: string
          provider_transaction_id: string
          status: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          coins?: number | null
          created_at?: string
          id?: string
          payload?: Json | null
          provider: string
          provider_transaction_id: string
          status?: string
          user_id?: string | null
        }
        Update: {
          coins?: number | null
          created_at?: string
          id?: string
          payload?: Json | null
          provider?: string
          provider_transaction_id?: string
          status?: string
          user_id?: string | null
        }
        Relationships: []
      }
      provider_settings: {
        Row: {
          display_name: string
          enabled: boolean
          provider: string
          public_note: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          display_name: string
          enabled?: boolean
          provider: string
          public_note?: string
          updated_at?: string
        }
        Update: {
          display_name?: string
          enabled?: boolean
          provider?: string
          public_note?: string
          updated_at?: string
        }
        Relationships: []
      }
      security_events: {
        Row: {
          country_code: string | null
          created_at: string
          event_type: string
          id: string
          ip_source: string
          observed_ip: unknown
          user_agent: string | null
          user_id: string | null
          vpn_proxy_status: string
        }
        ComputedFields: never
        Insert: {
          country_code?: string | null
          created_at?: string
          event_type: string
          id?: string
          ip_source?: string
          observed_ip?: unknown
          user_agent?: string | null
          user_id?: string | null
          vpn_proxy_status?: string
        }
        Update: {
          country_code?: string | null
          created_at?: string
          event_type?: string
          id?: string
          ip_source?: string
          observed_ip?: unknown
          user_agent?: string | null
          user_id?: string | null
          vpn_proxy_status?: string
        }
        Relationships: []
      }
      support_tickets: {
        Row: {
          admin_reply: string | null
          created_at: string
          id: string
          message: string
          status: string
          subject: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          admin_reply?: string | null
          created_at?: string
          id?: string
          message: string
          status?: string
          subject: string
          updated_at?: string
          user_id: string
        }
        Update: {
          admin_reply?: string | null
          created_at?: string
          id?: string
          message?: string
          status?: string
          subject?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      transactions: {
        Row: {
          amount_cents: number
          created_at: string
          currency: string
          id: string
          metadata: NonNullable<Json>
          provider: string
          provider_transaction_id: string
          status: string
          transaction_type: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          currency?: string
          id?: string
          metadata?: NonNullable<Json>
          provider: string
          provider_transaction_id: string
          status?: string
          transaction_type: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          amount_cents?: number
          created_at?: string
          currency?: string
          id?: string
          metadata?: NonNullable<Json>
          provider?: string
          provider_transaction_id?: string
          status?: string
          transaction_type?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      user_notifications: {
        Row: {
          body: string
          created_at: string
          id: string
          metadata: NonNullable<Json>
          notification_type: string
          read_at: string | null
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          notification_type: string
          read_at?: string | null
          title: string
          user_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          metadata?: NonNullable<Json>
          notification_type?: string
          read_at?: string | null
          title?: string
          user_id?: string
        }
        Relationships: []
      }
      withdrawal_fee_config: {
        Row: {
          enabled: boolean
          fee_coins: number
          method: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          fee_coins: number
          method: string
          updated_at?: string
        }
        Update: {
          enabled?: boolean
          fee_coins?: number
          method?: string
          updated_at?: string
        }
        Relationships: []
      }
      withdrawals: {
        Row: {
          admin_reference: string | null
          coins: number
          created_at: string
          destination_encrypted: string
          fee_coins: number
          id: string
          method: string
          net_coins: number
          paid_at: string | null
          rejection_reason: string | null
          request_key: string | null
          status: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          admin_reference?: string | null
          coins: number
          created_at?: string
          destination_encrypted: string
          fee_coins?: number
          id?: string
          method: string
          net_coins: number
          paid_at?: string | null
          rejection_reason?: string | null
          request_key?: string | null
          status?: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          admin_reference?: string | null
          coins?: number
          created_at?: string
          destination_encrypted?: string
          fee_coins?: number
          id?: string
          method?: string
          net_coins?: number
          paid_at?: string | null
          rejection_reason?: string | null
          request_key?: string | null
          status?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      create_withdrawal: {
        Args: {
          p_coins: number
          p_destination_encrypted: string
          p_method: string
          p_request_key: string
          p_user_id: string
        }
        Returns: Json
      }
      credit_provider_reward: {
        Args: {
          p_coins: number
          p_provider: string
          p_transaction_id: string
          p_user_id: string
        }
        Returns: Json
      }
      get_finance_summary: { Args: { p_admin_user_id: string }; Returns: Json }
      get_my_wallet_balance: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      mark_withdrawal_paid: {
        Args: {
          p_admin_user_id: string
          p_payment_reference: string
          p_withdrawal_id: string
        }
        Returns: Json
      }
      reject_withdrawal: {
        Args: {
          p_admin_user_id: string
          p_reason: string
          p_withdrawal_id: string
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
