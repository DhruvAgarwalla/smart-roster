import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { AuditEntry, Config, Roster, TableName } from "../types";
import { inIdOrder } from "../engine/demand";
import { sampleConfig, sampleRosters } from "../seed";

/*
 * One small storage interface with two versions: Supabase Postgres when its keys are set, otherwise a local file.
 * The rest of the app does not know which one is in use.
 */
export const CONFIG_TABLES: TableName[] = ["settings", "pods", "processes", "shifts", "employees", "brands", "brandProcesses", "coverageOverrides", "assignments", "holidays", "leaves", "compOffs"];
type AnyTable = TableName | "rosters" | "auditLog";
type Row = { id: string };

interface Store {
  kind: "supabase" | "local";
  list<T extends Row>(table: AnyTable, columns?: string[]): Promise<T[]>;
  get<T extends Row>(table: AnyTable, id: string): Promise<T | null>;
  upsert(table: AnyTable, rows: Row[]): Promise<void>;
  remove(table: AnyTable, ids: string[] | "all"): Promise<void>;
  /** Saves a roster only if nobody else saved it since it was read. */
  saveRoster(r: Roster, expectedRev: number | null): Promise<boolean>;
}

const snake = (s: string) => s.replace(/[A-Z]/g, (c) => "_" + c.toLowerCase());
const camel = (s: string) => s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
const mapKeys = (o: object, f: (s: string) => string) => Object.fromEntries(Object.entries(o).map(([k, v]) => [f(k), v]));

function supabaseStore(db: SupabaseClient): Store {
  const check = (error: { message: string } | null) => { if (error) throw new Error(`Database: ${error.message}`); };
  return {
    kind: "supabase",
    async list<T extends Row>(table: AnyTable, columns?: string[]) {
      const out: T[] = [];
      // Supabase returns at most 1,000 rows per request
      for (let from = 0; ; from += 1000) {
        const { data, error } = await db.from(snake(table)).select(columns ? columns.map(snake).join(",") : "*").order("id").range(from, from + 999);
        check(error);
        const rows = (data ?? []) as unknown as object[];
        out.push(...rows.map((r) => mapKeys(r, camel) as T));
        if (rows.length < 1000) return out;
      }
    },
    async get<T extends Row>(table: AnyTable, id: string) {
      const { data, error } = await db.from(snake(table)).select("*").eq("id", id).maybeSingle(); check(error);
      return data ? (mapKeys(data, camel) as T) : null;
    },
    async upsert(table, rows) { if (rows.length) check((await db.from(snake(table)).upsert(rows.map((r) => mapKeys(r, snake)))).error); },
    async remove(table, ids) { const q = db.from(snake(table)).delete(); check((await (ids === "all" ? q.neq("id", "") : q.in("id", ids))).error); },
    async saveRoster(r, expectedRev) {
      if (expectedRev === null) { check((await db.from("rosters").insert(mapKeys(r, snake))).error); return true; }
      const { data, error } = await db.from("rosters").update(mapKeys(r, snake)).eq("id", r.id).eq("rev", expectedRev).select("id"); check(error);
      return !!data?.length;
    },
  };
}

type FileData = Record<string, Row[]>;
function localStore(): Store {
  const file = path.join(process.env.VERCEL ? "/tmp" : path.join(process.cwd(), ".data"), "db.json");
  const g = globalThis as unknown as { rosterQueue?: Promise<unknown> };
  const load = async (): Promise<FileData> => { try { return JSON.parse(await fs.readFile(file, "utf8")); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return {}; throw e; } };
  // Writes run one at a time so two requests cannot overwrite each other
  const write = <T>(fn: (d: FileData) => T): Promise<T> => {
    const job = (g.rosterQueue ?? Promise.resolve()).catch(() => {}).then(async () => {
      const d = await load(), out = fn(d);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file + ".tmp", JSON.stringify(d)); await fs.rename(file + ".tmp", file);
      return out;
    });
    g.rosterQueue = job; return job;
  };
  return {
    kind: "local",
    async list<T extends Row>(table: AnyTable) { return ((await load())[table] ?? []) as T[]; },
    async get<T extends Row>(table: AnyTable, id: string) { return ((await load())[table] ?? []).find((r) => r.id === id) as T | undefined ?? null; },
    upsert: (table, rows) => write((d) => { const m = new Map((d[table] ?? []).map((r) => [r.id, r])); rows.forEach((r) => m.set(r.id, r)); d[table] = [...m.values()]; }),
    remove: (table, ids) => write((d) => { d[table] = ids === "all" ? [] : (d[table] ?? []).filter((r) => !ids.includes(r.id)); }),
    saveRoster: (r, expectedRev) => write((d) => {
      const list = (d.rosters ?? []) as Roster[], old = list.find((x) => x.id === r.id);
      if (expectedRev === null ? old : old?.rev !== expectedRev) return false;
      d.rosters = [...list.filter((x) => x.id !== r.id), r]; return true;
    }),
  };
}

let cached: Store | null = null;
export function store(): Store {
  if (cached) return cached;
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return (cached = url && key ? supabaseStore(createClient(url, key, { auth: { persistSession: false } })) : localStore());
}

export async function readConfig(): Promise<Config> {
  const lists = await Promise.all(CONFIG_TABLES.map((t) => store().list(t)));
  return inIdOrder(Object.fromEntries(CONFIG_TABLES.map((t, i) => [t, lists[i]])) as unknown as Config);
}

export async function resetSample() {
  const s = store(), cfg = sampleConfig(), rosters = sampleRosters(cfg);
  for (const t of ["rosters", "auditLog", ...[...CONFIG_TABLES].reverse()] as AnyTable[]) await s.remove(t, "all");
  for (const t of CONFIG_TABLES) await s.upsert(t, cfg[t]);
  await s.upsert("rosters", rosters);
}
export async function ensureSeeded() { if (!(await store().list("settings")).length) await resetSample(); }

export async function audit(actor: string, action: string, detail: string) {
  const at = new Date().toISOString();
  const entry: AuditEntry = { id: `${at}-${Math.random().toString(36).slice(2, 7)}`, at, actor, action, detail };
  await store().upsert("auditLog", [entry]);
}
