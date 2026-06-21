import { xdr } from "@stellar/stellar-sdk"
import type { LedgerEvent, DecodedSorobanEvent, LedgerEventType, TriageLevel } from "../models/event.js"
import { saveLedgerEvent, upsertPatient, adjustAssetOccupancy } from "../models/database.js"
import type { Patient } from "../models/patient.js"

const KNOWN_EVENT_TYPES = ["TriageLogged", "ResourceAllocated", "ResourceReleased"] as const

type KnownEventType = (typeof KNOWN_EVENT_TYPES)[number]

function getTextValue(value: unknown): string {
  return value === null || value === undefined ? "" : String(value)
}

function normalizeAssetKind(raw: string): string {
  const normalized = raw.toLowerCase()
  if (normalized.includes("oxygen") || normalized.includes("o2")) return "oxygen"
  if (normalized.includes("icu")) return "icu-bed"
  if (normalized.includes("vent")) return "ventilator"
  if (normalized.includes("monitor")) return "monitor"
  return normalized.replace(/[^a-z0-9-]/g, "")
}

function symbolToString(symbol: any): string {
  try {
    return symbol.toString()
  } catch {
    return ""
  }
}

function scValToJson(scVal: any): unknown {
  const type = scVal.switch()
  switch (type) {
    case xdr.ScValType.scvSymbol:
      return symbolToString(scVal.sym())
    case xdr.ScValType.scvString:
      return scVal.str().toString()
    case xdr.ScValType.scvU32:
      return scVal.u32()
    case xdr.ScValType.scvI64:
      return Number(scVal.i64())
    case xdr.ScValType.scvU64:
      return Number(scVal.u64())
    case xdr.ScValType.scvAddress:
      return scVal.address().accountId().toString()
    case xdr.ScValType.scvMap: {
      const entries = scVal.map()
      return entries.reduce((acc: Record<string, unknown>, entry: any) => {
        const key = symbolToString(entry.key().sym())
        acc[key] = scValToJson(entry.value())
        return acc
      }, {})
    }
    case xdr.ScValType.scvVec:
      return scVal.vec().map((item: any) => scValToJson(item))
    default:
      return null
  }
}

export function decodeSorobanEventXdr(payload: string): DecodedSorobanEvent | null {
  try {
    const buffer = Buffer.from(payload, "base64")
    const event = xdr.SorobanEvent.fromXDR(buffer)
    const topics = event.body().topic().map((topic: any) => symbolToString(topic))
    const topic = topics[0] as string
    if (!KNOWN_EVENT_TYPES.includes(topic as KnownEventType)) {
      return null
    }

    const value = scValToJson(event.body().value()) as Record<string, unknown>
    const parsed: DecodedSorobanEvent = {
      type: topic as LedgerEventType,
      patientId: getTextValue(value.patient_id ?? value.patientId),
      actor: getTextValue(value.clinician ?? value.admin ?? value.actor),
      assetType: getTextValue(value.asset_type ?? value.assetType),
      triageLevel: (getTextValue(value.level) || undefined) as TriageLevel | undefined,
      timestamp: Number(value.triaged_at ?? value.allocated_at ?? value.released_at ?? Date.now()),
    }
    return parsed
  } catch (error) {
    return null
  }
}

function buildEventDetail(parsed: DecodedSorobanEvent): string {
  if (parsed.type === "TriageLogged") {
    return `${parsed.patientId} logged as ${parsed.triageLevel ?? "Unknown"}`
  }
  if (parsed.type === "ResourceAllocated") {
    return `${parsed.assetType ?? "resource"} locked to ${parsed.patientId}`
  }
  return `${parsed.assetType ?? "resource"} released from ${parsed.patientId}`
}

function buildLedgerEvent(parsed: DecodedSorobanEvent, txHash: string, ledgerSeq: number): LedgerEvent {
  return {
    id: `${parsed.type}-${txHash}-${ledgerSeq}`,
    type: parsed.type,
    timestamp: parsed.timestamp ?? Date.now(),
    txHash,
    ledgerSeq,
    detail: buildEventDetail(parsed),
    actor: parsed.actor,
    patientId: parsed.patientId,
    assetType: parsed.assetType ? normalizeAssetKind(parsed.assetType) : undefined,
    triageLevel: parsed.triageLevel,
  }
}

function buildPatientFromEvent(event: LedgerEvent): Patient {
  return {
    id: event.patientId,
    alias: event.patientId,
    triageLevel: event.triageLevel ?? "Stable",
    status: event.type === "ResourceAllocated" ? "Allocated" : "Waiting",
    allocatedAssetId: event.type === "ResourceAllocated" ? event.assetType ?? null : null,
    triagedAt: event.timestamp,
    allocatedAt: event.type === "ResourceAllocated" ? event.timestamp : null,
    triagedBy: event.actor,
  }
}

export async function processSorobanEvent(payload: {
  xdr: string
  txHash: string
  ledgerSeq: number
}): Promise<LedgerEvent | null> {
  const decoded = decodeSorobanEventXdr(payload.xdr)
  if (!decoded) {
    return null
  }

  const event = buildLedgerEvent(decoded, payload.txHash, payload.ledgerSeq)
  saveLedgerEvent(event)

  if (event.type === "TriageLogged") {
    upsertPatient(buildPatientFromEvent(event))
  }

  if (event.type === "ResourceAllocated") {
    adjustAssetOccupancy(event.assetType ?? "", 1)
    upsertPatient(buildPatientFromEvent(event))
  }

  if (event.type === "ResourceReleased") {
    adjustAssetOccupancy(event.assetType ?? "", -1)
    upsertPatient(buildPatientFromEvent(event))
  }

  return event
}
