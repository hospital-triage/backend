export type LedgerEventType = "TriageLogged" | "ResourceAllocated" | "ResourceReleased"

export type TriageLevel = "Stable" | "Urgent" | "Critical"

export interface LedgerEvent {
  id: string
  type: LedgerEventType
  timestamp: number
  txHash: string
  ledgerSeq: number
  detail: string
  actor: string
  patientId: string
  assetType?: string
  triageLevel?: TriageLevel
}

export interface DecodedSorobanEvent {
  type: LedgerEventType
  patientId: string
  actor: string
  assetType?: string
  triageLevel?: TriageLevel
  timestamp?: number
  txHash?: string
  ledgerSeq?: number
}
