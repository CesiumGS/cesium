import {
  ALL,
  CONFIGURATION_FIELDS,
  type facetOptions,
  type Facets,
} from "../series.mjs";
import { Choice } from "./common.tsx";

/**
 * The facets a view filters its runs by (CS-738): device, hardware class
 * and the configuration fields (OS, browser, browser mode, power plan,
 * flags). A facet with a single value has nothing to pick, so it is left
 * out; with one device and one class there is nothing to show at all.
 */
export function FacetChoices({
  options,
  facets,
  onChange,
  minWidth = 160,
}: {
  options: ReturnType<typeof facetOptions>;
  facets: Partial<Facets>;
  onChange: (facets: Partial<Facets>) => void;
  minWidth?: number;
}) {
  return (
    <>
      {options.device.length > 1 && (
        <Choice
          label="Device"
          value={facets.device ?? ALL}
          options={[[ALL, "All devices"], ...options.device]}
          onChange={(v) => onChange({ ...facets, device: v })}
          minWidth={minWidth}
        />
      )}
      {options.hardwareClass.length > 1 && (
        <Choice
          label="Hardware class"
          value={facets.hardwareClass ?? ALL}
          options={[[ALL, "All classes"], ...options.hardwareClass]}
          onChange={(v) => onChange({ ...facets, hardwareClass: v })}
          minWidth={minWidth}
        />
      )}
      {CONFIGURATION_FIELDS.filter(
        ([field]) => options[field as keyof Facets].length > 1,
      ).map(([field, name]) => (
        <Choice
          key={field}
          label={name}
          value={facets[field as keyof Facets] ?? ALL}
          options={[
            [ALL, `Any ${name.toLowerCase()}`],
            ...options[field as keyof Facets],
          ]}
          onChange={(v) => onChange({ ...facets, [field]: v })}
          minWidth={minWidth}
        />
      ))}
    </>
  );
}
