"use client";

import { useState } from "react";
import { Button, Card, TextField } from "@/components/ds";
import { SIREN_AFTER_MAX_S } from "@/lib/alerts-shared";
import { ResultBanner } from "../kit/ScanInput";
import { useAction } from "../inventory/useAction";

/**
 * Configuration -> Volunteers (0061): how long a picker's offer rings softly (one chime and one buzz) before the
 * siren starts. Saving needs Edit on Configuration (the API checks it again); View shows the value only.
 */
export default function PickerRingCard({
  eventId,
  sirenAfterS,
  readOnly,
}: {
  eventId: string;
  sirenAfterS: number;
  readOnly: boolean;
}) {
  const action = useAction("expo");
  const [value, setValue] = useState(String(sirenAfterS));
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const text = value.trim();
    const seconds = Number(text);
    if (text === "" || !Number.isInteger(seconds) || seconds < 0 || seconds > SIREN_AFTER_MAX_S) {
      setError(`Siren after 0 to ${SIREN_AFTER_MAX_S} seconds`);
      return;
    }
    setError(null);
    await action.run({ action: "siren-settings", eventId, seconds });
  }

  return (
    <Card title="Picker ring">
      {readOnly ? (
        <p className="text-14 text-ink">
          {sirenAfterS === 0 ? "Siren straight away" : `Siren after ${sirenAfterS} seconds unanswered`}
        </p>
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-[240px]">
            <TextField
              label="Siren after (seconds unanswered)"
              type="number"
              inputMode="numeric"
              min={0}
              max={SIREN_AFTER_MAX_S}
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setError(null);
              }}
            />
          </div>
          <Button variant="dark" onClick={() => void save()} disabled={action.busy}>
            {action.busy ? "Saving…" : "Save"}
          </Button>
        </div>
      )}
      {error && <p className="mt-2 text-12 text-[#B42318]">{error}</p>}
      <p className="mt-2 text-12 text-ink-tertiary">
        Until then the phone chimes once and buzzes. 0 = siren straight away. A locked phone gets a notification every
        5 s either way.
      </p>
      <ResultBanner banner={action.alert} className="mt-3" />
    </Card>
  );
}
