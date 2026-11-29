/* Types of the app's data, used by the JSDoc comments in the code and by editors (e.g. VS Code shows them on hover).
   The browser never loads this file. Checked with: npx -p typescript@6 tsc -p jsconfig.json (see README, "Tests"). */

/* ---------- the database (supabase/schema.sql) ---------- */
type Role = 'admin' | 'coach' | 'screen' | 'sync';
type TapType = 'start' | 'split' | 'lap' | 'finish' | 'void' | 'trial';

/** One row of the events log. Rows are only ever added: times and rankings are recomputed from them (core.js). */
interface TapEvent {
  id: string;
  session_id?: string;
  rider_id: string;
  type: TapType;
  /** moment of the tap, in milliseconds (server clock) */
  ts: number;
  /** 'void': the tap undone; 'finish': the run's start when it is an abandon (DNF); 'trial': the passage corrected */
  target?: string | null;
  /** 'trial' only: the passage */
  data?: TrialData | null;
  source?: 'webapp' | 'omr' | 'excel' | 'sensor';
}
/** A judged trial passage (events.data). */
interface TrialData {
  /** zone id and name */
  z: string; zn?: string;
  /** each gate: [points, 1 if cleared] */
  g: [number, number][];
  pen: number; max?: number;
  /** time limit and time taken, in ms */
  lim?: number; ms: number;
  /** why it ended early: 'pen' (too many penalties) or 'time' */
  over?: string | null;
  /** for a correction: the id of the original passage */
  o?: string;
}
interface Rider { id: string; name: string; grp: string; category?: string; gender?: '' | 'F' | 'M'; active?: boolean; }
interface Zone { id: string; name: string; gates: number[]; pen: number; time: number; }
interface Session {
  id: string; name: string;
  /** YYYY-MM-DD */
  date: string;
  archived: boolean; rider_ids: string[];
  kind?: 'course' | 'circuit' | 'trial' | null;
  trial?: { zones: Zone[] } | null;
  /** locked by an admin (competition): the database refuses every new tap */
  locked?: boolean;
  mode?: 'training' | 'competition';
  gpx?: any;
}
type ScreenView = 'general' | 'category' | 'last' | 'rotation' | 'message';
interface ScreenOptions { category?: string; rotate_s?: number; message?: string;
  /** turning the page on the screen: auto (default), none, right (clockwise) or left */
  turn?: 'auto' | 'none' | 'right' | 'left';
  /** colours of the screen: dark (default) or light, for a bright place */
  theme?: 'dark' | 'light';
  /** size of the results text in %, 100 when not set */
  text?: number;
}
/** One result screen (table screens), driven from Admin > Live. (Not "Screen": that name is the browser's window.screen.) */
interface ScreenRow { id: string; name: string; session_id: string | null; view: ScreenView; options: ScreenOptions; live: boolean; updated_at?: string;
  orientation?: 'landscape' | 'portrait';
  /** display layout used instead of view (table layouts) */
  layout_id?: string | null; }
/** What a zone of a layout shows. */
interface LayoutZone {
  type: 'ranking' | 'last' | 'message' | 'logo';
  /** '' = every category */
  category?: string;
  /** '' = both */
  gender?: '' | 'F' | 'M' | string;
  /** shown above the zone; for a published ranking, also the name of the table to show */
  title?: string;
  message?: string;
  /** colour of the title band, an id of CHRONO_CORE.bands (the club colour when not set) */
  band?: string;
}
/** A display layout (table layouts): rows of columns, sizes as relative weights. */
/** A column of a layout row: its zones from top to bottom (stack), or a single zone (layouts saved before 1.20). */
interface LayoutCol { w: number; stack?: { h: number; zone: LayoutZone }[]; zone?: LayoutZone; }
interface Layout {
  id: string | null; name: string;
  orientation: 'landscape' | 'portrait';
  kind: 'course' | 'circuit' | 'trial' | null;
  /** band: colour of every zone title (1.19; since 1.20 each zone has its own, zone.band);
      fit: false to keep the sizes as drawn (otherwise each zone gets the height its ranking needs) */
  grid: { rows: { h: number; cols: LayoutCol[] }[]; band?: string; fit?: boolean };
  updated_at?: string;
}
/** A ranking published by the competition PC (published_results.payload), or the file live.json in local mode. */
interface PublishedPayload {
  title?: string; updated?: number;
  screen?: ScreenOptions & { view?: ScreenView };
  tables: { name: string; columns: string[]; rows: (string | number)[][] }[];
  /** local mode only: a display layout */
  layout?: Layout;
}

