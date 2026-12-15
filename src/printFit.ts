/** The narrowest printable width in CSS px: US Letter landscape (11in) less the 10mm `@page` margins. A4 is wider. */
export const PRINT_PAGE_WIDTH = 980;

/** How much a chart `width` px wide must shrink to fit `pageWidth`; never enlarges it. */
export function printScale(width: number, pageWidth = PRINT_PAGE_WIDTH): number {
  if (!(width > pageWidth)) return 1;
  return Math.floor((pageWidth / width) * 1000) / 1000;
}

/** Horizontal padding, borders and margins around `el` up to the page, which the printed chart can't use. */
function sideSpace(el: HTMLElement): number {
  const px = (v: string) => parseFloat(v) || 0;
  const own = getComputedStyle(el);
  let space = px(own.marginLeft) + px(own.marginRight);
  for (let a = el.parentElement; a; a = a.parentElement) {
    const cs = getComputedStyle(a);
    space += px(cs.marginLeft) + px(cs.marginRight) + px(cs.paddingLeft) + px(cs.paddingRight)
      + px(cs.borderLeftWidth) + px(cs.borderRightWidth);
  }
  return space;
}

/** Sets `--print-scale` on every `[data-print-fit]` chart from its table's narrowest width, so print CSS can zoom it to the page. */
export function fitChartsForPrint(root: ParentNode = document) {
  for (const el of root.querySelectorAll<HTMLElement>('[data-print-fit]')) {
    const table = el.querySelector('table');
    if (!table) continue;
    el.style.removeProperty('--print-scale');
    const width = table.style.width;
    table.style.width = 'min-content';
    const needed = table.offsetWidth + el.offsetWidth - el.clientWidth;
    table.style.width = width;
    el.style.setProperty('--print-scale', String(printScale(needed, PRINT_PAGE_WIDTH - sideSpace(el))));
  }
}

/** Refits the charts whenever the page is about to print (or print media starts to apply). Returns the cleanup. */
export function watchPrintFit(): () => void {
  const fit = () => fitChartsForPrint();
  const media = window.matchMedia('print');
  const onMedia = (e: MediaQueryListEvent) => { if (e.matches) fit(); };
  window.addEventListener('beforeprint', fit);
  media.addEventListener('change', onMedia);
  return () => {
    window.removeEventListener('beforeprint', fit);
    media.removeEventListener('change', onMedia);
  };
}
