"use client";

import type { ProfileKind, ProfileLite } from "@/lib/types";

const KIND_LABELS: Record<ProfileKind, string> = {
  square_tube: "Kvadratne cevi",
  rect_tube: "Pravougaone cevi",
  round_tube: "Okrugle cevi",
  angle: "Ugaonici",
  flat_bar: "Pljosnato gvožđe",
  round_bar: "Okruglo gvožđe",
  square_bar: "Kvadratno gvožđe",
  u_channel: "U profili",
};

export function ProfileSelect({
  profiles,
  value,
  onChange,
  className = "input",
  placeholder,
}: {
  profiles: ProfileLite[];
  value: string;
  onChange: (code: string) => void;
  className?: string;
  placeholder?: string;
}) {
  const groups = new Map<ProfileKind, ProfileLite[]>();
  for (const p of profiles) groups.set(p.kind, [...(groups.get(p.kind) ?? []), p]);

  return (
    <select className={className} value={value} onChange={(e) => e.target.value && onChange(e.target.value)}>
      {placeholder && (
        <option value="" disabled>
          {placeholder}
        </option>
      )}
      {[...groups.entries()].map(([kind, list]) => (
        <optgroup key={kind} label={KIND_LABELS[kind]}>
          {list.map((p) => (
            <option key={p.code} value={p.code}>
              {p.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
