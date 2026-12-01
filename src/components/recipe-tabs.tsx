'use client';

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

import { cn } from '@/lib/utils';

import { FOCUS_RING } from './f/button';

/**
 * C-13 — the panels of a recipe: what goes in, what you do, why it works,
 * and what changed.
 *
 * Two of these are always present and two are not, so the strip is built
 * from the panels this recipe actually has. A tab with nothing behind it is
 * a dead control, and most recipes carry neither a science note nor a
 * second revision (R-SCR-27).
 *
 * The layout differs by width, and deliberately:
 *
 * - On a phone every panel is a tab. Stacking them means scrolling past the
 *   whole ingredient list to reach step one and back up again every time
 *   you need a quantity.
 * - On a wide screen the ingredient list is an aside that stays put, and
 *   the tabs switch the main column between method, science and revisions.
 *   Side by side beats tabs when there is room for both: you can read an
 *   amount without leaving step four.
 *
 * ── THE SHAPE, AND WHY IT IS FLEX ──────────────────────────────────────
 *
 * `design/exports/recipe-1280.html` draws this screen as nested flex boxes
 * and there is no grid on it anywhere:
 *
 *   Recipe body       :891  flex flex-row gap-[ 60px ] items-start
 *     Ingredients aside :895  w-[ 340px ] shrink-0 flex flex-col gap-[ 24px ]
 *     Main column       :1868 [ flex:1_1_0 ] flex flex-col gap-0
 *       Tab rail          :1872 flex flex-row gap-[ 8px ] p-[ 0_0_10px_0 ] + 1px rule
 *       Panel — Method    :1910 flex flex-col gap-[ 40px ] p-[ 30px_60px_0_0 ]
 *
 * Three facts in that drawing decide the whole component.
 *
 * 1. THE STRIP IS INSIDE THE COLUMN, not beside the aside. R-SCR-28 is
 *    drawn, not merely written.
 * 2. THE COLUMN IS `gap-0`. The panel's box top IS the strip's box bottom,
 *    so R-ACC-13 at ≥901 is an equality and not a tolerance. The 30px of
 *    air above the method is `padding-top` INSIDE the panel box.
 * 3. THE COLUMN IS `flex:1 1 0` beside a `shrink-0` aside, so R-SCR-29 —
 *    a recipe with no aside uses the full width — is what happens when the
 *    aside is simply not rendered. It needs no rule of its own.
 *
 * ── WHY THE 2185px FAULT CANNOT COME BACK ──────────────────────────────
 *
 * The Revisions panel once started 2185px down the page, under an empty
 * screen, because `grid-row: 1 / -1` collapses to a single row when no rows
 * are declared, and an aside taller than the active panel then grew the row
 * that held the tab strip. The fix in `globals.css:902` declared named grid
 * areas — which makes the VALUE correct while leaving the PROPERTY, and a
 * later edit could put the span back.
 *
 * This rebuild removes the property instead:
 *
 * - There is no `display: grid` on this screen, so `grid-row`,
 *   `grid-column`, `grid-area` and `span` have nothing to apply to and
 *   `-1` has nothing to resolve against.
 * - The strip is not a SIBLING of the aside at any width ≥901. It is a
 *   grandchild of the container, inside `[data-recipe-column]`. "A tall
 *   aside grows the row holding the strip" has no referent when the strip
 *   is not in a row with the aside — the aside's height is absorbed by the
 *   flex line, and a flex line has no effect on the block flow INSIDE
 *   either item.
 * - The strip's own vertical position is fixed by the column: it is the
 *   column's first child, and the column's cross-start is the row's
 *   cross-start (`items-start`). No content anywhere can push it down.
 *
 * The old fault is unrepresentable here, not merely absent.
 *
 * ── ONE DOM, AND WHO OWNS WHAT (R-CMP-09, R-CMP-10) ────────────────────
 *
 * The element tree the server sends is the element tree at 360 and at 1280.
 * Every panel is rendered, always, and `display: none` from the stylesheet
 * decides what a reader sees — so ticks, the chosen order and the batch
 * value all survive a tab change (R-CMP-10), and a deep link or a Ctrl-F
 * still finds the method on a desktop.
 *
 *   CSS owns what is PAINTED. JS owns what is ANNOUNCED. Both read 901.
 *
 * The painted form is a pure function of `data-active` (and of the two tab
 * counts) plus the media query, so a reader with no JavaScript, and every
 * reader before hydration, gets the correct layout at every width.
 *
 * The ROLES cannot be a stylesheet's job — nothing in CSS rewrites an ARIA
 * attribute — and two of them are false at ≥901: the aside is not a
 * `tabpanel` there (no tab controls it, it is never hidden, and its
 * labelling tab is `display: none`), and a `tabpanel` with no `tablist` in
 * the document is not a tabpanel either. So one boolean, `wide`, flips
 * `role` on the aside, on the panels and on the strip after hydration.
 * That does not break R-CMP-09: the element tree is identical and the
 * pixels are still decided entirely by the stylesheet. Only the attributes
 * on those same nodes differ.
 *
 * ── THE CLASS NAMES THAT ARE GONE ──────────────────────────────────────
 *
 * `recipe-layout`, `recipe-tabs` and `recipe-aside` were §9.4 names that
 * R-CMP-16 retires. They stayed until M7 as selectors only, because
 * `globals.css` still keyed on them (D-03) and `e2e/recipe-layout.spec.ts`
 * selected on all three. M7 deleted that file and the three names with it:
 * `data-recipe`, `data-tab-strip` and `data-recipe-aside` are the hooks now,
 * and the spec reads those. `data-panels` and `data-aside`, which existed
 * for the old stylesheet alone, went in the same pass.
 *
 * Every utility below that existed only to overwrite one of those legacy
 * declarations went too. What the old rules drew, none of it in the design:
 *
 *   .recipe-layout   display:grid, grid-template-columns, gap, align-items
 *   .recipe-tabs     flex-wrap, gap, border-bottom, margin-bottom, and at
 *                    ≤900 padding, overflow-x, position, background
 *   .recipe-tabs b.  font, font-size, font-weight, padding, min-height,
 *                    border-bottom, border-radius, background, colour
 *   .recipe-aside    position, top, gap
 *
 * ── THE PHONE STRIP SCROLLS, AND ONLY WHEN IT MUST ────────────────────
 *
 * `overflow-x: auto` was turned off at M7, not inherited, and the reason
 * given was that the design's four `flex-1` tabs fit 328px with room to
 * spare — so a scroller there would never scroll. That was true of four
 * tabs. It stopped being true at five.
 *
 * MEASURED, at 320px, with all five panels present: the tabs are already at
 * their own label widths (66 + 46 + 46 + 54 + 60) and four 4px gaps, which
 * is 288px inside a 288px content box. Exactly full, with nothing left. A
 * flex item's `min-width` defaults to `auto`, so a tab does NOT squish below
 * its label — it holds its width and the strip overflows instead. With
 * `overflow-visible` that overflow is the PAGE scrolling sideways, which
 * `pnpm audit:ui` counts as a major fault and a reader meets as a tab they
 * cannot reach. A sixth panel, or one longer word, is all it takes.
 *
 * So the property comes back, and the old reasoning is answered rather than
 * ignored:
 *
 * - **It is not a scroller that never scrolls.** `auto` paints no affordance
 *   and takes no scroll while the content fits, so four tabs and five tabs
 *   are byte-for-byte what they were: `flex-1 basis-0` still distributes the
 *   whole width between them.
 * - **It is not the UNREACHABLE shape either, and that shape is not
 *   representable here.** R-ACC-11's check fires on a child stranded PAST
 *   THE START EDGE with `scrollLeft === 0`, which is what
 *   `justify-content: flex-end` plus `overflow-x: auto` did to the nav. This
 *   strip has no `justify-content` at all, so its overflow goes off the END
 *   edge, where scrolling reaches it. **Never give this row a
 *   `justify-*` utility.** That one class is the whole difference between a
 *   scroller and a blocker.
 *
 * On touch this is a drag, for free. A pointer at ≤900 gets the wheel and a
 * scrollbar; there is no drag-to-pan handler, because that costs a
 * pointer-event listener on a control strip to serve a narrow desktop
 * window, and the keyboard already moves between tabs with the arrow keys.
 *
 * **The scrollbar is not hidden**, though every instinct says to hide it on
 * a control strip this small. `auto` only paints one when the content really
 * does overflow, so hiding it would suppress the only visible signal in the
 * one case it exists to serve — and it would suppress it for the pointer
 * user, who has no drag. A phone shows nothing at rest either way, because
 * that platform's scrollbars are overlays.
 *
 * `overflow-y` is NOT left visible, and it cannot be: the spec computes a
 * `visible` on one axis to `auto` when the other is not, so turning on the
 * horizontal scroller makes this row a clip box on BOTH axes. `FOCUS_RING`
 * is `outline-2 outline-offset-2`, which paints 4px outside a tab's border
 * box, and the drawing gives the 360 strip no padding — so the ring was
 * clipped by exactly 4px, top and bottom, on every tab.
 *
 * `max-recipe:py-1` is that 4px and not a pixel more. Measured at 360 with
 * the strip forced into its overflow state: at `py-0` the ring clears the
 * clip edge by −4px top and bottom, and at `py-1` by 0px — fully inside,
 * with nothing spare. The phone strip is 34px rather than the drawn 26px,
 * and that is the one place this departs from the export. A focus ring that
 * is half-drawn is worse than a strip 8px taller than the artboard, and the
 * designer owns the real answer now that the strip can scroll.
 */

