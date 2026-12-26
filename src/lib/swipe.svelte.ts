/** Drag a card sideways to answer it. Vertical movement still scrolls the page (the card has touch-action: pan-y). */
export function swipe(opts: { right: (x: number) => void; left: (x: number) => void; allowed: () => boolean }) {
  let x = $state(0);
  let on = $state(false);
  let from: { x: number; y: number; t: number; id: number } | null = null;
  let dragged = false;
  const reset = () => { from = null; on = false; x = 0; };

  return {
    get x() { return x; },
    get on() { return on; },
    down(e: PointerEvent) {
      const el = e.target as HTMLElement;
      dragged = false;
      if (!e.isPrimary || e.button || el.closest("input, .strip, .picker, .when, .actions, .link, .picks")) return;
      // With a mouse only the photo is a handle, so text can still be selected.
      if (e.pointerType === "mouse" && !el.closest(".photos")) return;
      from = { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId };
    },
    move(e: PointerEvent) {
      if (!from || e.pointerId !== from.id) return;
      const dx = e.clientX - from.x, dy = e.clientY - from.y;
      if (!on) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { from = null; return; }
        if (Math.abs(dx) < 8) return;
        on = dragged = true;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      }
      // A card that can't be healed yet resists.
      x = dx > 0 && !opts.allowed() ? Math.min(60, dx / 4) : dx;
    },
    up(e: PointerEvent) {
      if (!from || !on) { from = null; return; }
      const dx = e.clientX - from.x, speed = Math.abs(dx) / Math.max(1, e.timeStamp - from.t);
      const far = Math.abs(dx) > Math.min(130, innerWidth * 0.3) || (speed > 0.6 && Math.abs(dx) > 45);
      const at = x;
      reset();
      if (far) (dx > 0 ? opts.right : opts.left)(at);
    },
    cancel: reset,
    /** A drag that starts on the photo must not open it as well. */
    click(e: MouseEvent) { if (dragged) { e.stopPropagation(); e.preventDefault(); dragged = false; } },

    /** Sends a copy of the card off the screen, so the next one can be there at once. */
    fly(card: HTMLElement | undefined, dir: 1 | -1, start: number) {
      if (!card || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const box = card.parentElement!.getBoundingClientRect();
      const copy = card.cloneNode(true) as HTMLElement;
      Object.assign(copy.style, { position: "fixed", left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`, boxSizing: "border-box", margin: "0", zIndex: "15", pointerEvents: "none", animation: "none", transition: "none" });
      copy.inert = true;
      copy.setAttribute("aria-hidden", "true");
      copy.dataset.leaving = "";
      copy.querySelector<HTMLElement>(dir > 0 ? ".stamp.yes" : ".stamp.no")!.style.opacity = "1";
      document.body.append(copy);
      copy.animate([
        { transform: `translateX(${start}px) rotate(${start / 45}deg)` },
        { transform: `translateX(${dir * (innerWidth + 80)}px) rotate(${dir * 16}deg)` },
      ], { duration: 300, easing: "ease-in", fill: "forwards" }).finished.finally(() => copy.remove());
    },
  };
}
