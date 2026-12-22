/**
 * The seal: twelve months engraved as one rosette, the finance print (journey plan, section 3.1).
 *
 * Read it like a clock. Twelve slots run clockwise from the top, one petal each; a petal's length
 * is what its month spent. Outside the petals a woven band swells where a month kept money and
 * dips, in copper, where it spent more than came in. A slot with no month is left blank, so a
 * year shows filling in.
 *
 * Pure and deterministic: the same slots and options give the same SVG text in the browser, in
 * both storage modes, and in a Worker. No DOM, no clock, no randomness, no text, no fonts.
 *
 * It never sees an amount. Each month arrives as two whole numbers (`sealShares`, shares.ts):
 * `spent`, 0 to 100, its spending as a share of the heaviest month on the same seal, and `kept`,
 * -100 to 100, what it kept as a share of the most any month on the seal kept or overspent.
 * Anything else throws, so an amount wired in by mistake fails a test instead of drawing a petal
 * off the plate.
 */

/** Bumped when the drawing changes in a way a stored print would show (journey plan M3). */
export const SEAL_VERSION = 1;

/** A seal has twelve slots, one per month, clockwise from the top. */
export const SEAL_SLOTS = 12;

/** One month on a seal, as shares of the seal's own scale. */
export interface SealMonth {
  /** What the month spent: 0 to 100, a share of the heaviest month on the seal. */
  spent: number;
  /** What it kept: -100 to 100, a share of the most any month on the seal kept or overspent. */
  kept: number;
}

/** A slot holds a month, or null for one not tracked yet. */
export type SealSlot = SealMonth | null;

/**
 * Colours. A literal colour suits an image (a saved print, the mail); a `var(--token)` suits the
 * app, where the theme sets it. `ground` null draws no background.
 */
export interface SealPalette {
  ground: string | null;
  /** The disc in the middle, drawn over the petals' roots: the ground's colour. */
  hub: string;
  /** Petals, hour marks and the hub's rim. */
  ink: string;
  /** The woven band. */
  band: string;
  /** The border's rules and the fine ring. */
  rule: string;
  /** The band over a month that spent more than came in. */
  copper: string;
}

/** The print on its paper, as the mail and a saved image show it. */
export const PAPER: SealPalette = {
  ground: '#f5f2ea',
  hub: '#f5f2ea',
  ink: '#1d3170',
  band: '#3b6fe0',
  rule: '#8d9bc4',
  copper: '#c46a2c',
};

/** The plate in the app: the theme's tokens (orbit-dark.css, dawn-light.css). */
export const THEME: SealPalette = {
  ground: null,
  hub: 'var(--seal-hub)',
  ink: 'var(--seal-ink)',
  band: 'var(--seal-band)',
  rule: 'var(--seal-rule)',
  copper: 'var(--seal-copper)',
};

/**
 * How finely it is drawn, for the size it is shown at. Lines stay at least about one CSS pixel
 * wide and a few apart, so a small seal reads as engraving rather than grey moire.
 *
 * - `print`: 900 px and up (a saved image, the mail at 1200 px).
 * - `plate`: 340 to 480 px on a sharp screen (Progress), drawn in curves rather than short lines,
 *   so as many lines as a print weigh a tenth of one.
 * - `screen`: about 240 to 480 px.
 * - `thumb`: under 160 px (a first print not yet started).
 */
export type SealDetail = 'print' | 'plate' | 'screen' | 'thumb';

interface Grain {
  /** Points per full turn of the band. */
  turn: number;
  /** Lines in each of the band's two crossing families. */
  lines: number;
  /** Waves per turn. */
  waves: number;
  /** Nested lines per petal, the outline included. */
  petalLines: number;
  /** Points along one petal line. */
  petalPoints: number;
  /** Units per line width: the 1200-unit plate's strokes are multiplied by this. */
  weight: number;
  /** The border's fine waves and the ring between band and petals. */
  ornament: boolean;
  /** Decimals kept in coordinates. */
  places: number;
  /** Curves instead of short straight lines: how many to one wave, and to one petal line. */
  curves?: { wave: number; petal: number };
  /** The petals' outline and fill, and the lines inside them, where they are not the print's. */
  petal?: { edge: number; fill: number; line: number; ink: number };
}

