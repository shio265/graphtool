"use client";

import type { MouseEvent } from "react";
import { targetGroups } from "@/src/lib/graphtool/targets";
import { sameModel } from "@/src/lib/graphtool/model-identity";
import type { GraphToolController } from "@/src/lib/graphtool/use-graph-tool";
import { Button } from "./button";
import { MenuButton } from "./menu-button";

export function TargetSelector({ tool }: { tool: GraphToolController }) {
  return <div className="targets collapseTools box-border flex max-h-17 shrink-0 items-start overflow-x-auto overflow-y-hidden p-4">{targetGroups.map((group, index) => <div className={`targetClass flex flex-[auto_0_0] ${index ? "ml-4 border-l border-(--background-color-contrast-more) px-4" : ""}`} key={group.type}>
    <div className="targetLabel mr-2.5 flex items-center font-mono text-[11px] leading-none text-(--background-color-contrast-more) uppercase after:whitespace-pre after:content-['_targets:']"><span>{group.type}</span></div>
    {group.buttons.map(([label, models]) => {
      const items = models.map((model) => ({
        label: model.name,
        selected: tool.active.some((entry) => sameModel(entry, model)),
        onSelect: (event: MouseEvent<HTMLElement>) => { void tool.choose(model, !event.ctrlKey && !event.metaKey && event.button !== 1); },
      }));
      const className = "target [&+.target]:ml-1.5";
      if (items.length > 1) return <MenuButton key={label} className={className} label={label} items={items} />;
      const item = items[0];
      return <Button key={label} className={`${className} ${item.selected ? "active" : ""}`} aria-pressed={item.selected}
        onClick={item.onSelect}
        onAuxClick={(event) => { if (event.button === 1) { event.preventDefault(); item.onSelect(event); } }}>{item.label}</Button>;
    })}
  </div>)}</div>;
}