const LABELS = {
  ingredients: 'Ingredients',
  method: 'Method',
  core: 'Core',
  batches: 'Batches',
  science: 'Science',
  revisions: 'Revisions',
  variations: 'Variations',
} as const;

type TabKey = keyof typeof LABELS;

/* ── The one place 901 is read at runtime ───────────────────────────────── */

/**
 * `--breakpoint-recipe` is read from the document, never written as a
 * literal here.
 *
 * Tailwind emits an `@theme` breakpoint as a custom property on `:root`, so
 * the token in `src/app/theme.css` is legible to JS as well as to the
 * stylesheet. Writing `matchMedia('(min-width: 901px)')` beside it would put
 * the same number in two places, which is the fault `--breakpoint-shell`
 * was created to remove.
 *
 * The query is built once and cached: `matchMedia` allocates a live object,
 * and `useSyncExternalStore` needs `subscribe` and `getSnapshot` to agree on
 * the same one.
 */
let recipeWidth: MediaQueryList | null = null;

function recipeWidthQuery(): MediaQueryList | null {
  if (typeof window === 'undefined') return null;
  if (recipeWidth === null) {
    const width = getComputedStyle(document.documentElement)
      .getPropertyValue('--breakpoint-recipe')
      .trim();
    recipeWidth = window.matchMedia(`(width >= ${width || '901px'})`);
  }
  return recipeWidth;
}

