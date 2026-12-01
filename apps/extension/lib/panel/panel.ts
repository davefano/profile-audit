// The extension UI. Mounted by the Chrome side panel, the Firefox sidebar, and
// the Safari popup (Safari has no sidebar API). Two tabs over one read: Audit
// and Career. Loading, empty and error states cover both.

import { errorText } from '@/lib/runtime';
import { activeProfileSlug, auditActiveProfile, type AuditResult } from '@/lib/audit/run';
import { renderCareer, TIMING } from './career';
import { dotAvatar } from './dots';
import { renderAudit } from './views';
import './panel.css';

type Tab = 'audit' | 'career';

const MARKUP = `
<header class="top">
  <div class="brand">
    <span class="wordmark">Profile Audit</span>
    <span class="subtitle mono dim" id="subtitle">Side panel</span>
    <button class="icon-btn" id="rerun" title="Audit again" aria-label="Audit again">
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M16.5 10a6.5 6.5 0 1 1-2-4.7M16.5 3.5v3.8h-3.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>
  </div>
  <div class="tabs" role="tablist" aria-label="Views">
    <button role="tab" id="tab-audit" aria-controls="result" data-tab="audit">Audit</button>
    <button role="tab" id="tab-career" aria-controls="result" data-tab="career">Career</button>
  </div>
</header>

<main>
  <div id="state-loading" class="pane hidden" aria-busy="true">
    <section class="card">
      <div class="spread"><span class="mono">Reading</span><span class="mono dim" id="loadingSlug"></span></div>
      <div class="hr"></div>
      <div class="skel head pulse"></div><div class="skel w85 pulse"></div>
      <p class="loading-step mono dim" role="status">Reading the whole profile, about 10 seconds…</p>
    </section>
  </div>

  <div id="state-empty" class="pane hidden">
    <section class="card empty">
      <div class="art">${dotAvatar('?', 44)}</div>
      <h2>Open a LinkedIn profile</h2>
      <p>Go to your own profile, or one you're helping with, on www.linkedin.com. This panel follows your tab and audits the profile you open.</p>
    </section>
  </div>

  <div id="state-error" class="pane hidden">
    <section class="card empty error">
      <h2>Couldn't read this profile</h2>
      <p id="errorText" role="alert"></p>
      <button id="retry" class="btn">Try again</button>
    </section>
  </div>

  <div id="result" class="pane hidden" role="tabpanel" tabindex="0"></div>
</main>
`;

const $ = (id: string) => document.getElementById(id)!;
const STATES = ['state-loading', 'state-empty', 'state-error', 'result'] as const;

function showState(id: (typeof STATES)[number]) {
  for (const s of STATES) $(s).classList.toggle('hidden', s !== id);
  // Leaving the result: forget it, so a tab click or a resize can't redraw it over another state.
  if (id !== 'result') shown = null;
}

/** Results by slug for this panel session, so switching tabs doesn't re-read LinkedIn. */
const results = new Map<string, AuditResult>();
let shown: AuditResult | null = null;
let shownSlug: string | null = null;
let running = 0;

// The chosen tab is a per-browser convenience; it can come back empty.
const TAB_KEY = 'profile-audit.tab';
let tab: Tab = (() => {
  try {
    return localStorage.getItem(TAB_KEY) === 'career' ? 'career' : 'audit';
  } catch {
    return 'audit';
  }
})();

/** Reads whose Career entrance has played: it plays once per read, not on every tab switch or resize. */
const entered = new WeakSet<AuditResult>();
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Tick the rings' centre number up from 0 while the rings draw. */
function countUp(el: Element | null) {
  const target = Number(el?.getAttribute('data-count'));
  if (!el || !target) return;
  const start = performance.now();
  const tick = (now: number) => {
    const p = Math.min(1, (now - start) / TIMING.ringsSweep);
    el.textContent = String(Math.round(target * (1 - (1 - p) ** 3))); // ease-out, like the rings
    if (p < 1 && el.isConnected) requestAnimationFrame(tick);
  };
  el.textContent = '0';
  requestAnimationFrame(tick);
}

/** The width the Career charts draw at: the result pane's content box. */
const paneWidth = () => $('result').clientWidth || document.body.clientWidth - 24;

