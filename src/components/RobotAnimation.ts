// ── BINARY ANIMATION ──────────────────────────────────────────

export function toBinary(str: string): string {
  return str
    .split('')
    .map((c) => c.charCodeAt(0).toString(2).padStart(8, '0'))
    .join(' ');
}

// Reserve an element's current box so its transient (binary/noise) contents
// can't reflow the surrounding layout. Returns a cleanup that restores the
// element once the final text has settled.
export function lockDimensions(el: HTMLElement): () => void {
  const rect = el.getBoundingClientRect();
  const prev = {
    minWidth: el.style.minWidth,
    minHeight: el.style.minHeight,
    overflow: el.style.overflow,
    whiteSpace: el.style.whiteSpace,
  };
  el.style.minWidth = `${Math.ceil(rect.width)}px`;
  el.style.minHeight = `${Math.ceil(rect.height)}px`;
  el.style.overflow = 'hidden';
  el.style.whiteSpace = 'nowrap';
  return () => {
    el.style.minWidth = prev.minWidth;
    el.style.minHeight = prev.minHeight;
    el.style.overflow = prev.overflow;
    el.style.whiteSpace = prev.whiteSpace;
  };
}

export function decodeText(
  el: HTMLElement,
  target: string,
  duration: number,
  onDone?: () => void
): ReturnType<typeof setInterval> {
  const steps = 28;
  const interval = duration / steps;
  let step = 0;

  const tick = setInterval(() => {
    step++;
    const progress = step / steps;
    const revealed = Math.floor(progress * target.length);

    let result = target.slice(0, revealed);
    if (revealed < target.length) {
      const noiseLen = Math.min(target.length - revealed, 12);
      for (let i = 0; i < noiseLen; i++) {
        result += Math.random() > 0.5 ? '1' : '0';
      }
    }

    el.textContent = result;

    if (step >= steps) {
      clearInterval(tick);
      el.textContent = target;
      onDone?.();
    }
  }, interval);

  return tick;
}

export interface NameCycleOptions {
  /** How many binary flickers to play before settling on the real name. */
  flickers?: number;
  /** Time from one flicker starting to the next; the first starts one interval in. */
  interval?: number;
  /** Duration of each decode (name → binary and binary → name). */
  decode?: number;
  /** How long the binary state holds before decoding back to the name. */
  hold?: number;
}

// Briefly flickers the name into binary and back a few times, then stops on
// the real name. The real name is the resting state; binary is only ever a
// short interruption. The box is reserved at the wider (binary) state up
// front so the surrounding layout never shifts as the two states swap.
// Returns a stop function that cancels any pending or in-flight flicker.
export function startNameCycle(
  el: HTMLElement,
  realName: string,
  { flickers = 3, interval = 5000, decode = 500, hold = 700 }: NameCycleOptions = {}
): () => void {
  const binaryName = toBinary(realName);
  const timers: ReturnType<typeof setTimeout>[] = [];
  const intervals: ReturnType<typeof setInterval>[] = [];

  // Measure the binary state's box, then hold that as a floor so neither
  // state reflows its neighbours.
  const restore = el.textContent;
  el.textContent = binaryName;
  const rect = el.getBoundingClientRect();
  el.style.minWidth = `${Math.ceil(rect.width)}px`;
  el.style.minHeight = `${Math.ceil(rect.height)}px`;
  el.textContent = restore;

  for (let n = 0; n < flickers; n++) {
    const start = (n + 1) * interval;
    timers.push(
      setTimeout(() => intervals.push(decodeText(el, binaryName, decode)), start),
      setTimeout(() => intervals.push(decodeText(el, realName, decode)), start + decode + hold)
    );
  }

  return () => {
    timers.forEach(clearTimeout);
    intervals.forEach(clearInterval);
  };
}