const GRAIN: Record<SealDetail, Grain> = {
  print: {
    turn: 2160,
    lines: 7,
    waves: 36,
    petalLines: 4,
    petalPoints: 160,
    weight: 1,
    ornament: true,
    places: 1,
  },
  plate: {
    turn: 1440,
    lines: 5,
    waves: 36,
    petalLines: 5,
    petalPoints: 96,
    weight: 1.45,
    ornament: true,
    places: 1,
    curves: { wave: 4, petal: 6 },
    petal: { edge: 1.7, fill: 0.05, line: 0.75, ink: 0.6 },
  },
  screen: {
    turn: 1080,
    lines: 4,
    waves: 36,
    petalLines: 3,
    petalPoints: 64,
    weight: 2.4,
    ornament: true,
    places: 0,
  },
  thumb: {
    turn: 432,
    lines: 2,
    waves: 18,
    petalLines: 1,
    petalPoints: 32,
    weight: 7,
    ornament: false,
    places: 0,
  },
};

const PRINT_PETAL = { edge: 2.4, fill: 0.08, line: 1, ink: 0.7 };

export interface SealOptions {
  palette: SealPalette;
  detail?: SealDetail;
  /**
   * Marks each petal and each month of the band with its slot (`data-slot`, `--i`) so CSS can
   * engrave them in turn; the ones before this slot are marked as already drawn. The hour marks
   * get a class and their place too. Leave it out for an image.
   */
  engraveFrom?: number;
}

const TAU = Math.PI * 2;
const C = 600;

function checkShare(value: unknown, low: number, name: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < low || value > 100) {
    throw new RangeError(`A seal month's ${name} is a whole number from ${low} to 100.`);
  }
  return value;
}

/** The slots, checked: twelve, each null or two whole-number shares in range. */
export function checkSlots(slots: readonly unknown[]): SealSlot[] {
  if (!Array.isArray(slots) || slots.length !== SEAL_SLOTS) {
    throw new RangeError('A seal has twelve slots.');
  }
  return slots.map((slot) => {
    if (slot === null) return null;
    const month = slot as Partial<SealMonth>;
    return {
      spent: checkShare(month.spent, 0, 'spent'),
      kept: checkShare(month.kept, -100, 'kept'),
    };
  });
}

/** The angle at the start of slot `m`; the year starts at twelve o'clock and runs clockwise. */
const slotStart = (m: number): number => -Math.PI / 2 + (m / SEAL_SLOTS) * TAU;

/**
 * Slot `m`'s whole 30-degree sector on the 1200-unit plate, as a path from radius `inner` to
 * `outer`: by default from the hub's rim to the border's outer rule. The app lays these over a
 * seal as the months' tap targets, far wider than a petal's lines.
 */
export function sealSector(m: number, inner = 62, outer = 568): string {
  const pt = (r: number, a: number): string =>
    `${Math.round((C + r * Math.cos(a)) * 10) / 10} ${Math.round((C + r * Math.sin(a)) * 10) / 10}`;
  const a0 = slotStart(m);
  const a1 = slotStart(m + 1);
  return `M${pt(inner, a0)}L${pt(outer, a0)}A${outer} ${outer} 0 0 1 ${pt(outer, a1)}L${pt(inner, a1)}A${inner} ${inner} 0 0 0 ${pt(inner, a0)}Z`;
}

/** How far to each side the slope of a line is read. */
const NEAR = 1e-3;

/**
 * A line through `at(0)` to `at(1)` in `parts` cubic curves, each leaving the way the one before it
 * came in. The slopes are the line's own, so four curves to a wave stay within a unit of it.
 */
