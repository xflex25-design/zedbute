export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      artist_verifications: {
        Row: {
          additional_notes: string | null;
          admin_notes: string | null;
          artist_name: string;
          bio: string | null;
          created_at: string;
          deposit_amount: number | null;
          distributor_default: string | null;
          distributor_name: string | null;
          facebook_url: string | null;
          id: string;
          instagram_url: string | null;
          legal_name: string | null;
          payment_phone_number: string | null;
          payment_status: string | null;
          payment_transaction_id: string | null;
          platform: string | null;
          platform_email: string | null;
          platform_user_id: string | null;
          review_date: string | null;
          screenshot_url: string | null;
          soundcloud_url: string | null;
          spotify_url: string | null;
          status: string | null;
          submission_date: string;
          tiktok_url: string | null;
          topic_channel_url: string | null;
          twitter_url: string | null;
          updated_at: string;
          user_id: string;
          website_url: string | null;
          youtube_url: string | null;
        };
        Insert: {
          additional_notes?: string | null;
          admin_notes?: string | null;
          artist_name: string;
          bio?: string | null;
          created_at?: string;
          deposit_amount?: number | null;
          distributor_default?: string | null;
          distributor_name?: string | null;
          facebook_url?: string | null;
          id?: string;
          instagram_url?: string | null;
          legal_name?: string | null;
          payment_phone_number?: string | null;
          payment_status?: string | null;
          payment_transaction_id?: string | null;
          platform?: string | null;
          platform_email?: string | null;
          platform_user_id?: string | null;
          review_date?: string | null;
          screenshot_url?: string | null;
          soundcloud_url?: string | null;
          spotify_url?: string | null;
          status?: string | null;
          submission_date?: string;
          tiktok_url?: string | null;
          topic_channel_url?: string | null;
          twitter_url?: string | null;
          updated_at?: string;
          user_id: string;
          website_url?: string | null;
          youtube_url?: string | null;
        };
        Update: {
          additional_notes?: string | null;
          admin_notes?: string | null;
          artist_name?: string;
          bio?: string | null;
          created_at?: string;
          deposit_amount?: number | null;
          distributor_default?: string | null;
          distributor_name?: string | null;
          facebook_url?: string | null;
          id?: string;
          instagram_url?: string | null;
          legal_name?: string | null;
          payment_phone_number?: string | null;
          payment_status?: string | null;
          payment_transaction_id?: string | null;
          platform?: string | null;
          platform_email?: string | null;
          platform_user_id?: string | null;
          review_date?: string | null;
          screenshot_url?: string | null;
          soundcloud_url?: string | null;
          spotify_url?: string | null;
          status?: string | null;
          submission_date?: string;
          tiktok_url?: string | null;
          topic_channel_url?: string | null;
          twitter_url?: string | null;
          updated_at?: string;
          user_id?: string;
          website_url?: string | null;
          youtube_url?: string | null;
        };
        Relationships: [];
      };
      music_releases: {
        Row: {
          admin_comments: string | null;
          artist_name: string;
          audio_url: string | null;
          completion_email_sent_at: string | null;
          cover_art_url: string | null;
          created_at: string;
          distribution_platforms: Json | null;
          genre: string | null;
          id: string;
          language: string[] | null;
          legal_name: string | null;
          producer_name: string | null;
          release_date: string | null;
          release_type: string | null;
          rights_confirmed: boolean | null;
          status: string | null;
          title: string;
          updated_at: string;
          upload_progress: number | null;
          user_id: string;
        };
        Insert: {
          admin_comments?: string | null;
          artist_name: string;
          audio_url?: string | null;
          completion_email_sent_at?: string | null;
          cover_art_url?: string | null;
          created_at?: string;
          distribution_platforms?: Json | null;
          genre?: string | null;
          id?: string;
          language?: string[] | null;
          legal_name?: string | null;
          producer_name?: string | null;
          release_date?: string | null;
          release_type?: string | null;
          rights_confirmed?: boolean | null;
          status?: string | null;
          title: string;
          updated_at?: string;
          upload_progress?: number | null;
          user_id: string;
        };
        Update: {
          admin_comments?: string | null;
          artist_name?: string;
          audio_url?: string | null;
          completion_email_sent_at?: string | null;
          cover_art_url?: string | null;
          created_at?: string;
          distribution_platforms?: Json | null;
          genre?: string | null;
          id?: string;
          language?: string[] | null;
          legal_name?: string | null;
          producer_name?: string | null;
          release_date?: string | null;
          release_type?: string | null;
          rights_confirmed?: boolean | null;
          status?: string | null;
          title?: string;
          updated_at?: string;
          upload_progress?: number | null;
          user_id?: string;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          artist_name: string | null;
          created_at: string;
          email: string;
          full_name: string | null;
          id: string;
          phone_number: string | null;
          updated_at: string;
        };
        Insert: {
          artist_name?: string | null;
          created_at?: string;
          email: string;
          full_name?: string | null;
          id: string;
          phone_number?: string | null;
          updated_at?: string;
        };
        Update: {
          artist_name?: string | null;
          created_at?: string;
          email?: string;
          full_name?: string | null;
          id?: string;
          phone_number?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      premium_subscriptions: {
        Row: {
          amount: number;
          approved_at: string | null;
          created_at: string;
          expires_at: string | null;
          id: string;
          payment_status: string;
          phone_number: string | null;
          plan: string;
          status: string;
          transaction_id: string | null;
          user_id: string;
        };
        Insert: {
          amount: number;
          approved_at?: string | null;
          created_at?: string;
          expires_at?: string | null;
          id?: string;
          payment_status?: string;
          phone_number?: string | null;
          plan: string;
          status?: string;
          transaction_id?: string | null;
          user_id: string;
        };
        Update: {
          amount?: number;
          approved_at?: string | null;
          created_at?: string;
          expires_at?: string | null;
          id?: string;
          payment_status?: string;
          phone_number?: string | null;
          plan?: string;
          status?: string;
          transaction_id?: string | null;
          user_id?: string;
        };
        Relationships: [];
      };
      release_payments: {
        Row: {
          amount: number;
          created_at: string;
          id: string;
          payment_date: string;
          payment_method: string;
          phone_number: string;
          status: string;
          transaction_id: string;
          updated_at: string;
          user_id: string;
          verified_at: string | null;
          verified_by: string | null;
        };
        Insert: {
          amount: number;
          created_at?: string;
          id?: string;
          payment_date?: string;
          payment_method: string;
          phone_number: string;
          status?: string;
          transaction_id: string;
          updated_at?: string;
          user_id: string;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Update: {
          amount?: number;
          created_at?: string;
          id?: string;
          payment_date?: string;
          payment_method?: string;
          phone_number?: string;
          status?: string;
          transaction_id?: string;
          updated_at?: string;
          user_id?: string;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Relationships: [];
      };
      royalty_records: {
        Row: {
          created_at: string;
          date_earned: string;
          id: string;
          amount: number;
          song_id: string;
          source: string | null;
          status: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          amount: number;
          created_at?: string;
          date_earned?: string;
          id?: string;
          song_id: string;
          source?: string | null;
          status?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          amount?: number;
          created_at?: string;
          date_earned?: string;
          id?: string;
          song_id?: string;
          source?: string | null;
          status?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      songs: {
        Row: {
          artist_id: string;
          created_at: string;
          genre: string | null;
          id: string;
          isrc: string | null;
          metadata: Json | null;
          status: string;
          title: string;
          updated_at: string;
        };
        Insert: {
          artist_id: string;
          created_at?: string;
          genre?: string | null;
          id?: string;
          isrc?: string | null;
          metadata?: Json | null;
          status?: string;
          title: string;
          updated_at?: string;
        };
        Update: {
          artist_id?: string;
          created_at?: string;
          genre?: string | null;
          id?: string;
          isrc?: string | null;
          metadata?: Json | null;
          status?: string;
          title?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      user_roles: {
        Row: {
          created_at: string;
          id: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          role?: Database["public"]["Enums"]["app_role"];
          user_id?: string;
        };
        Relationships: [];
      };
      withdrawal_requests: {
        Row: {
          admin_notes: string | null;
          amount: number;
          bank_account_number: string;
          bank_code: string;
          bank_name: string;
          created_at: string;
          id: string;
          processed_at: string | null;
          requested_at: string;
          status: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          admin_notes?: string | null;
          amount: number;
          bank_account_number: string;
          bank_code: string;
          bank_name: string;
          created_at?: string;
          id?: string;
          processed_at?: string | null;
          requested_at?: string;
          status?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          admin_notes?: string | null;
          amount?: number;
          bank_account_number?: string;
          bank_code?: string;
          bank_name?: string;
          created_at?: string;
          id?: string;
          processed_at?: string | null;
          requested_at?: string;
          status?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      promotion_payments: {
        Row: {
          amount: number;
          created_at: string;
          id: string;
          payment_method: string;
          payment_proof: string | null;
          promotion_id: string;
          status: string;
          transaction_id: string | null;
          updated_at: string;
          user_id: string;
          verified_at: string | null;
          verified_by: string | null;
        };
        Insert: {
          amount: number;
          created_at?: string;
          id?: string;
          payment_method: string;
          payment_proof?: string | null;
          promotion_id: string;
          status?: string;
          transaction_id?: string | null;
          updated_at?: string;
          user_id: string;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Update: {
          amount?: number;
          created_at?: string;
          id?: string;
          payment_method?: string;
          payment_proof?: string | null;
          promotion_id?: string;
          status?: string;
          transaction_id?: string | null;
          updated_at?: string;
          user_id?: string;
          verified_at?: string | null;
          verified_by?: string | null;
        };
        Relationships: [];
      };
      promotions: {
        Row: {
          admin_notes: string | null;
          amount: number;
          created_at: string;
          end_date: string | null;
          id: string;
          message: string | null;
          payment_proof: string | null;
          release_id: string;
          social_handles: string | null;
          start_date: string | null;
          status: string;
          target_audience: string | null;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          admin_notes?: string | null;
          amount?: number;
          created_at?: string;
          end_date?: string | null;
          id?: string;
          message?: string | null;
          payment_proof?: string | null;
          release_id: string;
          social_handles?: string | null;
          start_date?: string | null;
          status?: string;
          target_audience?: string | null;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          admin_notes?: string | null;
          amount?: number;
          created_at?: string;
          end_date?: string | null;
          id?: string;
          message?: string | null;
          payment_proof?: string | null;
          release_id?: string;
          social_handles?: string | null;
          start_date?: string | null;
          status?: string;
          target_audience?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      artist_royalties: {
        Row: {
          current_balance: number;
          id: string;
          total_earned: number;
          total_withdrawn: number;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          current_balance?: number;
          id?: string;
          total_earned?: number;
          total_withdrawn?: number;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          current_balance?: number;
          id?: string;
          total_earned?: number;
          total_withdrawn?: number;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      payout_requests: {
        Row: {
          account_name: string;
          amount: number;
          created_at: string;
          id: string;
          payment_method: string;
          phone_number: string;
          rejection_reason: string | null;
          status: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          account_name: string;
          amount: number;
          created_at?: string;
          id?: string;
          payment_method: string;
          phone_number: string;
          rejection_reason?: string | null;
          status?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          account_name?: string;
          amount?: number;
          created_at?: string;
          id?: string;
          payment_method?: string;
          phone_number?: string;
          rejection_reason?: string | null;
          status?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      boomplay_claims: {
        Row: {
          admin_notes: string | null;
          boomplay_link: string | null;
          claim_status: string | null;
          country_code: string | null;
          created_at: string;
          distributor: string | null;
          email: string;
          email_code: string | null;
          email_verified: boolean | null;
          id: string;
          label_proof_file: string | null;
          mobile_number: string | null;
          name: string;
          notes: string | null;
          payment_amount: number | null;
          payment_status: string | null;
          payment_transaction_id: string | null;
          social_platform: string | null;
          social_profile_link: string | null;
          social_proof_file: string | null;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          admin_notes?: string | null;
          boomplay_link?: string | null;
          claim_status?: string | null;
          country_code?: string | null;
          created_at?: string;
          distributor?: string | null;
          email: string;
          email_code?: string | null;
          email_verified?: boolean | null;
          id?: string;
          label_proof_file?: string | null;
          mobile_number?: string | null;
          name: string;
          notes?: string | null;
          payment_amount?: number | null;
          payment_status?: string | null;
          payment_transaction_id?: string | null;
          social_platform?: string | null;
          social_profile_link?: string | null;
          social_proof_file?: string | null;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          admin_notes?: string | null;
          boomplay_link?: string | null;
          claim_status?: string | null;
          country_code?: string | null;
          created_at?: string;
          distributor?: string | null;
          email?: string;
          email_code?: string | null;
          email_verified?: boolean | null;
          id?: string;
          label_proof_file?: string | null;
          mobile_number?: string | null;
          name?: string;
          notes?: string | null;
          payment_amount?: number | null;
          payment_status?: string | null;
          payment_transaction_id?: string | null;
          social_platform?: string | null;
          social_profile_link?: string | null;
          social_proof_file?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      notifications: {
        Row: {
          created_at: string;
          id: string;
          is_read: boolean | null;
          message: string;
          title: string;
          type: string | null;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          is_read?: boolean | null;
          message: string;
          title: string;
          type?: string | null;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          is_read?: boolean | null;
          message?: string;
          title?: string;
          type?: string | null;
          user_id?: string;
        };
        Relationships: [];
      };
      playlists: {
        Row: {
          created_at: string;
          genre: string | null;
          id: string;
          is_active: boolean | null;
          name: string;
          submission_fee: number;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          genre?: string | null;
          id?: string;
          is_active?: boolean | null;
          name: string;
          submission_fee?: number;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          genre?: string | null;
          id?: string;
          is_active?: boolean | null;
          name?: string;
          submission_fee?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      playlist_submissions: {
        Row: {
          admin_notes: string | null;
          artist_id: string;
          artist_name: string;
          created_at: string;
          curator_message: string | null;
          id: string;
          payment_batch_id: string | null;
          payment_status: string | null;
          release_link: string;
          review_status: string | null;
          song_title: string;
          playlist_id: string;
          updated_at: string;
        };
        Insert: {
          admin_notes?: string | null;
          artist_id: string;
          artist_name: string;
          created_at?: string;
          curator_message?: string | null;
          id?: string;
          payment_batch_id?: string | null;
          payment_status?: string | null;
          release_link: string;
          review_status?: string | null;
          song_title: string;
          playlist_id: string;
          updated_at?: string;
        };
        Update: {
          admin_notes?: string | null;
          artist_id?: string;
          artist_name?: string;
          created_at?: string;
          curator_message?: string | null;
          id?: string;
          payment_batch_id?: string | null;
          payment_status?: string | null;
          release_link?: string;
          review_status?: string | null;
          song_title?: string;
          playlist_id?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      release_tracks: {
        Row: {
          audio_url: string | null;
          created_at: string;
          duration_seconds: number | null;
          id: string;
          release_id: string;
          title: string;
          track_number: number;
          updated_at: string;
        };
        Insert: {
          audio_url?: string | null;
          created_at?: string;
          duration_seconds?: number | null;
          id?: string;
          release_id: string;
          title: string;
          track_number: number;
          updated_at?: string;
        };
        Update: {
          audio_url?: string | null;
          created_at?: string;
          duration_seconds?: number | null;
          id?: string;
          release_id?: string;
          title?: string;
          track_number?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      spotify_claims: {
        Row: {
          admin_notes: string | null;
          claim_status: string | null;
          country_code: string | null;
          created_at: string;
          distributor: string | null;
          email: string;
          email_code: string | null;
          email_verified: boolean | null;
          id: string;
          label_proof_file: string | null;
          mobile_number: string | null;
          name: string;
          notes: string | null;
          payment_amount: number | null;
          payment_status: string | null;
          payment_transaction_id: string | null;
          social_platform: string | null;
          social_profile_link: string | null;
          social_proof_file: string | null;
          spotify_link: string | null;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          admin_notes?: string | null;
          claim_status?: string | null;
          country_code?: string | null;
          created_at?: string;
          distributor?: string | null;
          email: string;
          email_code?: string | null;
          email_verified?: boolean | null;
          id?: string;
          label_proof_file?: string | null;
          mobile_number?: string | null;
          name: string;
          notes?: string | null;
          payment_amount?: number | null;
          payment_status?: string | null;
          payment_transaction_id?: string | null;
          social_platform?: string | null;
          social_profile_link?: string | null;
          social_proof_file?: string | null;
          spotify_link?: string | null;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          admin_notes?: string | null;
          claim_status?: string | null;
          country_code?: string | null;
          created_at?: string;
          distributor?: string | null;
          email?: string;
          email_code?: string | null;
          email_verified?: boolean | null;
          id?: string;
          label_proof_file?: string | null;
          mobile_number?: string | null;
          name?: string;
          notes?: string | null;
          payment_amount?: number | null;
          payment_status?: string | null;
          payment_transaction_id?: string | null;
          social_platform?: string | null;
          social_profile_link?: string | null;
          social_proof_file?: string | null;
          spotify_link?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      user_stats: {
        Row: {
          created_at: string;
          estimated_royalties: number;
          listeners_change_pct: number;
          monthly_listeners: number;
          monthly_streams: number;
          royalties_change_pct: number;
          streams_change_pct: number;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          estimated_royalties?: number;
          listeners_change_pct?: number;
          monthly_listeners?: number;
          monthly_streams?: number;
          royalties_change_pct?: number;
          streams_change_pct?: number;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          estimated_royalties?: number;
          listeners_change_pct?: number;
          monthly_listeners?: number;
          monthly_streams?: number;
          royalties_change_pct?: number;
          streams_change_pct?: number;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"];
          _user_id: string;
        };
        Returns: boolean;
      };
      admin_credit_wallet: {
        Args: {
          p_user_id: string;
          p_amount: number;
          p_note?: string | null;
        };
        Returns: {
          wallet_id: string;
          new_total_earned: number;
          new_balance: number;
        }[];
      };
      complete_payout_request: {
        Args: {
          p_payout_request_id: string;
          p_rejection_reason?: string | null;
        };
        Returns: {
          payout_request_id: string;
          new_status: string;
          new_balance: number | null;
          new_total_withdrawn: number | null;
        }[];
      };
    };
    Enums: {
      app_role: "admin" | "moderator" | "user";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};
