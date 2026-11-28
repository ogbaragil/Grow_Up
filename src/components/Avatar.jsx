import React, { useId, useLayoutEffect, useRef } from "react";
import { Check } from "lucide-react";
import "./avatar.css";

// ── Profile avatars ─────────────────────────────────────────────────────────
// Twelve illustrated characters in the app's palette (greens first, warm
// accents, graphite features with round 2.5px strokes like the Lucide icons).
// The choice is stored as state.profile.avatar (one of the ids below), so it
// rides along with local storage and the cloud backup like the rest of the
// profile. Anyone without a choice gets a stable default worked out from a
// seed (their user id or email), never a letter.

const INK = "#15181D";
const eye = (cx, cy, r = 2.3) => <circle cx={cx} cy={cy} r={r} fill={INK} />;
const line = { fill: "none", stroke: INK, strokeWidth: 2.5, strokeLinecap: "round", strokeLinejoin: "round" };
const cheek = (cx, cy) => <circle cx={cx} cy={cy} r={2.6} fill="#F2A7B0" opacity=".75" />;

export const AVATARS = [
  {
    id: "sprout", name: "Sprout", bg: "#DDF1E4",
    art: () => (<>
      <path d="M32 24 C 22 24 15 17 15 9 C 24 9 31 14 32 24 Z" fill="#3BAA6B" />
      <path d="M32 24 C 41 22 48 15 49 7 C 39 7 33 13 32 24 Z" fill="#2F8F5B" />
      <path d="M32 23 L32 29" stroke="#2F8F5B" strokeWidth="3" strokeLinecap="round" />
      <circle cx="32" cy="42" r="16" fill="#6FC08D" />
      {eye(26, 40)}{eye(38, 40)}
      <path d="M27.5 45.5 Q32 49.5 36.5 45.5" {...line} />
      {cheek(21.5, 45.5)}{cheek(42.5, 45.5)}
    </>),
  },
  {
    id: "koala", name: "Koala", bg: "#DCE7F1",
    art: () => (<>
      <circle cx="15" cy="26" r="11" fill="#8E9AA6" />
      <circle cx="49" cy="26" r="11" fill="#8E9AA6" />
      <circle cx="15.5" cy="26.5" r="6" fill="#EBD8D3" />
      <circle cx="48.5" cy="26.5" r="6" fill="#EBD8D3" />
      <ellipse cx="32" cy="38" rx="18" ry="17" fill="#A9B4BF" />
      <ellipse cx="32" cy="41.5" rx="5.5" ry="7" fill={INK} />
      <ellipse cx="30.4" cy="38.5" rx="1.6" ry="2.2" fill="#fff" opacity=".35" />
      {eye(23.5, 35)}{eye(40.5, 35)}
    </>),
  },
  {
    id: "owl", name: "Owl", bg: "#F4E7D1",
    art: () => (<>
      <path d="M14 24 L17 10 L27 19 Z" fill="#8A5C34" />
      <path d="M50 24 L47 10 L37 19 Z" fill="#8A5C34" />
      <ellipse cx="32" cy="38" rx="19" ry="20" fill="#9C6B3F" />
      <ellipse cx="32" cy="48" rx="11" ry="8.5" fill="#D9B48A" />
      <circle cx="24" cy="33" r="7.5" fill="#FFF8EC" />
      <circle cx="40" cy="33" r="7.5" fill="#FFF8EC" />
      {eye(25, 34, 3.4)}{eye(39, 34, 3.4)}
      <path d="M29.5 39 L34.5 39 L32 43.5 Z" fill="#E9B949" />
    </>),
  },
  {
    id: "fox", name: "Fox", bg: "#FCE4D4",
    art: () => (<>
      <path d="M13 11 L29 21 L17 30 Z" fill="#E07A3F" />
      <path d="M51 11 L35 21 L47 30 Z" fill="#E07A3F" />
      <path d="M17 16 L24.5 21.5 L19 26 Z" fill={INK} opacity=".75" />
      <path d="M47 16 L39.5 21.5 L45 26 Z" fill={INK} opacity=".75" />
      <path d="M10 27 C 12 20 20 19 32 19 C 44 19 52 20 54 27 C 52 40 42 52 32 54 C 22 52 12 40 10 27 Z" fill="#E07A3F" />
      <path d="M10.5 28 C 17 31 25 35 32 46 C 24 52 14 43 10.5 28 Z" fill="#FFF7EE" />
      <path d="M53.5 28 C 47 31 39 35 32 46 C 40 52 50 43 53.5 28 Z" fill="#FFF7EE" />
      {eye(24, 32)}{eye(40, 32)}
      <circle cx="32" cy="49" r="3" fill={INK} />
    </>),
  },
  {
    id: "turtle", name: "Turtle", bg: "#E2F2E7",
    art: () => (<>
      <ellipse cx="15" cy="50" rx="4.5" ry="3.5" fill="#8CCB9C" />
      <ellipse cx="37" cy="50" rx="4.5" ry="3.5" fill="#8CCB9C" />
      <path d="M5 46 C 5 30 14 20 26 20 C 38 20 47 30 47 46 Z" fill="#2F8F5B" />
      <path d="M26 27 L33 31 L33 38.5 L26 42.5 L19 38.5 L19 31 Z" fill="#5DBB7F" />
      <path d="M12 40 L19 38.5 M40 40 L33 38.5 M26 42.5 L26 46 M19 31 L13 28 M33 31 L39 28" stroke="#5DBB7F" strokeWidth="2.5" strokeLinecap="round" />
      <rect x="3" y="43.5" width="46" height="5" rx="2.5" fill="#237A4B" />
      <circle cx="50" cy="37" r="8.5" fill="#8CCB9C" />
      {eye(52, 35, 2.1)}
      <path d="M48 40.5 Q51 42.5 54.5 40.5" {...line} strokeWidth="2.2" />
    </>),
  },
  {
    id: "bee", name: "Bee", bg: "#FBF0CC",
    clip: true,
    art: (clipId) => (<>
      <ellipse cx="19" cy="21" rx="8" ry="10.5" transform="rotate(-28 19 21)" fill="#FFFFFF" opacity=".9" />
      <ellipse cx="45" cy="21" rx="8" ry="10.5" transform="rotate(28 45 21)" fill="#FFFFFF" opacity=".9" />
      <path d="M27 23 Q24 15 19 12 M37 23 Q40 15 45 12" {...line} />
      <circle cx="19" cy="12" r="2.4" fill={INK} />
      <circle cx="45" cy="12" r="2.4" fill={INK} />
      <clipPath id={clipId}><circle cx="32" cy="39" r="17" /></clipPath>
      <circle cx="32" cy="39" r="17" fill="#E9B949" />
      <g clipPath={`url(#${clipId})`} fill={INK}>
        <rect x="10" y="44" width="44" height="4.5" />
        <rect x="10" y="52" width="44" height="4.5" />
      </g>
      {eye(26, 34)}{eye(38, 34)}
      <path d="M28.5 38.5 Q32 41.5 35.5 38.5" {...line} />
    </>),
  },
  {
    id: "piggy", name: "Piggy", bg: "#F9E0E3",
    art: () => (<>
      <path d="M13 22 L19 9 L28 18 Z" fill="#E88D9A" />
      <path d="M51 22 L45 9 L36 18 Z" fill="#E88D9A" />
      <circle cx="32" cy="37" r="19" fill="#F2A7B0" />
      <rect x="26" y="20.5" width="12" height="3" rx="1.5" fill={INK} opacity=".7" />
      <circle cx="32" cy="12" r="5" fill="#E9B949" />
      <path d="M32 9.5 L32 14.5" stroke="#B88A2B" strokeWidth="2" strokeLinecap="round" />
      <ellipse cx="32" cy="43" rx="8.5" ry="6" fill="#E88D9A" />
      <ellipse cx="29" cy="43" rx="1.5" ry="2.1" fill="#B95A69" />
      <ellipse cx="35" cy="43" rx="1.5" ry="2.1" fill="#B95A69" />
      {eye(24, 33)}{eye(40, 33)}
    </>),
  },
  {
    id: "penguin", name: "Penguin", bg: "#DFE8F5",
    art: () => (<>
      <ellipse cx="32" cy="38" rx="18.5" ry="20" fill="#1F2630" />
      <path d="M32 30 C 28 24 18 25 18 35 C 18 46 26 52 32 52 C 38 52 46 46 46 35 C 46 25 36 24 32 30 Z" fill="#FFFFFF" />
      {eye(26, 35)}{eye(38, 35)}
      <path d="M28 40 L36 40 L32 45 Z" fill="#F0A43A" />
      {cheek(22.5, 42)}{cheek(41.5, 42)}
    </>),
  },
  {
    id: "cactus", name: "Cactus", bg: "#F6EBD9",
    art: () => (<>
      <path d="M22 32 L18 32 Q14.5 32 14.5 28.5 L14.5 23" fill="none" stroke="#3BAA6B" strokeWidth="6" strokeLinecap="round" />
      <path d="M42 28 L46 28 Q49.5 28 49.5 24.5 L49.5 18" fill="none" stroke="#3BAA6B" strokeWidth="6" strokeLinecap="round" />
      <rect x="22" y="12" width="20" height="34" rx="10" fill="#3BAA6B" />
      <path d="M18 45 L46 45 L42.5 58 L21.5 58 Z" fill="#C8643B" />
      <rect x="16" y="41" width="32" height="6" rx="2.5" fill="#D9774C" />
      {eye(28, 26, 2.1)}{eye(36, 26, 2.1)}
      <path d="M29 31 Q32 33.5 35 31" {...line} strokeWidth="2.2" />
      <circle cx="38" cy="12.5" r="4" fill="#F2A7B0" />
      <circle cx="38" cy="12.5" r="1.6" fill="#E9B949" />
    </>),
  },
  {
    id: "rocket", name: "Rocket", bg: "#D7E6F8",
    art: () => (
      <g transform="rotate(32 32 33)">
        <path d="M26 46 Q32 63 38 46 Z" fill="#E9B949" />
        <path d="M29 46 Q32 56 35 46 Z" fill="#E07A3F" />
        <path d="M24.5 34 L16 46 L25 46 Z" fill="#2F8F5B" />
        <path d="M39.5 34 L48 46 L39 46 Z" fill="#2F8F5B" />
        <path d="M32 7 C 42 15 42 32 40 46 L24 46 C 22 32 22 15 32 7 Z" fill="#FFFFFF" />
        <circle cx="32" cy="25" r="5.5" fill="#2F8F5B" />
        <circle cx="32" cy="25" r="3" fill="#BFE6CF" />
      </g>
    ),
  },
  {
    id: "cat", name: "Cat", bg: "#E7E1F6",
    art: () => (<>
      <path d="M13 28 L15 9 L29 18 Z" fill="#4A4F57" />
      <path d="M51 28 L49 9 L35 18 Z" fill="#4A4F57" />
      <path d="M17 21 L18 14 L24.5 18.5 Z" fill="#F2A7B0" />
      <path d="M47 21 L46 14 L39.5 18.5 Z" fill="#F2A7B0" />
      <ellipse cx="32" cy="37" rx="19.5" ry="17" fill="#4A4F57" />
      <ellipse cx="24" cy="34" rx="3.6" ry="4.2" fill="#9BE0B0" />
      <ellipse cx="40" cy="34" rx="3.6" ry="4.2" fill="#9BE0B0" />
      <ellipse cx="24" cy="34" rx="1.2" ry="3" fill={INK} />
      <ellipse cx="40" cy="34" rx="1.2" ry="3" fill={INK} />
      <path d="M30 40 L34 40 L32 42.5 Z" fill="#F2A7B0" />
      <path d="M29 44 Q30.5 46 32 44 Q33.5 46 35 44 M20 41 L11 40 M20 44.5 L12 46.5 M44 41 L53 40 M44 44.5 L52 46.5" fill="none" stroke="#C9CDD3" strokeWidth="1.6" strokeLinecap="round" />
    </>),
  },
  {
    id: "whale", name: "Whale", bg: "#D4ECF0",
    art: () => (<>
      <path d="M32 19 Q30 11 25 8.5 M32 19 Q34 11 39 8.5 M32 19 L32 9" fill="none" stroke="#5FAFD6" strokeWidth="3" strokeLinecap="round" />
      <path d="M10 40 C 10 28 20 20 32 20 C 45 20 54 29 54 41 C 54 50 46 55 32 55 C 19 55 10 50 10 40 Z" fill="#3F7CC4" />
      <path d="M11.5 44 Q32 56 52.5 44 Q50 54 32 55 Q14 54 11.5 44 Z" fill="#CFE3F5" />
      <circle cx="24" cy="36" r="3.6" fill="#FFFFFF" />
      <circle cx="40" cy="36" r="3.6" fill="#FFFFFF" />
      {eye(24.6, 36.5, 2)}{eye(39.4, 36.5, 2)}
      <path d="M27 42 Q32 45.5 37 42" {...line} />
    </>),
  },
];