function subscribeToWidth(onChange: () => void): () => void {
  const query = recipeWidthQuery();
  if (query === null) return () => {};
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

function readWidth(): boolean {
  return recipeWidthQuery()?.matches ?? false;
}

/** The server, and the hydrating render, are narrow. There is no mismatch. */
function readWidthOnServer(): boolean {
  return false;
}

/* ── The boxes ──────────────────────────────────────────────────────────── */

/**
 * `Recipe body`. `items-stretch` at ≤900 was written against `globals.css`,
 * which set `align-items: start` at every width — and in a flex COLUMN that
 * is the horizontal axis, so every panel shrank to its own content width.
 * That file went at M7 and `flex` defaults to `stretch` on its own, so the
 * class now states the value rather than cancelling a rule. It stays: the
 * `recipe:` line beside it writes `items-start`, and the pair reads as one
 * decision at two widths.
 */
const LAYOUT = cn(
  'group/panels flex w-full',
  'max-recipe:flex-col max-recipe:items-stretch max-recipe:gap-7',
  'recipe:flex-row recipe:items-start recipe:gap-15',
);

/**
 * `Main column`, and the two things about it that are load-bearing.
 *
 * `min-w-0` replaces the grid's `minmax(0, 1fr)`. A flex item's `min-width`
 * defaults to `auto`, so one wide ingredient table or one long unbroken
 * token in the method would push the column past its share and scroll the
 * page sideways — R-STA-09, and a `page-overflow` major fault in
 * `pnpm audit:ui`. `flex-1` alone is NOT `minmax(0, 1fr)`.
 *
 * `contents` is scoped to `max-recipe:` and must never apply at ≥901. At
 * ≤900 it is required: the strip is `position: sticky`, and sticky sticks
 * only inside its containing block, which — while the aside carries the
 * active panel — would be a box only as tall as the strip itself.
 * Dissolving the column makes the strip's containing block the whole body.
 * The moment it applied at ≥901 the strip would become a sibling of the
 * aside again and R-SCR-28 would be broken silently.
 *
 * It also carries no role and no accessible name. `display: contents` has a
 * history of removing a named or roled element from the accessibility tree;
 * a bare `<div>` is safe and a `<section aria-label=…>` is not.
 */
const COLUMN = cn('flex min-w-0 flex-1 flex-col gap-0', 'max-recipe:contents');

/**
 * `Tab rail`. 1280: `gap-[ 8px ] p-[ 0_0_10px_0 ]` over a 1px `f-hair` rule.
 * 360: `gap-[ 4px ]`, no rule and no padding.
 *
 * Two deliberate departures from the drawing, both because a still artboard
 * cannot show them:
 *
 * - `bg-paper` at ≤900. The rail is sticky and has 4px gaps between filled
 *   tabs, so without a ground the body text scrolls through the gaps.
 *   (`globals.css` used `--bg-elevated`, which TOKEN-MAP §10.3 has already
 *   collapsed onto `f-paper` — the same colour, correctly named.)
 * - `overflow-visible`, written and not merely omitted. It began as the
 *   answer to the legacy `overflow-x: auto`; that rule is gone and this is
 *   now the only declaration of the property, which is how it should read.
 *
 * THE RULE IS ONE FOUR-VALUE DECLARATION AND NOT `border-b border-solid`.
 * That was forced while the preflight was off: `globals.css` had no
 * universal border reset — its only `*` rule set `box-sizing` — so a bare
 * `border-solid` set `border-style` on ALL FOUR sides while `border-b` gave
 * only the bottom a width, and the other three took the CSS initial
 * `medium`. That drew a 3px `f-hair` box around the whole rail at every
 * width ≥901: the strip measured 39px against the design's 36, the tabs sat
 * 3px in from the panel they label, and the main column started 3px below
 * the aside. The preflight's `* { border: 0 solid }` closes that trap since
 * M7, but the four-value form stays: it is what the export itself draws
 * (`recipe-1280.html:1873`), and `recipe-detail.tsx`, `f/notice.tsx`,
 * `f/note.tsx`, `f/section-label.tsx` and `f/table-row.tsx` all write it.
 *
 * `mb-0`, `max-recipe:p-0` and `max-recipe:border-b-0` are gone. All three
 * cancelled a `.recipe-tabs` declaration and nothing else, and the preflight
 * now zeroes every margin, padding and border width on its own.
 */
const STRIP = cn(
  'flex w-full shrink-0 flex-row flex-nowrap items-center',
  'max-recipe:sticky max-recipe:top-[calc(var(--header-h,7rem)_+_0.5rem)]',
  'max-recipe:z-20 max-recipe:gap-1',
  // Scrolls only when the tabs stop fitting. See the header block: the
  // `py-1` is the focus ring's clearance from the clip edge `overflow-y`
  // brings with it, and there is deliberately no `justify-*` here.
  'max-recipe:overflow-x-auto max-recipe:overscroll-x-contain',
  'max-recipe:py-1',
  'max-recipe:bg-paper',
  'recipe:static recipe:gap-2 recipe:bg-transparent recipe:pb-2.5',
  'recipe:[border-style:solid] recipe:[border-width:0px_0px_1px_0px] recipe:border-b-hair',
);

/**
 * R-SCR-30, generalised. The rule as written covers one case; the reasoning
 * covers three, and the arithmetic belongs in the component rather than in a
 * selector:
 *
 *   aside + Ingredients/Method      2 tabs on a phone, 1 on a desktop
 *   no aside + Method only          1 tab at both widths
 *   no aside + Method/Science       2 tabs at both widths
 *
 * `data-tabs` is what a phone offers and `data-desk-tabs` is what a desktop
 * offers, so the rule is one sentence at each width: hide the strip when its
 * own count is 1. A strip of one is not a choice.
 */
const STRIP_HIDDEN = cn(
  'group-data-[tabs=1]/panels:hidden',
  'recipe:group-data-[desk-tabs=1]/panels:hidden',
);

/**
 * A tab. 1280: `p-[ 6px_11px ]`, 10px mono at 1.5px, `w-fit`. 360:
 * `[ flex:1_1_0 ] p-[ 8px_0px ]` centred, 8px mono at 1.2px.
 *
 * `min-h-0`, `border-0`, `rounded-none` and `font-normal` are not
 * decoration. They were written against `globals.css:879`, which gave this
 * button a 44px minimum height, a 2px underline, an 8px top radius and
 * `font-weight: 650`, where the design's tab is a 25px filled block with
 * none of them. That file went at M7, so none of the four cancels a rule
 * any more: the preflight answers the border, the radius and the weight,
 * and `min-h-0` restates the initial value. All four stay as the design's
 * stated values. `leading-normal` is different — it answers the preflight's
 * own `font: inherit`, which pulls the body's line-height in with
 * everything else, and it is still the only writer.
 *
 * The 8px label clears the tap target at 360 by height, not by luck:
 * 8px + 8px of padding over a 10.4px line box is 26.4px, above the 24px
 * `scripts/audit-ui.ts` reports under.
 */
const TAB = cn(
  'm-0 flex cursor-pointer appearance-none flex-row items-center',
  'min-h-0 rounded-none border-0 p-0',
  'font-mono font-normal whitespace-nowrap uppercase',
  'max-recipe:flex-1 max-recipe:basis-0 max-recipe:justify-center',
  'max-recipe:px-0 max-recipe:py-2',
  'max-recipe:text-08 max-recipe:leading-normal max-recipe:tracking-label',
  'recipe:w-fit recipe:flex-none recipe:shrink-0 recipe:justify-start',
  'recipe:px-2.75 recipe:py-1.5',
  'recipe:text-10 recipe:leading-normal recipe:tracking-spine',
  FOCUS_RING,
);

/**
 * The selected ground, painted from two width-INDEPENDENT attributes.
 *
 * `data-on` is "this tab is the active one". `data-desk-on` is the same
 * question with the desktop's one resolution applied: the Ingredients tab is
 * not offered at ≥901, so an `ingredients` selection has to leave the main
 * column showing the method. Neither attribute knows the width — the media
 * query chooses between them — so the stylesheet still decides the pixels.
 *
 * Every rule here beats the one it must beat by SPECIFICITY and not by
 * source order: `[data-on=true]` adds an attribute selector, so the filled
 * state is (0,2,0) against the quiet state's (0,1,0). Relying on the order
 * Tailwind emits a media variant against a data variant would be a guess.
 *
 * Both grounds are the design's: `f-accent` under `f-on-accent` is 8.06:1
 * light and 6.92:1 dark; the quiet label is `f-ink-3`, 4.70:1 on `f-desk`
 * and 5.25:1 on the paper.
 */
const TAB_GROUND = cn(
  'text-ink-3',
  'max-recipe:bg-desk',
  'recipe:bg-transparent',
  'max-recipe:data-[on=true]:bg-accent max-recipe:data-[on=true]:text-on-accent',
  'recipe:data-[desk-on=true]:bg-accent recipe:data-[desk-on=true]:text-on-accent',
);

/**
 * `Panel — Method`: `p-[ 30px_60px_0px_0px ]` and `gap-[ 40px ]` at 1280, and no
 * padding at 360 where the page's own 28px gap does the work.
 *
 * `hidden` is the base and `flex` arrives with a variant, so the two are
 * never in the same `cn()` argument — `tailwind-merge` groups them together
 * and would drop the first one it saw.
 *
 * The panel does NOT set `items-start`, though the drawing does. The design
 * gives every child of this box `w-full`, and not every block this panel
 * receives writes one, so cross-axis `flex-start` would shrink those to
 * their own text width. It was written when those blocks were still
 * `globals.css` sections; M6 rebuilt them and M7 deleted that file, and the
 * reason survives both because it is about what the children declare, not
 * about what any stylesheet drew.
 */
const PANEL = cn(
  'box-border hidden w-full shrink-0 flex-col gap-10',
  'recipe:pt-7.5 recipe:pr-15',
);

/**
 * Which panel the stylesheet paints, given `data-active` alone.
 *
 * The second class on `method` is the desktop resolution of an
 * `ingredients` selection, which `globals.css:938` spelled out as eight
 * enumerated pairs of selectors. Note what this buys: the painted form is a
 * pure function of an attribute that is already in the server HTML.
 *
 * `ingredients` has no entry: it is the aside, and it carries its own rule.
 */
const PANEL_SHOWN: Partial<Record<TabKey, string>> = {
  method: cn(
    'group-data-[active=method]/panels:flex',
    'recipe:group-data-[active=ingredients]/panels:flex',
  ),
  core: 'group-data-[active=core]/panels:flex',
  batches: 'group-data-[active=batches]/panels:flex',
  science: 'group-data-[active=science]/panels:flex',
  revisions: 'group-data-[active=revisions]/panels:flex',
  variations: 'group-data-[active=variations]/panels:flex',
};

/**
 * `Ingredients aside`: 340px, `shrink-0`, `gap-[ 24px ]`, and first in the
 * row.
 *
 * `-order-1` and not a DOM reorder. The column comes first in the markup so
 * that at ≤900 — where the column dissolves and the strip becomes a sibling
 * of the panels — the tablist precedes every panel it controls, which is
 * what the APG tabs pattern and R-ACC-07 ask for. At ≥901 the aside is no
 * longer a panel but a `complementary` landmark, and a landmark that follows
 * the main content in the reading order is the ordinary case for `<aside>`.
 *
 * Sticky under the measured header, never under a guess: `--header-h` is
 * published by C-20 because this header runs from 54px to 66px depending on
 * its content. The aside pinned at a hard 5rem once, under a header that was
 * 107.7px at 390.
 */
const ASIDE = cn(
  'box-border hidden w-full shrink-0 flex-col gap-6',
  'group-data-[active=ingredients]/panels:flex',
  'recipe:flex recipe:-order-1 recipe:w-85',
  'max-recipe:static',
  'recipe:sticky recipe:top-[calc(var(--header-h,7rem)_+_1rem)]',
);

/* ── The component ──────────────────────────────────────────────────────── */

export function RecipeTabs({
  ingredients,
  method,
  core,
  batches,
  science,
  revisions,
  variations,
}: {
  /**
   * Omitted by a recipe with nothing to put in the aside — a research
   * write-up carries no ingredients and no yield. It used to render the
   * aside anyway, which left a third of a desktop screen blank beside the
   * only column that had anything in it (R-SCR-29).
   */
  ingredients?: ReactNode;
  method: ReactNode;
  /**
   * The core pattern: the plain idea under the dish, its roles and what a
   * cook can swap. Beside Method because it is the other way to read the
   * same dish. Omitted when neither this recipe nor the dish it varies has
   * one (R-SCR-27).
   */
  core?: ReactNode;
  /**
   * The pull tracker: what each piece of the newest run weighed when it went
   * up, what the scale must read to take it down, and when. Beside Core and
   * before Science because it is what a cook opens at the drying box, and
   * Science is what they read afterwards. Omitted when no run of this
   * recipe recorded a hung weight (R-SCR-27).
   */
  batches?: ReactNode;
  science?: ReactNode;
  revisions?: ReactNode;
  /**
   * The variation family — the dish this one came from, the ones beside it,
   * and the ones below it.
   *
   * Beside Revisions and not inside it, which is the owner's own framing and
   * is also the distinction the whole feature exists to keep: the Revisions
   * panel is this dish over time, and the Variations panel is the dishes
   * beside it. One panel holding both would put "revision 3" and "with
   * shiitake" in one list, which is exactly the confusion that makes an
   * agent reach for `revise_recipe`.
   *
   * Omitted — like `science` and `revisions` — when there is nothing behind
   * it, so a dish with no family offers no tab (R-SCR-27).
   */
  variations?: ReactNode;
}) {
  const [active, setActive] = useState<TabKey>(
    ingredients ? 'ingredients' : 'method',
  );

  /**
   * `false` on the server and on the hydrating render, then corrected. It
   * decides ARIA and keyboard behaviour and NOTHING ELSE — never a pixel,
   * never a branch in the markup.
   */
  const wide = useSyncExternalStore(
    subscribeToWidth,
    readWidth,
    readWidthOnServer,
  );

  const panels: { key: TabKey; content: ReactNode }[] = [];
  if (ingredients) panels.push({ key: 'ingredients', content: ingredients });
  panels.push({ key: 'method', content: method });
  if (core) panels.push({ key: 'core', content: core });
  if (batches) panels.push({ key: 'batches', content: batches });
  if (science) panels.push({ key: 'science', content: science });
  if (revisions) panels.push({ key: 'revisions', content: revisions });
  if (variations) panels.push({ key: 'variations', content: variations });

  const deskTabs = panels.length - (ingredients ? 1 : 0);

  /* Which tabs are on screen, and therefore which ones an arrow key may
     land on. Derived from `wide`, never from sniffing `offsetParent`. */
  const offered = panels.filter(
    (panel) => !(wide && panel.key === 'ingredients'),
  );

  /**
   * The strip is offered only while it has something to switch, and that is
   * the same condition the stylesheet paints it by (`STRIP_HIDDEN`), so the
   * roles and the pixels agree by construction. A `tabpanel` with no
   * `tablist` is not a tabpanel, so the panels lose their role with it.
   */
  const asTabs = offered.length > 1;

  /* Width-independent, so the stylesheet may read it: at ≥901 the
     Ingredients tab is painted out, and its selection resolves to method. */
  const deskActive: TabKey = active === 'ingredients' ? 'method' : active;
  const selected = wide ? deskActive : active;

  const buttons = useRef(new Map<TabKey, HTMLButtonElement | null>());

  /*
   * A tab change brings the top of the panels back into view.
   *
   * Every panel stays mounted and the page does not move when the stylesheet
   * swaps one for another, so a reader who scrolled down through a long
   * method and pressed Core landed in the middle of Core, or past its end
   * into the page foot. The fix scrolls only when the top of the panels is
   * ABOVE the viewport: a reader who is already looking at the strip is not
   * moved at all.
   *
   * It clears the sticky header by reading `--header-h`, which C-20
   * publishes for this reason, and the 8px is the strip's own `top` offset
   * at ≤900. `behavior: 'auto'` follows the reader's own setting for smooth
   * scrolling rather than forcing an animation on somebody who turned
   * motion off. The first render is skipped: opening the page is not a tab
   * change.
   */
  const root = useRef<HTMLDivElement>(null);
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    const node = root.current;
    if (!node) return;
    const header =
      Number.parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue(
          '--header-h',
        ),
      ) || 0;
    const top = node.getBoundingClientRect().top + window.scrollY - header - 8;
    if (window.scrollY > top) {
      window.scrollTo({ top: Math.max(0, top), behavior: 'auto' });
    }
  }, [active]);

  /* R-ACC-07 implies the APG tabs pattern: one tab stop for the whole
     strip, and Left/Right/Home/End to move within it. Selection follows
     focus, which is the APG default when every panel is already mounted. */
  function move(from: TabKey, to: number | 'first' | 'last') {
    const keys = offered.map((panel) => panel.key);
    const at = keys.indexOf(from);
    if (at === -1) return;
    const index =
      to === 'first'
        ? 0
        : to === 'last'
          ? keys.length - 1
          : (at + to + keys.length) % keys.length;
    const key = keys[index];
    if (key === undefined) return;
    setActive(key);
    buttons.current.get(key)?.focus();
  }

  const focusable = offered.some((panel) => panel.key === selected)
    ? selected
    : offered[0]?.key;

  return (
    <div
      ref={root}
      className={LAYOUT}
      data-recipe=""
      data-active={active}
      data-tabs={panels.length}
      data-desk-tabs={deskTabs}
    >
      {/* R-SCR-28. The strip and the panels it switches are ONE column. At
        ≤900 the column dissolves and they become siblings of the aside in
        the page's own stack; at ≥901 they are a `flex:1 1 0` item beside a
        `shrink-0` aside, and the aside cannot reach into it. */}
      <div data-recipe-column="" className={COLUMN}>
        <div
          className={cn(STRIP, STRIP_HIDDEN)}
          data-tab-strip=""
          role={asTabs ? 'tablist' : undefined}
          aria-label={asTabs ? 'Recipe' : undefined}
        >
          {panels.map((panel) => (
            <button
              key={panel.key}
              ref={(node) => {
                buttons.current.set(panel.key, node);
              }}
              type="button"
              role={asTabs ? 'tab' : undefined}
              id={`tab-${panel.key}`}
              aria-selected={asTabs ? selected === panel.key : undefined}
              aria-controls={`panel-${panel.key}`}
              tabIndex={panel.key === focusable ? 0 : -1}
              data-tab-button={panel.key}
              data-on={active === panel.key ? 'true' : 'false'}
              data-desk-on={deskActive === panel.key ? 'true' : 'false'}
              className={cn(
                TAB,
                TAB_GROUND,
                /* Not offered at ≥901: the aside is on screen at all
                   times, so a tab for it would switch the main column to a
                   duplicate of a list already beside it. Dropped rather
                   than disabled — a control that does nothing is worse
                   than one that is not there. */
                panel.key === 'ingredients' ? 'recipe:hidden' : undefined,
              )}
              onClick={() => setActive(panel.key)}
              onKeyDown={(event) => {
                const to =
                  event.key === 'ArrowRight'
                    ? 1
                    : event.key === 'ArrowLeft'
                      ? -1
                      : event.key === 'Home'
                        ? ('first' as const)
                        : event.key === 'End'
                          ? ('last' as const)
                          : null;
                if (to === null) return;
                event.preventDefault();
                move(panel.key, to);
              }}
            >
              {LABELS[panel.key]}
            </button>
          ))}
        </div>

        {/* Hidden, not unmounted (R-CMP-10): ticked checkboxes, the chosen
          ordering and the batch multiplier all survive a tab change. */}
        {panels
          .filter(
            (
              panel,
            ): panel is {
              key: Exclude<TabKey, 'ingredients'>;
              content: ReactNode;
            } => panel.key !== 'ingredients',
          )
          .map((panel) => (
            <div
              key={panel.key}
              id={`panel-${panel.key}`}
              data-tab={panel.key}
              role={asTabs ? 'tabpanel' : undefined}
              aria-labelledby={asTabs ? `tab-${panel.key}` : undefined}
              className={cn(PANEL, PANEL_SHOWN[panel.key])}
            >
              {panel.content}
            </div>
          ))}
      </div>

      {ingredients ? (
        <aside
          className={ASIDE}
          id="panel-ingredients"
          data-recipe-aside=""
          data-tab="ingredients"
          /* At ≥901 no tab controls this box and it is never hidden, so it
             is not a tabpanel — it is the `<aside>` element's own
             `complementary` landmark. HTML-AAM maps a scoped `<aside>` to
             that role only when it carries an accessible name, so the
             label is not optional: without it the landmark disappears at
             exactly the width where it is the reason the aside exists. */
          role={wide ? undefined : 'tabpanel'}
          aria-labelledby={wide ? undefined : 'tab-ingredients'}
          aria-label={wide ? 'Ingredients' : undefined}
        >
          {ingredients}
        </aside>
      ) : null}
    </div>
  );
}
