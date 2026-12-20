// backend/config/supabase.js
require('dotenv').config();

const { createClient } = require('@supabase/supabase-js');

const supabaseUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

// Node < 22 has no native WebSocket, which supabase-js realtime needs at startup.
// Use the "ws" package only when native WebSocket is missing (run: npm i ws).
const realtimeOptions =
  typeof WebSocket === 'undefined'
    ? { transport: require('ws') }
    : {};

let supabase = null;

if (!supabaseUrl || !serviceRoleKey) {
  console.error('Supabase credentials missing in .env file');
} else {
  supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false
    },
    realtime: realtimeOptions
  });
}

const testSupabaseConnection = async () => {
  try {
    if (!supabase) {
      console.error('Supabase client is not initialized');
      return false;
    }

    const { data, error } = await supabase.storage.listBuckets();

    if (error) {
      console.error('Supabase connection failed:', error.message);
      return false;
    }

    console.log('Supabase connected successfully');
    console.log('Available buckets:', data.map(bucket => bucket.name));

    return true;
  } catch (error) {
    console.error('Supabase connection error:', error.message);
    return false;
  }
};

// Keep the same export shape other files already use: the client itself.
// Attach the helper only when the client exists (it is null if .env is missing).
if (supabase) {
  supabase.testSupabaseConnection = testSupabaseConnection;
}

module.exports = supabase;