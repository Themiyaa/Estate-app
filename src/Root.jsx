import React, { useState, useEffect } from "react";
import { supabase } from "./supabaseClient";
import { loadAllData } from "./dataLoader";
import App, { setLiveData } from "./App.jsx";
import { Leaf, Lock, AlertCircle } from "lucide-react";

function LoginScreen({ onLoggedIn }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    const { data, error: authError } = await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);
    if (authError) {
      setError(authError.message);
      return;
    }
    onLoggedIn(data.session);
  };

  return (
    <div className="min-h-screen bg-stone-100 flex items-center justify-center p-4" style={{ fontFamily: "'IBM Plex Sans', sans-serif" }}>
      <div className="w-full max-w-sm">
        <div className="text-center mb-6">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-emerald-950 text-emerald-50 mb-3">
            <Leaf size={22} />
          </div>
          <h1 className="font-serif text-2xl text-stone-900">Kurunda Estate</h1>
          <p className="text-xs text-stone-400 uppercase tracking-wide mt-1">Land Management Ledger</p>
        </div>

        <form onSubmit={handleSubmit} className="bg-white rounded-xl border border-stone-200 shadow-sm p-6 space-y-4">
          <div>
            <label className="text-xs font-medium text-stone-500 mb-1 block">Email</label>
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600" />
          </div>
          <div>
            <label className="text-xs font-medium text-stone-500 mb-1 block">Password</label>
            <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-stone-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600" />
          </div>
          {error && (
            <div className="flex items-start gap-1.5 text-xs text-rose-600 bg-rose-50 rounded-lg px-3 py-2">
              <AlertCircle size={13} className="mt-0.5 shrink-0" /> {error}
            </div>
          )}
          <button type="submit" disabled={loading}
            className="w-full rounded-lg bg-emerald-700 py-2.5 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60 flex items-center justify-center gap-1.5">
            <Lock size={14} /> {loading ? "Signing in..." : "Sign In"}
          </button>
        </form>
        <p className="text-center text-xs text-stone-400 mt-4">
          Accounts are created in the Supabase dashboard, not here.
        </p>
      </div>
    </div>
  );
}

function LoadingScreen({ label }) {
  return (
    <div className="min-h-screen bg-stone-100 flex items-center justify-center">
      <div className="text-center">
        <div className="w-8 h-8 border-2 border-emerald-700 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
        <p className="text-sm text-stone-500">{label}</p>
      </div>
    </div>
  );
}

export default function Root() {
  const [session, setSession] = useState(undefined); // undefined = checking, null = logged out
  const [role, setRole] = useState(null);
  const [dataReady, setDataReady] = useState(false);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) return;
    (async () => {
      setDataReady(false);
      setLoadError("");
      try {
        const { data: userRow, error: userErr } = await supabase
          .from("app_users")
          .select("role, full_name")
          .eq("user_id", session.user.id)
          .single();
        if (userErr || !userRow) {
          setLoadError("Your login works, but no role is assigned to this account yet in app_users. Ask an Owner/Manager to add you.");
          return;
        }
        setRole(userRow.role);

        const liveData = await loadAllData();
        setLiveData(liveData);
        setDataReady(true);
      } catch (err) {
        setLoadError("Couldn't load data: " + err.message);
      }
    })();
  }, [session]);

  if (session === undefined) return <LoadingScreen label="Checking session..." />;
  if (!session) return <LoginScreen onLoggedIn={setSession} />;
  if (loadError) {
    return (
      <div className="min-h-screen bg-stone-100 flex items-center justify-center p-4">
        <div className="max-w-sm text-center">
          <AlertCircle size={28} className="text-rose-500 mx-auto mb-3" />
          <p className="text-sm text-stone-600">{loadError}</p>
          <button onClick={() => supabase.auth.signOut()} className="mt-4 text-xs text-emerald-700 underline">Sign out</button>
        </div>
      </div>
    );
  }
  if (!dataReady) return <LoadingScreen label="Loading your data..." />;

  return <App role={role} userId={session.user.id} onSignOut={() => supabase.auth.signOut()} />;
}
