"use client";

import { useActionState, useState } from "react";
import { updateSettings } from "@/app/actions";
import { Pills } from "@/components/controls";

const OPTIONS = [
  { value: "ro", label: "Română" },
  { value: "en", label: "English" },
] as const;

export function SettingsForm({ language }: { language: "ro" | "en" }) {
  const [state, action, pending] = useActionState(updateSettings, undefined);
  const [value, setValue] = useState(language);
  return (
    <form action={action} className="flex flex-col items-start gap-4">
      <input type="hidden" name="resultsLanguage" value={value} />
      <Pills label="Limba rezultatelor" options={OPTIONS} value={value} onChange={setValue} />
      <button className="btn" disabled={pending}>Salvează</button>
      {state && "ok" in state && <p role="status" className="m-0 text-sm text-success">{state.ok}</p>}
      {state && "error" in state && <p role="alert" className="m-0 text-sm text-danger">{state.error}</p>}
    </form>
  );
}