function drawResult() {
  if (!shown) return;
  // The paged Experience list failed: the profile record's first 10 companies are all there is.
  const partial = 'positionGroups' in shown.errors;
  const enter = tab === 'career' && !entered.has(shown);
  if (enter) entered.add(shown);
  $('result').classList.toggle('enter', enter);
  $('result').innerHTML = tab === 'audit' ? renderAudit(shown) : renderCareer(shown.career, paneWidth(), partial);
  if (enter && !reducedMotion()) countUp($('result').querySelector('.count'));
  $('result').setAttribute('aria-labelledby', `tab-${tab}`);
  $('result').querySelectorAll<HTMLImageElement>('.av img').forEach((img) => img.addEventListener('error', () => img.remove(), { once: true }));
}

function selectTab(next: Tab, focus = false) {
  if (next === tab && $('result').innerHTML) return;
  tab = next;
  try {
    localStorage.setItem(TAB_KEY, next);
  } catch {}
  document.querySelectorAll<HTMLButtonElement>('[role="tab"]').forEach((b) => {
    const on = b.dataset.tab === next;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
    if (on && focus) b.focus();
  });
  drawResult();
  scrollTo({ top: 0 });
}

function showResult(r: AuditResult) {
  shown = r;
  showState('result'); // visible first, so the Career charts can measure their width
  drawResult();
}

async function run(force = false) {
  // Only the latest run may draw: an older read finishing late must not replace a newer view.
  const mine = ++running;
  const slug = await activeProfileSlug();
  if (mine !== running) return;
  shownSlug = slug;
  if (!slug) return showState('state-empty');
  const cached = results.get(slug);
  if (cached && !force) return showResult(cached);
  $('loadingSlug').textContent = `/in/${slug}`;
  showState('state-loading');
  $('rerun').classList.add('spinning');
  try {
    const r = await auditActiveProfile();
    if (mine !== running) return;
    if (!r) return showState('state-empty');
    results.set(r.slug, r);
    showResult(r);
  } catch (e) {
    if (mine !== running) return;
    $('errorText').textContent = errorText(e);
    showState('state-error');
  } finally {
    if (mine === running) $('rerun').classList.remove('spinning');
  }
}

/** Redraw the Career charts when the panel's width changes (the side panel can be resized). */
function watchWidth() {
  let width = 0;
  let frame = 0;
  new ResizeObserver(() => {
    const w = paneWidth();
    if (w === width) return; // content height changes don't move the charts
    width = w;
    if (tab !== 'career') return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(drawResult);
  }).observe(document.body);
}

/** Re-run when the active tab moves to a different profile. LinkedIn navigates without reloading. */
function followTabs() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const check = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if ((await activeProfileSlug()) !== shownSlug) run();
    }, 400);
  };
  browser.tabs.onActivated.addListener(check);
  browser.tabs.onUpdated.addListener((_id, info, t) => {
    if (t.active && (info.url || info.status === 'complete')) check();
  });
}

/**
 * Tell the background this window's panel is open, so the toolbar button can
 * close it. Reconnects if the service worker restarts.
 */
async function announcePanel() {
  if (!(browser as any).sidePanel) return; // Chrome only; Firefox/Safari toggle natively.
  const win = await browser.windows.getCurrent().catch(() => null);
  if (!win?.id) return;
  const connect = () => {
    let port: Browser.runtime.Port;
    try {
      port = browser.runtime.connect({ name: `panel:${win.id}` });
    } catch {
      return; // extension was reloaded or removed; this page is orphaned
    }
    port.onMessage.addListener((msg) => {
      if (msg === 'close') window.close();
    });
    port.onDisconnect.addListener(() => setTimeout(connect, 250));
  };
  connect();
}

export async function mountPanel() {
  document.body.innerHTML = MARKUP;
  // Safari shows this UI as a popup, not a side panel.
  if (location.pathname.includes('popup')) $('subtitle').textContent = '';
  selectTab(tab);
  document.querySelector('.tabs')!.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-tab]');
    if (b) selectTab(b.dataset.tab as Tab);
  });
  document.querySelector('.tabs')!.addEventListener('keydown', (e) => {
    const k = (e as KeyboardEvent).key;
    if (k !== 'ArrowLeft' && k !== 'ArrowRight') return;
    e.preventDefault();
    selectTab(tab === 'audit' ? 'career' : 'audit', true);
  });
  $('rerun').addEventListener('click', () => run(true));
  $('retry').addEventListener('click', () => run(true));
  watchWidth();
  followTabs();
  announcePanel();
  run();
}