function curveThrough(
  at: (t: number) => readonly [number, number],
  parts: number,
  close: boolean,
  scale: number
): string {
  const whole = (v: number): number => Math.round(v * scale);
  const third = 1 / (parts * 3);
  /** How far the line runs in a third of a part, at `t`: where a curve's handle goes. */
  const handle = (t: number): readonly [number, number] => {
    const from = close ? t - NEAR : Math.max(0, t - NEAR);
    const to = close ? t + NEAR : Math.min(1, t + NEAR);
    const [a, b] = [at(from), at(to)];
    return [((b[0] - a[0]) / (to - from)) * third, ((b[1] - a[1]) / (to - from)) * third];
  };
  const start = at(0);
  let [x, y] = [whole(start[0]), whole(start[1])];
  let d = `M${x / scale} ${y / scale}`;
  /** Numbers as short as a path takes them: no 0 before a point, no space before a minus. */
  const write = (values: number[]): string => {
    let text = '';
    for (const v of values) {
      const abs = Math.abs(v / scale);
      const said = abs > 0 && abs < 1 ? String(abs).slice(1) : String(abs);
      text += v < 0 ? `-${said}` : text === '' ? said : ` ${said}`;
    }
    return text;
  };
  for (let i = 1; i <= parts; i++) {
    const t = i / parts;
    const [px, py] = at(t);
    const [nx, ny] = [whole(px), whole(py)];
    const [hx, hy] = handle(t);
    const back = [whole(px - hx) - x, whole(py - hy) - y];
    const values = [...back, nx - x, ny - y];
    if (i === 1) {
      const [ox, oy] = handle(0);
      const out = [whole(start[0] + ox) - x, whole(start[1] + oy) - y];
      d += `c${write([...out, ...values])}s`;
    } else {
      d += (i > 2 && values[0] >= 0 ? ' ' : '') + write(values);
    }
    [x, y] = [nx, ny];
  }
  return d.replace(/s$/, '') + (close ? 'Z' : '');
}

/** The border's waves and the fine ring, which are the same on every seal: drawn once a detail. */
const ornaments = new Map<string, string>();

function ornament(key: string, draw: () => string): string {
  const known = ornaments.get(key) ?? draw();
  ornaments.set(key, known);
  return known;
}

