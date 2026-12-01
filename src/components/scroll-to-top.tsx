'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';

/**
 * A new page opens at its top.
 *
 * The App Router does not promise that. On a navigation it scrolls the
 * FIRST SEGMENT THAT CHANGED into view, and it skips the scroll when that
 * segment is already on screen. This layout has two segments that change
 * together — `children` and the `@foot` slot — and a sticky header over
 * both, so opening a recipe from far down a list could leave the reader at
 * the old scroll position, part of the way down the new page.
 *
 * Three cases keep the position they have, on purpose:
 *
 * - **Back and forward.** A `popstate` is the reader returning to a place,
 *   and the browser's own restoration is the right answer there.
 * - **A link to a fragment.** `#panel-method` means "this part of the
 *   page", and the browser scrolls to it.
 * - **A change of query only.** `/search?q=` and the list's filters keep
 *   the pathname, so they keep the reader where they are typing.
 *
 * It runs after Next.js's own scroll handler, which is a layout effect, so
 * its answer is the one that stands. `instant` and not `auto`: the move is
 * a page change, and an animated scroll from the old position would draw
 * the previous page's scroll on the new one.
 */
export function ScrollToTop() {
  const pathname = usePathname();
  const previous = useRef(pathname);
  const popped = useRef(false);

  useEffect(() => {
    const onPop = () => {
      popped.current = true;
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    if (previous.current === pathname) return;
    previous.current = pathname;
    if (popped.current) {
      popped.current = false;
      return;
    }
    if (window.location.hash) return;
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [pathname]);

  return null;
}
