"use client";

import { useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Banner, Button, TextField } from "@/components/ds";
import { createBrowserSupabaseClient } from "@/lib/supabase/browser";
import { normalizeUserId, PIN_LENGTH, PIN_PATTERN, USER_ID_PATTERN, volunteerEmail } from "@/lib/volunteer-account";

/**
 * Volunteer app sign-in: the user ID and PIN an organiser gave them (src/lib/volunteer-account.ts).
 * Typed inside the app, so it also works in an app installed to an iPhone home screen. The browser
 * signs in directly, so Supabase's per-IP sign-in limit applies per phone, not to our server.
 * First sign-in (or after an admin reset) continues to /v/set-pin via the /v page guard.
 */
export default function VolunteerLoginPage() {
  const router = useRouter();
  const [userId, setUserId] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signIn() {
    const id = normalizeUserId(userId);
    if (!USER_ID_PATTERN.test(id)) {
      setError("That user ID doesn't look right. Check it with the organiser.");
      return;
    }
    setBusy(true);
    setError(null);
    const supabase = createBrowserSupabaseClient();
    const { error: signInError } = await supabase.auth.signInWithPassword({ email: volunteerEmail(id), password: pin });
    if (signInError) {
      setError(
        signInError.status === 429 || /rate limit/i.test(signInError.message)
          ? "Too many tries. Wait a few minutes and try again."
          : /invalid login credentials/i.test(signInError.message)
            ? "Wrong user ID or PIN. Forgot your PIN? Ask an organiser to reset it."
            : "Couldn't sign in: check your connection and try again."
      );
      setPin("");
      setBusy(false);
      return;
    }
    router.replace("/v");
    router.refresh();
  }

  return (
    <main className="flex min-h-dvh flex-col bg-dark px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(2.5rem,env(safe-area-inset-top))]">
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col">
        <div className="flex flex-col items-center text-center text-white">
          <Image src="/app-icons/volunteer-192.png" alt="" width={72} height={72} className="h-18 w-18 rounded-12 ring-1 ring-white/20" priority />
          <h1 className="mt-4 text-24 font-semibold">TGCG Volunteers</h1>
          <p className="mt-1 text-14 text-white/70">Sign in with the user ID and PIN the organisers gave you.</p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void signIn();
          }}
          className="mt-8 flex flex-col gap-4 rounded-12 bg-white p-5 shadow-dock-xl"
        >
          {error && (
            <div role="alert">
              <Banner tone="danger">{error}</Banner>
            </div>
          )}
          <TextField
            label="User ID"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
            placeholder="e.g. rahul.desk1"
          />
          <TextField
            label="PIN"
            type="password"
            inputMode="numeric"
            autoComplete="current-password"
            required
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, PIN_LENGTH))}
            placeholder="6 digits"
          />
          <Button type="submit" variant="dark" disabled={busy || !userId.trim() || !PIN_PATTERN.test(pin)} className="h-12! text-16!">
            {busy ? "Signing in…" : "Sign in"}
          </Button>
          <p className="text-12 text-ink-muted">Forgot your PIN? Ask an organiser to reset it.</p>
        </form>
      </div>
    </main>
  );
}
