import React from "react";
import {
  ArrowDownRight, ArrowUpRight, Baby, Banknote, Bitcoin, Briefcase, Building2, CalendarDays, Car, Check,
  CircleAlert, CircleCheck, CircleDot, ClipboardList, CloudSun, Coins, CreditCard, Crosshair, Crown, Dumbbell,
  Flame, Fuel, Gem, Gift, GraduationCap, Hospital, House, Landmark, Laptop, Lock, NotebookPen, PartyPopper,
  PieChart, PiggyBank, Plane, Receipt, RefreshCw, Rocket, Settings2, Shield, ShoppingBag, ShoppingCart,
  Smartphone, Sparkles, Sprout, Store, Target, TrendingUp, TriangleAlert, Trophy, Tv, Users, Wallet, Wifi, Zap,
} from "lucide-react";

// Icons are still stored as emoji strings in user data (accounts, cash flow
// items, goals). That keeps existing data, older app versions and the reminder
// emails working unchanged. This map turns each stored emoji (and the few
// text glyphs the app used as icons) into a Lucide icon when it's drawn.
const MAP = {
  "💵": Banknote, "💳": CreditCard, "🏦": PiggyBank, "🏛": Landmark, "🏠": House, "🏡": House,
  "🚗": Car, "🚙": Car, "📈": TrendingUp, "🛡": Shield, "💻": Laptop, "🎓": GraduationCap,
  "🏥": Hospital, "📱": Smartphone, "⚡": Zap, "🌐": Wifi, "🛒": ShoppingCart, "⛽": Fuel,
  "📺": Tv, "🏋": Dumbbell, "✈": Plane, "🔒": Lock, "₿": Bitcoin, "🏪": Store, "👶": Baby,
  "🔄": RefreshCw, "💎": Gem, "🚀": Rocket, "🎯": Target, "🌱": Sprout, "🧾": Receipt,
  "📋": ClipboardList, "🎁": Gift, "🏆": Trophy, "💼": Briefcase, "👔": Briefcase, "🏗": Building2,
  "🛍": ShoppingBag, "👨‍👩‍👧": Users, "🔥": Flame, "👑": Crown, "🌤": CloudSun, "🎉": PartyPopper,
  "⚙": Settings2, "⚠": TriangleAlert, "✅": CircleCheck, "✓": Check, "📅": CalendarDays,
  "📝": NotebookPen, "✨": Sparkles, "💱": Coins, "💰": Wallet,
  // Text glyphs used as insight / timeline icons
  "↗": ArrowUpRight, "↘": ArrowDownRight, "◔": PieChart, "!": CircleAlert, "◎": Crosshair, "●": CircleDot,
};

// Emoji the icon picker offers (stored as-is, drawn as Lucide icons).
export const ICON_CHOICES = [
  "💵", "💳", "🏦", "🏠", "🚗", "📈", "🏛️", "🛡️", "💻", "🎓", "🏥", "📱",
  "⚡", "🌐", "🛒", "⛽", "📺", "🏋️", "✈️", "🔒", "₿", "🏪", "👶", "🔄",
  "💎", "🚀", "🎯", "🌱", "🧾", "📋", "🎁", "🏆", "💼", "🏗️", "🛍️", "🔥",
];

const LABELS = {
  "💵": "Cash", "💳": "Card", "🏦": "Savings", "🏠": "Home", "🚗": "Car", "📈": "Investments",
  "🏛": "Institution", "🛡": "Protection", "💻": "Work", "🎓": "Education", "🏥": "Health", "📱": "Phone",
  "⚡": "Power", "🌐": "Internet", "🛒": "Groceries", "⛽": "Fuel", "📺": "Streaming", "🏋": "Fitness",
  "✈": "Travel", "🔒": "Locked", "₿": "Crypto", "🏪": "Business", "👶": "Childcare", "🔄": "Subscription",
  "💎": "Milestone", "🚀": "Growth", "🎯": "Target", "🌱": "Start", "🧾": "Bills", "📋": "Loan",
  "🎁": "Gift", "🏆": "Achievement", "💼": "Portfolio", "🏗": "Property", "🛍": "Shopping", "🔥": "FIRE",
};

const clean = (value) => String(value ?? "").replace(/️/g, "").trim();

export function iconFor(value) {
  const key = clean(value);
  return key ? MAP[key] || null : null;
}

export function iconLabel(value) {
  return LABELS[clean(value)] || "Icon";
}

// Draws a stored icon value. Known emoji/glyphs become Lucide icons sized to
// the surrounding font (1em), so existing containers keep their size and
// colour. Anything unknown (a custom emoji or short text someone typed) is
// shown as before.
export function AppIcon({ icon, fallback, size = "1em", strokeWidth = 2.1, className = "app-icon-svg", ...rest }) {
  const value = clean(icon) ? icon : fallback;
  const Comp = iconFor(value);
  if (Comp) return <Comp size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" {...rest} />;
  if (clean(value)) return <span aria-hidden="true">{value}</span>;
  return null;
}
