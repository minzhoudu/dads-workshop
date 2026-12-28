"use client";

import { tr } from "@/lib/i18n";
import type { ParamField } from "@/lib/generators";
import type { Params, ProfileLite } from "@/lib/types";
import { NumberField } from "./NumberField";
import { ProfileSelect } from "./ProfileSelect";

export function ParamsForm({
  fields,
  params,
  profiles,
  onChange,
}: {
  fields: ParamField[];
  params: Params;
  profiles: ProfileLite[];
  onChange: (params: Params) => void;
}) {
  const set = (key: string, value: Params[string]) => onChange({ ...params, [key]: value });

  return (
    <div className="space-y-3">
      {fields.map((f) => (
        <div key={f.key}>
          {f.type === "boolean" ? (
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" className="h-4 w-4 accent-spark-500" checked={params[f.key] === true} onChange={(e) => set(f.key, e.target.checked)} />
              {tr(f.label)}
            </label>
          ) : (
            <>
              <label className="label">{tr(f.label)}</label>
              {f.type === "number" && (
                <NumberField label={tr(f.label)} value={Number(params[f.key])} min={f.min} max={f.max} unit={f.unit} onChange={(v) => set(f.key, v)} />
              )}
              {f.type === "profile" && <ProfileSelect profiles={profiles} value={String(params[f.key])} onChange={(v) => set(f.key, v)} />}
              {f.type === "select" && (
                <select className="input" value={String(params[f.key])} onChange={(e) => set(f.key, e.target.value)}>
                  {f.options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {tr(o.label)}
                    </option>
                  ))}
                </select>
              )}
            </>
          )}
          {f.help && <p className="mt-1 text-[11px] leading-snug text-steel-500">{tr(f.help)}</p>}
        </div>
      ))}
    </div>
  );
}