/* ---------- computed by core.js ---------- */
interface Run {
  /** id of its start tap */
  id: string; riderId: string; start: number;
  splits: number[]; laps: number[];
  /** finish time, or null while running or after an abandon */
  end: number | null;
  /** time of the abandon */
  dnf?: number;
  /** ids of its taps */
  evs: string[];
}
interface TimedRow { r: string; n: number; best: number; avg: number; last: number; lastEnd: number; }
interface TrialPassage extends TrialData { id: string; orig: string; riderId: string; ts: number; pts: number; }
interface TrialRow { r: string; ps: TrialPassage[]; n: number; pts: number; pen: number; ms: number; }
interface ChronoCore {
  voidedOf(evs: TapEvent[]): Set<string>;
  runsOf(evs: TapEvent[]): { runs: Run[]; orph: Record<string, number> };
  timedRank(runs: Run[], ids?: string[]): TimedRow[];
  tpts(d: { g: [number, number][] }): number;
  trialsOf(evs: TapEvent[]): TrialPassage[];
  trialRank(evs: TapEvent[], ids: string[]): TrialRow[];
  fmt(ms: number | null | undefined, dec?: number): string;
  /** colours for the zone title bands of a result screen */
  bands: { id: string; dark: string; light: string }[];
}

/* ---------- the app's own data on the phone ---------- */
/** Everything the app keeps on the phone (js/base.js, db). */
interface Store {
  me: Me | null; riders: Rider[]; sessions: Session[];
  /** event log per session id */
  events: Record<string, TapEvent[]>;
  /** GPS tracks per session id */
  gpx: Record<string, any>;
  outbox: OutboxOp[];
  /** changes the server refused, kept for troubleshooting */
  failed: { op: OutboxOp; error: string }[];
  /** server clock minus phone clock, in ms */
  offset: number;
  coaches: { email: string; name: string; role: Role; user_id: string | null }[];
  /** circuit: stop tapped, lap or finish not chosen yet (per session, per rider) */
  pend: Record<string, Record<string, number>>;
  /** trial passages being judged on this phone (per session, per rider) */
  live: Record<string, Record<string, any>>;
  screens: ScreenRow[];
  layouts: Layout[];
}
/** A button in a toast message. */
interface ToastBtn { act: string; label: string; id?: string; cls?: string; }
/** A column of a table in the PDF export. */
interface PdfCol { label: string; w?: number; align?: 'left' | 'right' | 'center' | string; bold?: boolean; muted?: boolean; }
interface Me { id: string; email: string; name: string; role: Role; }
/** A change waiting to be sent: insert a row, update or delete one. */
interface OutboxOp { k: 'ins' | 'upd' | 'del'; t: string; row?: any; id?: string; patch?: any; }

/* ---------- values set by the other scripts (config.js, settings.js, lang/*.js, core.js) ---------- */
interface Window {
  CHRONO_CONFIG: { SUPABASE_URL: string; SUPABASE_KEY: string };
  CHRONO_SETTINGS: any;
  CHRONO_LANGS: Record<string, Record<string, any>>;
  CHRONO_VERSION: string;
  CHRONO_CORE: ChronoCore;
  /** supabase-js, loaded from the CDN */
  supabase: any;
  /** Leaflet (maps), loaded when the GPS tab opens */
  L: any;
  __chrono: any;
  __screen: any;
}
