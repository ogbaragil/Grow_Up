import { useEffect } from "react";

// Locks page scrolling while a sheet, modal or pop-up is open.
//
// `overflow: hidden` alone isn't enough on iOS Safari / installed PWAs: touch
// scrolling still moves the page underneath. Pinning the body with
// `position: fixed` at the current scroll offset (and restoring it after)
// is the reliable cross-browser approach. Nested overlays share one lock.
let lockCount = 0;
let savedScrollY = 0;
let savedStyles = null;

function lock() {
  lockCount += 1;
  if (lockCount > 1) return;
  const body = document.body;
  savedScrollY = window.scrollY || window.pageYOffset || 0;
  savedStyles = {
    position: body.style.position,
    top: body.style.top,
    left: body.style.left,
    right: body.style.right,
    width: body.style.width,
    overflow: body.style.overflow,
  };
  body.style.position = "fixed";
  body.style.top = `-${savedScrollY}px`;
  body.style.left = "0";
  body.style.right = "0";
  body.style.width = "100%";
  body.style.overflow = "hidden";
  document.documentElement.classList.add("scroll-locked");
}

function unlock() {
  lockCount = Math.max(0, lockCount - 1);
  if (lockCount > 0 || !savedStyles) return;
  const body = document.body;
  Object.assign(body.style, savedStyles);
  savedStyles = null;
  document.documentElement.classList.remove("scroll-locked");
  window.scrollTo(0, savedScrollY);
}

export function useScrollLock(active = true) {
  useEffect(() => {
    if (!active || typeof document === "undefined") return undefined;
    lock();
    return unlock;
  }, [active]);
}
