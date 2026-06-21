import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import BetterSqlite3 from "better-sqlite3"
import type { Asset } from "./asset.js"
import type { LedgerEvent } from "./event.js"
import type { Patient } from "./patient.js"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const databaseDir = path.resolve(__dirname, "../../data")
const databaseFile = path.join(databaseDir, "triage.sqlite")

if (!fs.existsSync(databaseDir)) {
  fs.mkdirSync(databaseDir, { recursive: true })
}

const db = new BetterSqlite3(databaseFile)

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS assets (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      kind TEXT NOT NULL,
      unit TEXT NOT NULL,
      total INTEGER NOT NULL,
      occupied INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS patients (
      id TEXT PRIMARY KEY,
      alias TEXT NOT NULL,
      triage_level TEXT NOT NULL,
      status TEXT NOT NULL,
      allocated_asset_id TEXT,
      triaged_at INTEGER NOT NULL,
      allocated_at INTEGER,
      triaged_by TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ledger_events (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      timestamp INTEGER NOT NULL,
      tx_hash TEXT NOT NULL,
      ledger_seq INTEGER NOT NULL,
      detail TEXT NOT NULL,
      actor TEXT NOT NULL,
      patient_id TEXT NOT NULL,
      asset_type TEXT,
      triage_level TEXT
    );
  `)
}

export function seedAssets(assets: Asset[]) {
  const stmt = db.prepare(
    `INSERT OR REPLACE INTO assets (id, name, kind, unit, total, occupied) VALUES (?, ?, ?, ?, ?, ?);`,
  )
  const transaction = db.transaction((items: Asset[]) => {
    for (const asset of items) {
      stmt.run(asset.id, asset.name, asset.kind, asset.unit, asset.total, asset.occupied)
    }
  })
  transaction(assets)
}

export function saveLedgerEvent(event: LedgerEvent) {
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO ledger_events (id, type, timestamp, tx_hash, ledger_seq, detail, actor, patient_id, asset_type, triage_level) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
  )
  stmt.run(
    event.id,
    event.type,
    event.timestamp,
    event.txHash,
    event.ledgerSeq,
    event.detail,
    event.actor,
    event.patientId,
    event.assetType ?? null,
    event.triageLevel ?? null,
  )
}

export function upsertPatient(patient: Patient) {
  const stmt = db.prepare(
    `INSERT INTO patients (id, alias, triage_level, status, allocated_asset_id, triaged_at, allocated_at, triaged_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        alias = excluded.alias,
        triage_level = excluded.triage_level,
        status = excluded.status,
        allocated_asset_id = excluded.allocated_asset_id,
        triaged_at = excluded.triaged_at,
        allocated_at = excluded.allocated_at,
        triaged_by = excluded.triaged_by;`,
  )
  stmt.run(
    patient.id,
    patient.alias,
    patient.triageLevel,
    patient.status,
    patient.allocatedAssetId,
    patient.triagedAt,
    patient.allocatedAt,
    patient.triagedBy,
  )
}

export function adjustAssetOccupancy(assetId: string, delta: number) {
  const asset = getAsset(assetId)
  if (!asset) {
    return
  }
  const occupied = Math.max(0, Math.min(asset.total, asset.occupied + delta))
  const stmt = db.prepare(`UPDATE assets SET occupied = ? WHERE id = ?;`)
  stmt.run(occupied, assetId)
}

export function getAsset(assetId: string): Asset | null {
  const stmt = db.prepare(`SELECT id, name, kind, unit, total, occupied FROM assets WHERE id = ?;`)
  const row = stmt.get(assetId)
  return row ? (row as Asset) : null
}

export function getAssets(): Asset[] {
  const stmt = db.prepare(`SELECT id, name, kind, unit, total, occupied FROM assets ORDER BY name;`)
  return stmt.all() as Asset[]
}

export function getPatients(): Patient[] {
  const stmt = db.prepare(
    `SELECT id, alias, triage_level as triageLevel, status, allocated_asset_id as allocatedAssetId, triaged_at as triagedAt, allocated_at as allocatedAt, triaged_by as triagedBy FROM patients ORDER BY triaged_at DESC;`,
  )
  return stmt.all() as Patient[]
}

export function getAllEvents(): LedgerEvent[] {
  const stmt = db.prepare(
    `SELECT id, type, timestamp, tx_hash as txHash, ledger_seq as ledgerSeq, detail, actor, patient_id as patientId, asset_type as assetType, triage_level as triageLevel FROM ledger_events ORDER BY ledger_seq DESC;`,
  )
  return stmt.all() as LedgerEvent[]
}
