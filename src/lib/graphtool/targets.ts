import groups from "@/public/data/targets/index.json";
import type { Model } from "./types";

export const targetModels: Model[] = [...new Set(groups.flatMap((group) => group.targets))].map((name) => ({
  key: `target:${name}`,
  brand: "Targets",
  name,
  fullName: `${name} Target`,
  fileName: name,
  isTarget: true,
}));

// Group only the controls; each variant keeps its file, selection and share URL.
const byName = new Map(targetModels.map((model) => [model.name, model]));
export const targetGroups = groups.map(({ type, targets, menuPrefixes = [] }) => {
  const buttons = new Map<string, Model[]>();
  for (const name of targets) {
    const label = menuPrefixes.find((prefix) => name.startsWith(`${prefix} `)) ?? name;
    const models = buttons.get(label) ?? [];
    models.push(byName.get(name)!);
    buttons.set(label, models);
  }
  return { type, buttons: [...buttons] };
});
