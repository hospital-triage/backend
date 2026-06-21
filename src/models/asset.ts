export type AssetKind = "oxygen" | "icu-bed" | "ventilator" | "monitor"

export interface Asset {
  id: string
  name: string
  kind: AssetKind
  unit: string
  total: number
  occupied: number
}
