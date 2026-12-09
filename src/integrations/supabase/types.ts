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
      cg_cache: {
        Row: {
          cache_key: string
          fetched_at: string
          payload: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          cache_key: string
          fetched_at?: string
          payload: NonNullable<Json>
        }
        Update: {
          cache_key?: string
          fetched_at?: string
          payload?: NonNullable<Json>
        }
        Relationships: []
      }
      daily_token: {
        Row: {
          created_at: string
          date: string
          day: string
          name: string
          pool_address: string
          reason: string | null
          symbol: string
          token_address: string
          token_symbol: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          date: string
          day: string
          name: string
          pool_address: string
          reason?: string | null
          symbol: string
          token_address: string
          token_symbol: string
        }
        Update: {
          created_at?: string
          date?: string
          day?: string
          name?: string
          pool_address?: string
          reason?: string | null
          symbol?: string
          token_address?: string
          token_symbol?: string
        }
        Relationships: []
      }
      entries: {
        Row: {
          anchor_at: string | null
          base_price: number | null
          commit_hash: string | null
          commit_sig: string | null
          created_at: string
          id: string
          player_id: string
          points: NonNullable<Json>
          round_id: string
          salt: string | null
          score: number | null
          verified: boolean | null
          stake_lamports: number | null
          stake_ok: boolean | null
          payout_lamports: number | null
          payout_kind: string | null
          wallet: string | null
        }
        ComputedFields: never
        Insert: {
          anchor_at?: string | null
          base_price?: number | null
          commit_hash?: string | null
          commit_sig?: string | null
          created_at?: string
          id?: string
          player_id: string
          points: NonNullable<Json>
          round_id: string
          salt?: string | null
          score?: number | null
          verified?: boolean | null
          stake_lamports?: number | null
          stake_ok?: boolean | null
          payout_lamports?: number | null
          payout_kind?: string | null
          wallet?: string | null
        }
        Update: {
          anchor_at?: string | null
          base_price?: number | null
          commit_hash?: string | null
          commit_sig?: string | null
          created_at?: string
          id?: string
          player_id?: string
          points?: NonNullable<Json>
          round_id?: string
          salt?: string | null
          score?: number | null
          verified?: boolean | null
          stake_lamports?: number | null
          stake_ok?: boolean | null
          payout_lamports?: number | null
          payout_kind?: string | null
          wallet?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "entries_round_id_fkey"
            columns: ["round_id"]
            isOneToOne: false
            referencedRelation: "rounds"
            referencedColumns: ["id"]
          },
        ]
      }
      round_payouts: {
        Row: {
          round_id: string
          status: string
          signature: string | null
          error: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          round_id: string
          status: string
          signature?: string | null
          error?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          round_id?: string
          status?: string
          signature?: string | null
          error?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      players: {
        Row: {
          created_at: string
          display_name: string
          id: string
          name_changed_at: string | null
          wallet: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name: string
          id: string
          name_changed_at?: string | null
          wallet?: string | null
        }
        Update: {
          created_at?: string
          display_name?: string
          id?: string
          name_changed_at?: string | null
          wallet?: string | null
        }
        Relationships: []
      }
      round_prices: {
        Row: {
          id: string
          is_real: boolean
          point_index: number
          price: number
          recorded_at: string
          round_id: string
          sampled_at: string
          t_index: number
        }
        ComputedFields: never
        Insert: {
          id?: string
          is_real?: boolean
          point_index: number
          price: number
          recorded_at?: string
          round_id: string
          sampled_at: string
          t_index: number
        }
        Update: {
          id?: string
          is_real?: boolean
          point_index?: number
          price?: number
          recorded_at?: string
          round_id?: string
          sampled_at?: string
          t_index?: number
        }
        Relationships: [
          {
            foreignKeyName: "round_prices_round_id_fkey"
            columns: ["round_id"]
            isOneToOne: false
            referencedRelation: "rounds"
            referencedColumns: ["id"]
          },
        ]
      }
      rounds: {
        Row: {
          created_at: string
          end_price: number | null
          ends_at: string
          id: string
          p0: number | null
          pool_address: string
          real_samples: number | null
          sigma5: number | null
          sol_sigma5: number | null
          start_price: number | null
          starts_at: string
          status: string
          token_address: string
          token_symbol: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          end_price?: number | null
          ends_at: string
          id?: string
          p0?: number | null
          pool_address: string
          real_samples?: number | null
          sigma5?: number | null
          sol_sigma5?: number | null
          start_price?: number | null
          starts_at: string
          status?: string
          token_address: string
          token_symbol: string
        }
        Update: {
          created_at?: string
          end_price?: number | null
          ends_at?: string
          id?: string
          p0?: number | null
          pool_address?: string
          real_samples?: number | null
          sigma5?: number | null
          sol_sigma5?: number | null
          start_price?: number | null
          starts_at?: string
          status?: string
          token_address?: string
          token_symbol?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      ensure_player: {
        Args: { _id: string }
        Returns: {
          created_at: string
          display_name: string
          id: string
          name_changed_at: string | null
        }
        SetofOptions: {
          from: "*"
          to: "players"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      leaderboard: {
        Args: { _player: string; _since: string }
        Returns: {
          average: number
          best: number
          display_name: string
          is_me: boolean
          rank: number
          rounds: number
          total: number
        }[]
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
