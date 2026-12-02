import { decodeText, lockDimensions, startNameCycle, toBinary } from './RobotAnimation';
import { createRainCanvas, startPixelRain } from './PixelRain';
import { triggerPixelRipple } from './PixelRipple';
import type { Mode, ModeCopy } from '../content';

export interface ModeElements {
  nameEl: HTMLElement;
  tagline: HTMLElement;
  projectsLabel: HTMLElement;
  projectNums: HTMLElement[];
  projectNames: HTMLElement[];
  projectDescs: HTMLElement[];
  emailLink: HTMLElement;
  liLink: HTMLElement;
  ghLink: HTMLElement;
  footerNote: HTMLElement;
}

// Storage key and URL parameter for the visitor's chosen mode. The inline
// script in Base.astro reads the same key before first paint, so keep them
// in sync.
export const MODE_STORAGE_KEY = 'mode';
export const MODE_URL_PARAM = 'mode';

function isMode(value: unknown): value is Mode {
  return value === 'human' || value === 'robot';
}

// The mode to start in: a `?mode=` URL parameter wins (so a robot-mode link
// can be shared), then the visitor's last choice, then human.
export function readInitialMode(): Mode {
  try {
    const fromUrl = new URLSearchParams(window.location.search).get(MODE_URL_PARAM);
    if (isMode(fromUrl)) return fromUrl;
    const stored = window.localStorage.getItem(MODE_STORAGE_KEY);
    if (isMode(stored)) return stored;
  } catch {
    // Storage can be unavailable (private windows, blocked site data).
  }
  return 'human';
}

