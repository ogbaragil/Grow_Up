import React, { useState } from "react";
import { money } from "../lib/money";

const cleanNumber = (text) => {
  let t = String(text).replace(/[^0-9.]/g, "");
  const dot = t.indexOf(".");
  if (dot >= 0) t = t.slice(0, dot + 1) + t.slice(dot + 1).replace(/\./g, "").slice(0, 2);
  return t;
};

// Currency-formatted when idle, plain digits while typing.
export function BalanceInput({ value, onChange, label, className = "acc-input" }) {
  const [text, setText] = useState(null); // null = not focused
  const shown = text === null ? money(value) : text;
  return (
    <input
      className={className}
      type="text"
      inputMode="decimal"
      enterKeyHint="done"
      autoComplete="off"
      aria-label={label}
      value={shown}
      onFocus={e => { setText(Number(value) ? String(Number(value)) : ""); const el = e.target; requestAnimationFrame(() => el.select?.()); }}
      onBlur={() => setText(null)}
      onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
      onChange={e => {
        const t = cleanNumber(e.target.value);
        setText(t);
        onChange(t === "" || t === "." ? 0 : Number(t));
      }}
    />
  );
}
