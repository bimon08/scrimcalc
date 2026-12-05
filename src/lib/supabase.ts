import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Lazily construct a Supabase client when valid runtime env credentials exist,
 * avoiding top-level build-time crashes when local `.env.local` uses placeholders.
 */
export function getSupabaseClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !key || !/^https?:\/\//i.test(url)) {
    return null;
  }
  return createClient(url, key);
}

export type Wallet = {
  id: string;
  player_name: string;
  share_token: string;
  phone: string | null;
  created_at: string;
};

export type Transaction = {
  id: string;
  wallet_id: string;
  amount: number; // positive = player owes you, negative = you owe player
  note: string;
  created_at: string;
};

export type WalletWithBalance = Wallet & {
  balance: number;
  transactions: Transaction[];
};
