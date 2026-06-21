export type PatientStatus = "Waiting" | "Allocated"

export interface Patient {
  id: string
  alias: string
  triageLevel: "Stable" | "Urgent" | "Critical"
  status: PatientStatus
  allocatedAssetId: string | null
  triagedAt: number
  allocatedAt: number | null
  triagedBy: string
}
