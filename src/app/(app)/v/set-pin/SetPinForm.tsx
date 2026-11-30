"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Banner, Button, TextField } from "@/components/ds";
import { PIN_LENGTH, weakPinReason } from "@/lib/volunteer-account";

export default function SetPinForm() {
  const router = useRouter();
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const weak = weakPinReason(pin);
    if (weak) return setError(weak);
    if (pin !== confirm) return setError("The two PINs don't match");
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/v/pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error ?? "Couldn't save your PIN: try again");
        setBusy(false);
        return;
      }
      router.replace(json.signInAgain ? "/v/login" : "/v");
      router.refresh();
    } catch {
      setError("No connection: try again");
      setBusy(false);
    }
  }

  const digits = (v: string) => v.replace(/\D/g, "").slice(0, PIN_LENGTH);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      className="mt-8 flex flex-col gap-4 rounded-12 bg-white p-5 shadow-dock-xl"
    >
      {error && (
        <div role="alert">
          <Banner tone="danger">{error}</Banner>
        </div>
      )}
      <TextField
        label="New PIN"
        type="password"
        inputMode="numeric"
        autoComplete="new-password"
        required
        value={pin}
        onChange={(e) => setPin(digits(e.target.value))}
        placeholder="6 digits"
      />
      <TextField
        label="Type it again"
        type="password"
        inputMode="numeric"
        autoComplete="new-password"
        required
        value={confirm}
        onChange={(e) => setConfirm(digits(e.target.value))}
        placeholder="6 digits"
      />
      <Button
        type="submit"
        variant="dark"
        disabled={busy || pin.length !== PIN_LENGTH || confirm.length !== PIN_LENGTH}
        className="h-12! text-16!"
      >
        {busy ? "Saving…" : "Save PIN"}
      </Button>
    </form>
  );
}
