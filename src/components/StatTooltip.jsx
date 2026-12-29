import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { resolveStatDescription } from '../lib/stat-descriptions.js';

const AUTO_TIP_SELECTORS = [
  '[data-stat-tip]',
  'table th',
  '.era-context-strip > span',
  '.stats-cohort-strip > span',
  '.stats-num-filter > span',
  '.drawer-stat > span',
  '.drawer-metric > span',
  '.drawer-season-primary > div > span',
  '.drawer-season-meta > span > em',
  '.drawer-season-shooting > div > span',
  '.drawer-season-advanced > div > span',
  '.sheet-stat > span',
  '.sheet-table-row > span',
  '.sheet-shooting > div > span',
  '.era-slot-stat > span',
  '.era-advanced-line > span > em',
  '.era-context > span > em',
  '.profile-stat-grid > div > span',
  '.daily-category > span',
  '.daily-summary-label',
  '.outlier-stat > span',
  '.duo-grid-heading > span',
  '.duo-filters > label',
  '.franchise-totals dt',
].join(', ');

const SHOW_DELAY_MS = 95;
const MARGIN_PX = 10;

function extractCandidate(el) {
  const explicitKey = el.getAttribute('data-stat-tip');
  const context = el.closest('.cup-table') ? 'cup' : '';
  if (explicitKey) {
    const info = resolveStatDescription(explicitKey, { context });
    if (info) return { info, sortable: Boolean(el.closest('.stat-sort')) };
  }

  // Avoid firing on <label> body text when hovering inside an <input>/<select>
  if (el.tagName === 'LABEL') {
    const firstChildText = [...el.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent)
      .join(' ')
      .trim();
    const info = resolveStatDescription(firstChildText, { context });
    if (info) return { info, sortable: false };
    return null;
  }

  const em = el.querySelector(':scope > em');
  const rawLabel = (em ? em.textContent : el.textContent) || '';
  const cleaned = rawLabel.replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned.length > 34) return null;

  const info = resolveStatDescription(cleaned, { context });
  if (!info) return null;
  return {
    info,
    sortable: Boolean(el.closest('th')?.querySelector('.stat-sort') || el.matches('.stat-sort')),
  };
}

function suppressNativeTitle(el) {
  const host = el.closest('[title]');
  if (!host || host.hasAttribute('data-fc-orig-title')) return null;
  const orig = host.getAttribute('title');
  if (orig) {
    host.setAttribute('data-fc-orig-title', orig);
    host.removeAttribute('title');
  }
  return host;
}

function restoreNativeTitle(host) {
  if (!host || !host.hasAttribute('data-fc-orig-title')) return;
  host.setAttribute('title', host.getAttribute('data-fc-orig-title'));
  host.removeAttribute('data-fc-orig-title');
}

export default function StatTooltip() {
  const [tip, setTip] = useState(null);
  const [portalRoot, setPortalRoot] = useState(() => document.body);
  const timerRef = useRef(null);
  const activeElRef = useRef(null);
  const titleHostRef = useRef(null);
  const tooltipRef = useRef(null);

  useEffect(() => {
    const hide = () => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (titleHostRef.current) {
        restoreNativeTitle(titleHostRef.current);
        titleHostRef.current = null;
      }
      activeElRef.current = null;
      setTip(null);
    };

    const scheduleShow = (target) => {
      if (!(target instanceof Element)) return;
      if (target.closest('select, option, input, textarea')) {
        hide();
        return;
      }
      const matched = target.closest(AUTO_TIP_SELECTORS);
      if (!matched) {
        hide();
        return;
      }
      if (matched === activeElRef.current) return;
      const resolved = extractCandidate(matched);
      if (!resolved) {
        hide();
        return;
      }

      if (timerRef.current) window.clearTimeout(timerRef.current);
      if (titleHostRef.current) {
        restoreNativeTitle(titleHostRef.current);
        titleHostRef.current = null;
      }
      activeElRef.current = matched;
      titleHostRef.current = suppressNativeTitle(matched);

      timerRef.current = window.setTimeout(() => {
        if (activeElRef.current !== matched || !document.contains(matched)) return;
        const rect = matched.getBoundingClientRect();
        setTip({
          ...resolved,
          anchorRect: rect,
        });
      }, SHOW_DELAY_MS);
    };

    const onPointerOver = (event) => {
      scheduleShow(event.target);
    };
    const onPointerOut = (event) => {
      const next = event.relatedTarget;
      if (activeElRef.current && (!(next instanceof Node) || !activeElRef.current.contains(next))) {
        hide();
      }
    };
    const onFocusIn = (event) => {
      const target = event.target;
      if (target instanceof Element && target.matches(':focus-visible')) {
        scheduleShow(target);
      }
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') hide();
    };
    const onFullscreenChange = () => {
      setPortalRoot(document.fullscreenElement || document.webkitFullscreenElement || document.body);
      hide();
    };

    document.addEventListener('mouseover', onPointerOver, true);
    document.addEventListener('mouseout', onPointerOut, true);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', hide, true);
    document.addEventListener('scroll', hide, true);
    document.addEventListener('mousedown', hide, true);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);

    return () => {
      hide();
      document.removeEventListener('mouseover', onPointerOver, true);
      document.removeEventListener('mouseout', onPointerOut, true);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', hide, true);
      document.removeEventListener('scroll', hide, true);
      document.removeEventListener('mousedown', hide, true);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
    };
  }, []);

  if (!tip) return null;

  const { info, sortable, anchorRect } = tip;
  const estWidth = 276;
  const estHeight = info.formula ? 112 : 90;
  const showAbove = anchorRect.bottom + estHeight + MARGIN_PX > window.innerHeight && anchorRect.top > estHeight + MARGIN_PX;
  const top = showAbove
    ? Math.max(MARGIN_PX, anchorRect.top - estHeight - 8)
    : Math.min(window.innerHeight - estHeight - MARGIN_PX, anchorRect.bottom + 8);
  const centerX = anchorRect.left + anchorRect.width / 2;
  const left = Math.min(
    Math.max(MARGIN_PX, centerX - estWidth / 2),
    window.innerWidth - estWidth - MARGIN_PX,
  );

  return createPortal(
    <div
      ref={tooltipRef}
      className={`stat-tooltip ${showAbove ? 'stat-tooltip--above' : 'stat-tooltip--below'}`}
      role="tooltip"
      style={{ top: `${Math.round(top)}px`, left: `${Math.round(left)}px`, width: `${estWidth}px` }}
    >
      <div className="stat-tooltip-head">
        <strong>{info.name}</strong>
        {sortable ? <span>Click to sort</span> : null}
      </div>
      <p>{info.desc}</p>
      {info.formula ? <code className="stat-tooltip-formula">{info.formula}</code> : null}
    </div>,
    portalRoot || document.body,
  );
}
