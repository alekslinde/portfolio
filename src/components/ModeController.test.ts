import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { COPY } from '../content';

vi.mock('./PixelRipple', () => ({ triggerPixelRipple: vi.fn() }));
vi.mock('./PixelRain', () => ({
  createRainCanvas: vi.fn(() => document.createElement('canvas')),
  startPixelRain: vi.fn(() => vi.fn()),
}));
vi.mock('./RobotAnimation', () => ({
  toBinary: vi.fn((s: string) => s),
  lockDimensions: vi.fn(() => () => {}),
  decodeText: vi.fn((el: HTMLElement, val: string, _d: number, onDone?: () => void) => {
    el.textContent = val;
    onDone?.();
    return 0;
  }),
  startNameCycle: vi.fn(() => vi.fn()),
}));

import { initModeController, readInitialMode } from './ModeController';
import { decodeText, startNameCycle } from './RobotAnimation';
import { triggerPixelRipple } from './PixelRipple';
import { startPixelRain } from './PixelRain';

function mockReducedMotion(reduce: boolean) {
  window.matchMedia = vi.fn((query: string) => ({
    matches: reduce && query.includes('reduce'),
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}

function makeElements() {
  const el = () => document.createElement('div');
  const projectCount = 3;
  return {
    nameEl: el(),
    tagline: el(),
    projectsLabel: el(),
    projectNums:  Array.from({ length: projectCount }, el),
    projectNames: Array.from({ length: projectCount }, el),
    projectDescs: Array.from({ length: projectCount }, el),
    emailLink: el(),
    liLink: el(),
    ghLink: el(),
    footerNote: el(),
  };
}

function addToggleButton() {
  const btn = document.createElement('button');
  btn.id = 'btn-human';
  btn.setAttribute('aria-pressed', 'false');
  btn.setAttribute('aria-label', 'Switch to robot mode');
  document.body.appendChild(btn);
  return btn;
}

describe('initModeController', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.className = '';
    addToggleButton();
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
    vi.clearAllMocks();
    // @ts-expect-error -- jsdom has no matchMedia; remove any test stub.
    delete window.matchMedia;
    localStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  it('returns setMode and toggle', () => {
    const { setMode, toggle } = initModeController(makeElements(), COPY, 'Aleks Linde');
    expect(typeof setMode).toBe('function');
    expect(typeof toggle).toBe('function');
  });

  it('toggle switches from human to robot', () => {
    const { toggle } = initModeController(makeElements(), COPY, 'Aleks Linde');
    toggle();
    expect(document.body.className).toBe('mode-robot');
  });

  it('toggle switches back to human', () => {
    const { toggle } = initModeController(makeElements(), COPY, 'Aleks Linde');
    toggle();
    toggle();
    expect(document.body.className).toBe('mode-human');
  });

  it('setMode("robot") adds mode-robot class to body', () => {
    const { setMode } = initModeController(makeElements(), COPY, 'Aleks Linde');
    setMode('robot');
    expect(document.body.className).toBe('mode-robot');
  });

  it('setMode("human") adds mode-human class to body', () => {
    const { setMode } = initModeController(makeElements(), COPY, 'Aleks Linde');
    setMode('robot');
    setMode('human');
    expect(document.body.className).toBe('mode-human');
  });

  it('setMode is a no-op when called with the current mode', () => {
    const { setMode } = initModeController(makeElements(), COPY, 'Aleks Linde');
    setMode('human'); // initial mode is already human
    expect(document.body.className).toBe(''); // no class was applied
  });

  it('sets aria-pressed="true" on button when switching to robot', () => {
    const { setMode } = initModeController(makeElements(), COPY, 'Aleks Linde');
    setMode('robot');
    expect(document.getElementById('btn-human')!.getAttribute('aria-pressed')).toBe('true');
  });

  it('sets aria-pressed="false" on button when switching to human', () => {
    const { setMode } = initModeController(makeElements(), COPY, 'Aleks Linde');
    setMode('robot');
    setMode('human');
    expect(document.getElementById('btn-human')!.getAttribute('aria-pressed')).toBe('false');
  });

  it('sets aria-label to "Switch to human mode" when in robot mode', () => {
    const { setMode } = initModeController(makeElements(), COPY, 'Aleks Linde');
    setMode('robot');
    expect(document.getElementById('btn-human')!.getAttribute('aria-label')).toBe('Switch to human mode');
  });

  it('sets aria-label to "Switch to robot mode" when in human mode', () => {
    const { setMode } = initModeController(makeElements(), COPY, 'Aleks Linde');
    setMode('robot');
    setMode('human');
    expect(document.getElementById('btn-human')!.getAttribute('aria-label')).toBe('Switch to robot mode');
  });

  it('updates content elements after timers fire', () => {
    const els = makeElements();
    const { setMode } = initModeController(els, COPY, 'Aleks Linde');
    setMode('robot');
    vi.runAllTimers();
    expect(els.tagline.textContent).toBe(COPY.robot.tagline);
    expect(els.projectsLabel.textContent).toBe(COPY.robot.projectsLabel);
    expect(els.projectNums[0].textContent).toBe(COPY.robot.projects[0].num);
    expect(els.projectNames[0].textContent).toBe(COPY.robot.projects[0].name);
    expect(els.projectNums[2].textContent).toBe(COPY.robot.projects[2].num);
    expect(els.projectNames[2].textContent).toBe(COPY.robot.projects[2].name);
    expect(els.footerNote.textContent).toBe(COPY.robot.footerNote);
  });

  it('restores human content after switching back', () => {
    const els = makeElements();
    const { setMode } = initModeController(els, COPY, 'Aleks Linde');
    setMode('robot');
    vi.runAllTimers();
    setMode('human');
    vi.runAllTimers();
    expect(els.tagline.textContent).toBe(COPY.human.tagline);
    expect(els.projectsLabel.textContent).toBe(COPY.human.projectsLabel);
  });

  it('decodes the projects before the name, tagline, contact and footer', () => {
    const els = makeElements();
    const { setMode } = initModeController(els, COPY, 'Aleks Linde');
    setMode('robot');
    vi.runAllTimers();
    const order = vi.mocked(decodeText).mock.calls.map(([el]) => el);
    const lastProject = Math.max(
      ...[...els.projectNums, ...els.projectNames, ...els.projectDescs].map((el) => order.indexOf(el))
    );
    for (const el of [els.nameEl, els.tagline, els.emailLink, els.footerNote]) {
      expect(order.indexOf(el)).toBeGreaterThan(lastProject);
    }
  });

  it('starts every decode within about 1.5 seconds of toggling', () => {
    const els = makeElements();
    const { setMode } = initModeController(els, COPY, 'Aleks Linde');
    setMode('robot');
    vi.advanceTimersByTime(1500);
    expect(els.footerNote.textContent).toBe(COPY.robot.footerNote);
    expect(els.nameEl.textContent).toBe('Aleks Linde');
  });

  it('starts the name flicker once robot mode has settled', () => {
    const { setMode } = initModeController(makeElements(), COPY, 'Aleks Linde');
    setMode('robot');
    vi.runAllTimers();
    expect(startNameCycle).toHaveBeenCalledOnce();
  });

  it('stops the name flicker when leaving robot mode', () => {
    const { setMode } = initModeController(makeElements(), COPY, 'Aleks Linde');
    setMode('robot');
    vi.runAllTimers();
    const stop = vi.mocked(startNameCycle).mock.results[0].value;
    setMode('human');
    expect(stop).toHaveBeenCalled();
  });

  describe('with reduced motion', () => {
    beforeEach(() => mockReducedMotion(true));

    it('swaps copy immediately without scrambling', () => {
      const els = makeElements();
      const { setMode } = initModeController(els, COPY, 'Aleks Linde');
      setMode('robot');
      expect(els.tagline.textContent).toBe(COPY.robot.tagline);
      expect(els.projectNames[0].textContent).toBe(COPY.robot.projects[0].name);
      expect(decodeText).not.toHaveBeenCalled();
    });

    it('skips the ripple, the rain and the name flicker', () => {
      const { setMode } = initModeController(makeElements(), COPY, 'Aleks Linde');
      setMode('robot');
      vi.runAllTimers();
      expect(triggerPixelRipple).not.toHaveBeenCalled();
      expect(startPixelRain).not.toHaveBeenCalled();
      expect(startNameCycle).not.toHaveBeenCalled();
    });
  });

  it('setMode with instant: true swaps copy without animating', () => {
    const els = makeElements();
    const { setMode } = initModeController(els, COPY, 'Aleks Linde');
    setMode('robot', { instant: true });
    expect(els.tagline.textContent).toBe(COPY.robot.tagline);
    expect(triggerPixelRipple).not.toHaveBeenCalled();
    expect(decodeText).not.toHaveBeenCalled();
    expect(document.body.className).toBe('mode-robot');
  });

  it('toggle remembers the mode in storage and the URL', () => {
    const { toggle } = initModeController(makeElements(), COPY, 'Aleks Linde');
    toggle();
    expect(localStorage.getItem('mode')).toBe('robot');
    expect(new URLSearchParams(window.location.search).get('mode')).toBe('robot');
    toggle();
    expect(localStorage.getItem('mode')).toBe('human');
    expect(window.location.search).toBe('');
  });
});

describe('readInitialMode', () => {
  afterEach(() => {
    localStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  it('defaults to human', () => {
    expect(readInitialMode()).toBe('human');
  });

  it('uses the stored mode', () => {
    localStorage.setItem('mode', 'robot');
    expect(readInitialMode()).toBe('robot');
  });

  it('prefers a ?mode= URL parameter over storage', () => {
    localStorage.setItem('mode', 'robot');
    window.history.replaceState(null, '', '/?mode=human');
    expect(readInitialMode()).toBe('human');
  });

  it('ignores unknown values', () => {
    localStorage.setItem('mode', 'cyborg');
    window.history.replaceState(null, '', '/?mode=nope');
    expect(readInitialMode()).toBe('human');
  });
});