export function drawSeal(input: readonly SealSlot[], options: SealOptions): string {
  const slots = checkSlots(input);
  const detail = options.detail ?? 'print';
  const g = GRAIN[detail];
  const p = options.palette;
  const engrave = options.engraveFrom;
  const scale = 10 ** g.places;
  const n = (v: number): string => String(Math.round(v * scale) / scale);
  const xy = (r: number, a: number): string =>
    `${n(C + r * Math.cos(a))} ${n(C + r * Math.sin(a))}`;
  const line = (pts: string[], close: boolean): string => `M${pts.join('L')}${close ? 'Z' : ''}`;
  /**
   * One line of the drawing: `r` at every angle from `a0` to `a1`, in `points` short lines, or in
   * curves where the detail draws them.
   */
  const trace = (
    r: (a: number) => number,
    a0: number,
    a1: number,
    points: number,
    close: boolean,
    waves: number
  ): string => {
    if (g.curves) {
      const at = (t: number): [number, number] => {
        const a = a0 + t * (a1 - a0);
        return [C + r(a) * Math.cos(a), C + r(a) * Math.sin(a)];
      };
      return curveThrough(at, Math.round(waves * g.curves.wave), close, scale);
    }
    const pts: string[] = [];
    const last = close ? points - 1 : points;
    for (let j = 0; j <= last; j++) {
      const a = a0 + (j / points) * (a1 - a0);
      pts.push(xy(r(a), a));
    }
    return line(pts, close);
  };
  const w = (units: number): string => String(Math.round(units * g.weight * 100) / 100);
  const paint = (prop: string, value: string): string => `${prop}:${value}`;
  /**
   * A group's style and, when the seal is to be engraved, its slot: `--i` counts the slots still
   * to engrave, and the ones before `engraveFrom` are marked as drawn already.
   */
  const group = (style: string, slot: number): string =>
    engrave === undefined
      ? ` style="${style}"`
      : ` style="${style};--i:${Math.max(0, slot - engrave)}" data-slot="${slot}"${slot < engrave ? ' data-drawn="true"' : ''}`;

  let out = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 1200" data-seal="${SEAL_VERSION}">`;
  if (p.ground !== null)
    out += `<rect width="1200" height="1200" style="${paint('fill', p.ground)}"/>`;

  // The border: two rules, and in finer prints a wave between them; the same on every seal.
  out += `<g fill="none" style="${paint('stroke', p.rule)}" stroke-width="${w(1)}"><circle cx="${C}" cy="${C}" r="568"/><circle cx="${C}" cy="${C}" r="546"/>`;
  if (g.ornament) {
    const waves = g.weight > 1 ? 1 : 2;
    for (let k = 0; k < waves; k++) {
      const freq = g.weight > 1 ? 72 : 144;
      const wave = (a: number): number => 557 + 6 * Math.sin((k ? -1 : 1) * freq * a);
      const d = ornament(`${detail} border ${k}`, () => trace(wave, 0, TAU, g.turn, true, freq));
      out += `<path d="${d}" stroke-width="${w(0.6)}"/>`;
    }
  }
  out += '</g>';

  // Twelve hour marks on the inner rule, where each month starts. Marked in turn when the seal is
  // to be engraved, so an empty plate can engrave its marks.
  const hours = engrave === undefined ? '' : ' class="seal-hours"';
  out += `<g${hours} style="${paint('stroke', p.ink)}" stroke-width="${w(1.4)}">`;
  for (let m = 0; m < SEAL_SLOTS; m++) {
    const a = slotStart(m);
    const turn = engrave === undefined ? '' : ` style="--i:${m}"`;
    out += `<path d="M${xy(530, a)}L${xy(546, a)}"${turn}/>`;
  }
  out += '</g>';

  // The woven band: two families of waves crossing, the lattice of a guilloche, month by month.
  const kept = slots.map((s) => (s === null ? 0 : s.kept / 100));
  const keptAt = (a: number): number => {
    // Eased between month centres so the band's swells stay round.
    let u = (((a + Math.PI / 2) / TAU) * SEAL_SLOTS - 0.5) % SEAL_SLOTS;
    if (u < 0) u += SEAL_SLOTS;
    const i = Math.floor(u) % SEAL_SLOTS;
    const f = u - Math.floor(u);
    const s = (1 - Math.cos(Math.PI * f)) / 2;
    return kept[i] + (kept[(i + 1) % SEAL_SLOTS] - kept[i]) * s;
  };
  const perMonth = g.turn / SEAL_SLOTS;
  for (let m = 0; m < SEAL_SLOTS; m++) {
    const month = slots[m];
    if (month === null) continue;
    const red = month.kept < 0;
    out += `<g class="seal-band" fill="none" stroke-width="${w(red ? 1.5 : 1.3)}"${group(paint('stroke', red ? p.copper : p.band), m)}>`;
    const strands: string[] = [];
    for (const sign of [1, -1]) {
      for (let i = 0; i < g.lines; i++) {
        const phase = (TAU * i) / g.lines + (sign < 0 ? Math.PI / g.lines : 0);
        const strand = (a: number): number =>
          420 + 46 * keptAt(a) + 52 * Math.sin(sign * g.waves * a + phase);
        const from = slotStart(m);
        strands.push(
          trace(strand, from, from + TAU / SEAL_SLOTS, perMonth, false, g.waves / SEAL_SLOTS)
        );
      }
    }
    // One colour and one width, so on a page that draws in curves a month's strands are one path:
    // a tenth of the elements, for the same lines.
    const paths = g.curves ? [strands.join('')] : strands;
    out += `${paths.map((d) => `<path d="${d}"/>`).join('')}</g>`;
  }

  // A fine ring between band and petals.
  if (g.ornament) {
    out += `<g fill="none" style="${paint('stroke', p.rule)}" stroke-width="${w(0.7)}">`;
    for (const sign of g.weight > 1 ? [1] : [1, -1]) {
      const freq = g.weight > 1 ? 48 : 96;
      const ring = (a: number): number => 318 + 5 * Math.sin(sign * freq * a);
      const d = ornament(`${detail} ring ${sign}`, () => trace(ring, 0, TAU, g.turn, true, freq));
      out += `<path d="${d}"/>`;
    }
    out += '</g>';
  }

  // Petals: one per month, as long as the month's spending, engraved as nested lines. Length runs
  // in proportion from the hub's edge, so a petal twice as long is a month that spent twice as
  // much; a month that spent nothing keeps a stub, so it never reads as a slot left blank.
  for (let m = 0; m < SEAL_SLOTS; m++) {
    const month = slots[m];
    if (month === null) continue;
    const reach = Math.max(18, 270 * (month.spent / 100));
    const centre = slotStart(m) + Math.PI / SEAL_SLOTS;
    out += `<g class="seal-petal"${group(paint('stroke', p.ink), m)}>`;
    const { edge, fill, line: inner, ink } = g.petal ?? PRINT_PETAL;
    const lines: string[] = [];
    for (let q = 0; q < g.petalLines; q++) {
      const width = 0.21 - q * (g.petalLines > 1 ? 0.18 / g.petalLines : 0);
      const inset = q * (reach / (g.petalLines * 4.8));
      // From one root over the tip to the other: `u` runs from -1 to 1. At a root the cosine can
      // come out a hair under 0, which has no power of 0.9.
      const point = (u: number): readonly [number, number] => {
        const r = 72 + (reach - inset) * Math.max(0, Math.cos((u * Math.PI) / 2)) ** 0.9;
        const a = centre + u * width;
        return [r, a];
      };
      const outline = q === 0;
      let d: string;
      if (g.curves) {
        const at = (t: number): [number, number] => {
          const [r, a] = point(t * 2 - 1);
          return [C + r * Math.cos(a), C + r * Math.sin(a)];
        };
        d = curveThrough(at, g.curves.petal, false, scale) + (outline ? 'Z' : '');
      } else {
        const pts: string[] = [];
        for (let j = 0; j <= g.petalPoints; j++)
          pts.push(xy(...point((j / g.petalPoints) * 2 - 1)));
        d = line(pts, outline);
      }
      lines.push(d);
    }
    // The lines inside the outline are one path too, unless each is engraved along its own length.
    const together = g.curves !== undefined && engrave === undefined && lines.length > 1;
    const paths = together ? [lines[0], lines.slice(1).join('')] : lines;
    paths.forEach((d, q) => {
      const outline = q === 0;
      out += `<path d="${d}"${engrave === undefined ? '' : ' pathLength="1"'} style="${paint('fill', outline ? p.ink : 'none')}" fill-opacity="${outline ? fill : 0}" stroke-width="${w(outline ? edge : inner)}" stroke-opacity="${outline ? 1 : ink}"/>`;
    });
    out += '</g>';
  }

  out += `<circle cx="${C}" cy="${C}" r="62" style="${paint('fill', p.hub)};${paint('stroke', p.ink)}" stroke-width="${w(1.4)}"/>`;
  if (g.ornament) {
    out += `<circle cx="${C}" cy="${C}" r="54" fill="none" style="${paint('stroke', p.rule)}" stroke-width="${w(0.8)}"/>`;
  }
  return `${out}</svg>`;
}
