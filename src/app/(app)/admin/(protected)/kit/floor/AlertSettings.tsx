"use client";

import { useState } from "react";
import { Button, Modal, TextField } from "@/components/ds";
import { postExpo } from "../expo-client";

/** Alert settings (0053, choice F): how long an accepted expo task may take before the over-60 s alert. Admins. */
export default function AlertSettings({
  eventId,
  afterS,
  onSaved,
}: {
  eventId: string;
  afterS: number;
  onSaved: (message: string, ok: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(String(afterS));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const seconds = Number(value);
    if (!Number.isInteger(seconds) || seconds < 20 || seconds > 600) {
      setError("Alert after 20 to 600 seconds");
      return;
    }
    setBusy(true);
    const res = await postExpo({ action: "alert-settings", eventId, seconds });
    setBusy(false);
    if (!res.ok) {
      setError(res.message ?? "Try again");
      return;
    }
    setOpen(false);
    onSaved(res.message ?? "Saved", true);
  }

  return (
    <>
      <Button
        onClick={() => {
          setValue(String(afterS));
          setError(null);
          setOpen(true);
        }}
      >
        Alert settings
      </Button>
      <Modal
        open={open}
        title="Alert settings"
        subtitle="The desk and the admins' phones ring until someone taps Seen."
        onClose={() => setOpen(false)}
        footer={
          <div className="flex justify-end gap-2">
            <Button onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="dark" onClick={save} disabled={busy}>
              {busy ? "Saving…" : "Save"}
            </Button>
          </div>
        }
      >
        <TextField
          label="Alert when an expo task isn't done this many seconds after it is accepted"
          hint="20 to 600"
          type="number"
          inputMode="numeric"
          min={20}
          max={600}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError(null);
          }}
        />
        {error && <p className="mt-2 text-12 text-[#B42318]">{error}</p>}
      </Modal>
    </>
  );
}