const BY_ID = Object.fromEntries(AVATARS.map(a => [a.id, a]));

export function isAvatarId(id) {
  return typeof id === "string" && Object.prototype.hasOwnProperty.call(BY_ID, id);
}

// Stable default for anyone who hasn't picked: the same seed always gives the
// same character, on every device.
export function defaultAvatarId(seed) {
  const s = String(seed || "growup");
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return AVATARS[h % AVATARS.length].id;
}

export function resolveAvatarId(chosen, seed) {
  return isAvatarId(chosen) ? chosen : defaultAvatarId(seed);
}

export function avatarSeed(session, isDemo = false) {
  if (isDemo) return "demo";
  return session?.user?.id || session?.user?.email || "growup";
}

export function avatarName(id) {
  return BY_ID[id]?.name || "Avatar";
}

export function Avatar({ id, seed, size = 48, className = "", title }) {
  const clipId = `av${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const avatar = BY_ID[resolveAvatarId(id, seed)];
  return (
    <span className={`gu-avatar ${className}`} style={{ width: size, height: size }} aria-hidden={title ? undefined : "true"} role={title ? "img" : undefined} aria-label={title}>
      <svg viewBox="0 0 64 64" width="100%" height="100%" focusable="false">
        <rect width="64" height="64" fill={avatar.bg} />
        {avatar.art(clipId)}
      </svg>
    </span>
  );
}

// One tap picks. `variant="strip"` scrolls sideways (onboarding);
// `variant="grid"` wraps into rows (Settings sheet).
export function AvatarPicker({ value, onChange, variant = "grid", size = 56, label = "Choose an avatar", showNames = false }) {
  // In the sideways strip, start scrolled so the pre-picked one is in view.
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (variant !== "strip" || !el) return;
    const opt = el.querySelector(`[data-avatar="${value}"]`);
    if (opt) el.scrollLeft = Math.max(0, opt.offsetLeft - el.clientWidth / 2 + opt.offsetWidth / 2);
  }, []);
  const onKeyDown = (e) => {
    const keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    if (!(e.key in keys)) return;
    e.preventDefault();
    const i = Math.max(0, AVATARS.findIndex(a => a.id === value));
    const next = AVATARS[(i + keys[e.key] + AVATARS.length) % AVATARS.length];
    onChange(next.id);
    e.currentTarget.querySelector(`[data-avatar="${next.id}"]`)?.focus();
  };
  return (
    <div ref={ref} className={`gu-avatar-picker ${variant}`} role="radiogroup" aria-label={label} onKeyDown={onKeyDown}>
      {AVATARS.map(a => {
        const selected = a.id === value;
        return (
          <button
            key={a.id}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={a.name}
            tabIndex={selected || (!isAvatarId(value) && a === AVATARS[0]) ? 0 : -1}
            data-avatar={a.id}
            className={`gu-avatar-option${selected ? " selected" : ""}`}
            onClick={() => onChange(a.id)}
          >
            <Avatar id={a.id} size={size} />
            {showNames && <span className="gu-avatar-name">{a.name}</span>}
            {selected && <span className="gu-avatar-check" aria-hidden="true"><Check size={12} strokeWidth={3.5} /></span>}
          </button>
        );
      })}
    </div>
  );
}
