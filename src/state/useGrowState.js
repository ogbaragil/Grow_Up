import React, { useEffect, useState } from "react";
import { monthKey } from "../lib/dates";
import { EMPTY_STATE, normalizeGrowState } from "./normalize";

export const STORAGE_KEY = "growup_history_monthbar_v1";

// Set by Settings → "Reset data on this device" right after it wipes
// localStorage, holding the signed-in user's id. It lives in sessionStorage,
// which the wipe doesn't touch and which survives the reload in the same tab.
// The next auto-restore check sees it, clears it and skips the restore once,
// so the device really does start fresh (onboarding) instead of pulling the
// cloud backup straight back down. Manual Restore is unaffected.
export const RESET_SKIP_RESTORE_KEY = "growup_reset_skip_restore";

export function readResetSkip() {
  try { return sessionStorage.getItem(RESET_SKIP_RESTORE_KEY); } catch { return null; }
}
export function setResetSkip(userId) {
  try { sessionStorage.setItem(RESET_SKIP_RESTORE_KEY, String(userId)); } catch { /* storage unavailable */ }
}
export function clearResetSkip() {
  try { sessionStorage.removeItem(RESET_SKIP_RESTORE_KEY); } catch { /* storage unavailable */ }
}


export function useGrowState() {
  const [state, setState] = useState(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? normalizeGrowState(JSON.parse(raw)) : EMPTY_STATE;
    } catch {
      return EMPTY_STATE;
    }
  });
  useEffect(() => localStorage.setItem(STORAGE_KEY, JSON.stringify(state)), [state]);
  return [state, setState];
}




