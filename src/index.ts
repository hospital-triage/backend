import express from "express"
import http from "http"
import cors from "cors"
import { WebSocketServer } from "ws"
import {
  initDatabase,
  seedAssets,
  getAssets,
  getPatients,
  getAllEvents,
} from "./models/database.js"
import { processSorobanEvent } from "./services/eventParser.js"

const app = express()
const server = http.createServer(app)
const wss = new WebSocketServer({ server, path: "/ws" })
const clients = new Set<any>()

app.use(cors())
app.use(express.json())

wss.on("connection", (socket) => {
  socket.send(JSON.stringify({ type: "connection", detail: "Realtime event feed established" }))
  socket.on("close", () => {
    clients.delete(socket as any)
  })
  clients.add(socket as any)
})

function broadcast(event: unknown) {
  const payload = JSON.stringify(event)
  for (const client of clients) {
    if ((client as any).readyState === 1) {
      (client as any).send(payload)
    }
  }
}

app.get("/health", (_req, res) => {
  res.json({ status: "ok" })
})

app.get("/state", (_req, res) => {
  res.json({ assets: getAssets(), patients: getPatients(), ledger: getAllEvents() })
})

app.post("/events", async (req, res) => {
  const payload = req.body
  if (!payload?.xdr || !payload?.txHash || payload?.ledgerSeq == null) {
    return res.status(400).json({ error: "Expected body with xdr, txHash, and ledgerSeq" })
  }

  const event = await processSorobanEvent({
    xdr: payload.xdr,
    txHash: payload.txHash,
    ledgerSeq: Number(payload.ledgerSeq),
  })

  if (!event) {
    return res.status(422).json({ error: "Unable to decode Soroban event payload" })
  }

  broadcast({ type: "newEvent", payload: event })
  res.status(201).json(event)
})

const port = Number(process.env.PORT ?? 4000)
initDatabase()
seedAssets([
  { id: "oxygen", name: "Oxygen Cylinders", kind: "oxygen", unit: "cylinders", total: 10, occupied: 0 },
  { id: "icu-bed", name: "ICU Beds", kind: "icu-bed", unit: "beds", total: 5, occupied: 0 },
  { id: "ventilator", name: "Ventilators", kind: "ventilator", unit: "units", total: 6, occupied: 0 },
  { id: "monitor", name: "Vital Monitors", kind: "monitor", unit: "monitors", total: 12, occupied: 0 },
])

server.listen(port, () => {
  // eslint-disable-next-line no-console
  console.log(`Backend started on http://localhost:${port}`)
})