function rememberMode(mode: Mode) {
  try {
    window.localStorage.setItem(MODE_STORAGE_KEY, mode);
  } catch {
    // Not fatal: the mode just won't survive a reload.
  }
  try {
    const url = new URL(window.location.href);
    if (mode === 'robot') url.searchParams.set(MODE_URL_PARAM, mode);
    else url.searchParams.delete(MODE_URL_PARAM);
    window.history.replaceState(window.history.state, '', url);
  } catch {
    // Ignore: some embedded contexts disallow history changes.
  }
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

export interface SetModeOptions {
  /** Swap copy immediately with no ripple or scramble. */
  instant?: boolean;
}

export function initModeController(
  els: ModeElements,
  copy: { human: ModeCopy; robot: ModeCopy },
  realName: string
) {
  let stopNameFlicker: (() => void) | null = null;
  let pendingNameCycleTimeout: ReturnType<typeof setTimeout> | null = null;
  const activeDecodeAnimations: ReturnType<typeof setInterval>[] = [];
  const pendingDecodeTimeouts: ReturnType<typeof setTimeout>[] = [];
  // Cleanups that restore locked element boxes; run when a scramble ends or is
  // interrupted so no element is left pinned to a stale size.
  const pendingUnlockers = new Set<() => void>();
  let currentMode: Mode = 'human';
  let stopRain: (() => void) | null = null;
  let rainCanvas: HTMLCanvasElement | null = null;

  function stopNameCycle() {
    if (stopNameFlicker) {
      stopNameFlicker();
      stopNameFlicker = null;
    }
    if (pendingNameCycleTimeout) {
      clearTimeout(pendingNameCycleTimeout);
      pendingNameCycleTimeout = null;
    }
    // Release the box reserved for the binary name-cycle state.
    els.nameEl.style.minWidth = '';
    els.nameEl.style.minHeight = '';
    els.nameEl.textContent = realName;
  }

  function stopAllAnimations() {
    stopNameCycle();
    activeDecodeAnimations.forEach(clearInterval);
    activeDecodeAnimations.length = 0;
    pendingDecodeTimeouts.forEach(clearTimeout);
    pendingDecodeTimeouts.length = 0;
    // Release any element boxes still pinned by an in-flight scramble.
    pendingUnlockers.forEach((unlock) => unlock());
    pendingUnlockers.clear();
  }

  function setMode(mode: Mode, { instant = false }: SetModeOptions = {}) {
    if (mode === currentMode) return;

    const animate = !instant && !prefersReducedMotion();
    const btn = document.getElementById('btn-human');

    // Trigger pixel ripple from button center
    if (btn && animate) {
      const rect = btn.getBoundingClientRect();
      const origin = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      triggerPixelRipple(
        origin,
        mode === 'robot' ? '#00cc44' : '#1a1a18',
        mode === 'robot' ? '#00ff55' : '#474741',
        mode === 'robot' ? 'outward' : 'inward'
      );
    }

    currentMode = mode;
    stopAllAnimations();

    document.body.className = mode === 'robot' ? 'mode-robot' : 'mode-human';

    // Update button ARIA state
    if (btn) {
      btn.setAttribute('aria-pressed', mode === 'robot' ? 'true' : 'false');
      btn.setAttribute('aria-label', mode === 'robot' ? 'Switch to human mode' : 'Switch to robot mode');
    }

    stopRain?.();
    stopRain = null;
    rainCanvas?.remove();
    rainCanvas = null;
    // The rain is continuous ambient motion, so it is skipped entirely for
    // visitors who ask for reduced motion.
    if (mode === 'robot' && !prefersReducedMotion()) {
      rainCanvas = createRainCanvas();
      document.body.appendChild(rainCanvas);
      stopRain = startPixelRain(rainCanvas);
    }

    const c = copy[mode];

    // Targets are decoded in groups, in reading priority: the projects come
    // first (each row as one unit), then the name and tagline, then the
    // contact links and footer.
    const groups: { el: HTMLElement; val: string }[][] = [
      [{ el: els.projectsLabel, val: c.projectsLabel }],
      ...c.projects.map((p, i) => [
        { el: els.projectNums[i], val: p.num },
        { el: els.projectNames[i], val: p.name },
        { el: els.projectDescs[i], val: p.desc },
      ]),
      [{ el: els.nameEl, val: realName }],
      [{ el: els.tagline, val: c.tagline }],
      [
        { el: els.emailLink, val: c.contact.email },
        { el: els.liLink, val: c.contact.linkedin },
        { el: els.ghLink, val: c.contact.github },
      ],
      [{ el: els.footerNote, val: c.footerNote }],
    ]
      .map((g) => g.filter(({ el }) => el != null))
      .filter((g) => g.length > 0);

    if (!animate) {
      groups.flat().forEach(({ el, val }) => {
        el.textContent = val;
      });
      return;
    }

    // Timings keep the whole swap to roughly 1.5s: decoding starts while the
    // ripple is still expanding, and each group follows shortly after the last.
    const RIPPLE_DELAY = 300;
    const STAGGER = 100;
    const DECODE = 400;

    // Lock every target to its pre-scramble box first, so neither the binary
    // encode below nor the later decode noise can reflow the layout. Each lock
    // is released when that element's decode animation lands its final text.
    const locked = groups.map((g) => g.map((t) => ({ ...t, unlock: lockDimensions(t.el) })));
    locked.flat().forEach(({ unlock }) => pendingUnlockers.add(unlock));

    // Immediately encode all content to binary (visible during ripple reveal)
    locked.flat().forEach(({ el, val }) => {
      el.textContent = toBinary(val.slice(0, Math.min(val.length, 8))).slice(0, 20);
    });

    locked.forEach((group, i) => {
      const t = setTimeout(() => {
        group.forEach(({ el, val, unlock }) => {
          const timer = decodeText(el, val, DECODE, () => {
            unlock();
            pendingUnlockers.delete(unlock);
          });
          activeDecodeAnimations.push(timer);
        });
      }, RIPPLE_DELAY + i * STAGGER);
      pendingDecodeTimeouts.push(t);
    });

    if (mode === 'robot') {
      const settled = RIPPLE_DELAY + (locked.length - 1) * STAGGER + DECODE;
      pendingNameCycleTimeout = setTimeout(() => {
        pendingNameCycleTimeout = null;
        stopNameFlicker = startNameCycle(els.nameEl, realName);
      }, settled);
    }
  }

  function toggle() {
    const next: Mode = currentMode === 'human' ? 'robot' : 'human';
    setMode(next);
    rememberMode(next);
  }

  return { setMode, toggle };
}
