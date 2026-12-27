"use client";

import { useId, useState, type MouseEvent } from "react";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import { Button } from "./button";
import { GraphIcon } from "./graph-icon";

interface MenuAction {
  label: string;
  selected?: boolean;
  onSelect: (event: MouseEvent<HTMLElement>) => void;
}

export function MenuButton({ label, items, panel, disabled, className = "" }: {
  label: string; items: MenuAction[]; panel?: boolean; disabled?: boolean; className?: string;
}) {
  const id = useId();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const open = !!anchor && !disabled;
  const pressed = items.some((item) => item.selected !== undefined) ? items.some((item) => item.selected) : undefined;
  const close = () => setAnchor(null);
  const select = (item: MenuAction, event: MouseEvent<HTMLElement>) => {
    close();
    item.onSelect(event);
  };
  return <>
    <Button id={id} type="button" panel={panel} compact={panel} disabled={disabled}
      className={`gap-1 ${className} ${pressed ? "active" : ""}`} aria-pressed={pressed}
      aria-haspopup="menu" aria-expanded={open} aria-controls={open ? `${id}-menu` : undefined}
      onClick={(event) => setAnchor(event.currentTarget)}
      onKeyDown={(event) => {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setAnchor(event.currentTarget); }
      }}>
      {label}<GraphIcon name="caretDown" morphTo="caretUp" active={open} size={14} />
    </Button>
    <Menu anchorEl={anchor} open={open} onClose={close} disableScrollLock transitionDuration={0} marginThreshold={8}
      anchorOrigin={{ vertical: "bottom", horizontal: "right" }} transformOrigin={{ vertical: "top", horizontal: "right" }}
      slotProps={{
        paper: { elevation: 0, sx: {
          mt: "4px", minWidth: 160, maxWidth: "calc(100vw - 16px)", borderRadius: "6px", backgroundImage: "none",
          backgroundColor: "var(--background-color-inputs)", color: "var(--font-color-primary)",
          border: "1px solid var(--background-color-contrast)", boxShadow: "0 10px 15px -3px #0002, 0 4px 6px -2px #0001",
        } },
        list: { id: `${id}-menu`, "aria-labelledby": id, dense: true, sx: { p: "4px", outline: "none" } },
      }}>
      {items.map((item) => <MenuItem key={item.label} disableRipple
        role={item.selected === undefined ? "menuitem" : "menuitemcheckbox"} selected={item.selected}
        onClick={(event) => select(item, event)}
        onAuxClick={(event) => { if (event.button === 1 && item.selected !== undefined) { event.preventDefault(); select(item, event); } }}
        sx={{
          minHeight: "32px", px: "10px", py: "6px", borderRadius: "4px", fontFamily: "var(--font-primary)", fontSize: "12px", lineHeight: "20px", transition: "none",
          "&.Mui-selected": { color: "var(--accent-color)", backgroundColor: "transparent" },
          "&:hover, &.Mui-focusVisible, &.Mui-selected:hover, &.Mui-selected.Mui-focusVisible": { backgroundColor: "color-mix(in srgb, var(--background-color-inputs) 88%, var(--font-color-primary))" },
        }}>
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
        {item.selected && <GraphIcon name="check" size={16} className="ml-3" />}
      </MenuItem>)}
    </Menu>
  </>;
}
