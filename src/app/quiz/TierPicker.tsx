"use client";

import { useId, useState } from "react";
import { PACKS } from "@/data/packs";
import { MAX_TIER, roleIdOf, roleLabel, setTier, TIER_LABEL, type TargetRole, type Tier } from "@/lib/jobs/tiers";

/** Every pack role by its English title, each title once (two packs can share one), for the suggestions under the field. */
const OPTIONS = [...new Set(PACKS.flatMap((p) => Object.keys(p.roles ?? {})).map((id) => roleLabel(id, PACKS)))].sort((a, b) => a.localeCompare(b));

/**
 * G1, Obiective step: the roles to search, in Plan A (principal, max 2) and
 * Plan B (deschis și la, max 4). A typed role lands in Plan A while there is
 * room, then in Plan B. Left empty, the analysis decides (top direction A).
 */
export function TierPicker({ value, onChange }: { value: TargetRole[]; onChange: (next: TargetRole[]) => void }) {
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const list = useId();
  const count = (t: Tier) => value.filter((x) => x.tier === t).length;

  const add = () => {
    const role = text.trim();
    if (!role) return;
    const id = roleIdOf(role, PACKS);
    if (value.some((x) => roleIdOf(x.roleId, PACKS) === id)) return setNote("E deja pe listă.");
    const tier: Tier | null = count("A") < MAX_TIER.A ? "A" : count("B") < MAX_TIER.B ? "B" : null;
    if (!tier) return setNote("Ambele planuri sunt pline: scoate un rol mai întâi.");
    onChange(setTier(value, id, tier, PACKS));
    setText("");
    setNote("");
  };
  const move = (t: TargetRole) => {
    const to: Tier = t.tier === "A" ? "B" : "A";
    const next = setTier(value, t.roleId, to, PACKS);
    setNote(next === value || next.every((x, i) => x === value[i]) ? `${TIER_LABEL[to]} e plin (max ${MAX_TIER[to]}).` : "");
    onChange(next);
  };

  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="m-0 text-sm font-semibold">Ce roluri cauți</p>
        <p className="m-0 text-sm text-muted">
          Plan A e ce vrei; Plan B, ce ai accepta dacă A are puține joburi. Gol: după analiză, direcția de top devine Plan A și următoarele patru, Plan B.
        </p>
      </div>
      <div className="flex gap-2">
        <input
          list={list}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            add();
          }}
          placeholder="ex. Private Chef, Data Analyst"
          aria-label="Adaugă un rol"
          className="field min-h-11 flex-1"
        />
        <datalist id={list}>
          {OPTIONS.map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
        <button type="button" onClick={add} className="btn min-h-11">
          Adaugă
        </button>
      </div>
      {note && (
        <p role="status" className="m-0 text-sm text-muted">
          {note}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {(["A", "B"] as const).map((tier) => (
          <div key={tier} className="neu-in flex flex-col gap-2 p-3" aria-label={`Plan ${tier}`}>
            <p className="label m-0 !text-[9px]">
              Plan {tier} · {TIER_LABEL[tier].toLowerCase()} · {count(tier)}/{MAX_TIER[tier]}
            </p>
            {value.filter((t) => t.tier === tier).length === 0 && <p className="m-0 text-sm text-muted">—</p>}
            <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
              {value
                .filter((t) => t.tier === tier)
                .map((t) => (
                  <li key={t.roleId} className="chip flex items-center gap-2">
                    <span>{roleLabel(t.roleId, PACKS)}</span>
                    <button type="button" onClick={() => move(t)} className="cursor-pointer border-0 bg-transparent p-0 font-mono text-[10px] underline" aria-label={`Mută ${roleLabel(t.roleId, PACKS)} în Plan ${tier === "A" ? "B" : "A"}`}>
                      → {tier === "A" ? "B" : "A"}
                    </button>
                    <button type="button" onClick={() => onChange(setTier(value, t.roleId, null, PACKS))} className="cursor-pointer border-0 bg-transparent p-0" aria-label={`Scoate ${roleLabel(t.roleId, PACKS)}`}>
                      ✕
                    </button>
                  </li>
                ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}
