// backend/src/server.js
import express from 'express'
import http from 'http'
import cors from 'cors'
import { Server } from 'socket.io'
import { v4 as uuid } from 'uuid'
import Delta from 'quill-delta' // <= npm i quill-delta

const app = express()
const server = http.createServer(app)
const io = new Server(server, { cors: { origin: '*', credentials: true }})
app.use(cors({ origin: '*', credentials: true }))
app.use(express.json())

// In-memory stores
const docs = new Map()      // id -> { title, delta, version, updatedAt }
const revs = new Map()      // id -> [{version, snapshot, author, createdAt}]
const comms = new Map()     // id -> [{ id, threadId, anchor, text, author, resolved, createdAt }]
const pres = new Map()      // id -> Map(socketId -> presence)

const now = () => new Date().toISOString()
const empty = { ops: [] }

// ---- Health
app.get('/api/health', (_,res)=>res.json({ok:true}))

// ---- Docs list / search
app.get('/api/docs', (_,res)=>{
  const list = [...docs].map(([id,d]) => ({ id, title:d.title, updatedAt:d.updatedAt }))
  list.sort((a,b)=> new Date(b.updatedAt)-new Date(a.updatedAt))
  res.json(list)
})
app.get('/api/docs/search', (req,res)=>{
  const q = (req.query.q||'').toLowerCase()
  res.json([...docs].filter(([_,d])=>d.title.toLowerCase().includes(q))
    .map(([id,d])=>({ id, title:d.title, updatedAt:d.updatedAt })))
})

// ---- Create / Read / Update (rename) / Delete
app.post('/api/docs', (req,res)=>{
  const id = uuid().slice(0,12)
  const title = req.body?.title || 'Untitled document'
  docs.set(id, { title, delta: empty, version:0, updatedAt: now() })
  revs.set(id, [{ version:0, snapshot: empty, author:null, createdAt: now() }])
  comms.set(id, [])
  res.status(201).json({ id, title })
})
app.get('/api/docs/:id', (req,res)=>{
  const d = docs.get(req.params.id)
  if (!d) return res.status(404).json({message:'Not found'})
  res.json({ id:req.params.id, title:d.title, version:d.version, updatedAt:d.updatedAt })
})
app.patch('/api/docs/:id', (req,res)=>{
  const d = docs.get(req.params.id)
  if (!d) return res.status(404).json({message:'Not found'})
  if (typeof req.body?.title === 'string') d.title = req.body.title
  d.updatedAt = now()
  res.json({ ok:true })
})
app.delete('/api/docs/:id', (req,res)=>{
  const id = req.params.id
  if (!docs.has(id)) return res.status(404).json({message:'Not found'})
  docs.delete(id); revs.delete(id); comms.delete(id); pres.delete(id)
  res.json({ ok:true })
})

// ---- Comments: list / create / edit / delete
app.get('/api/docs/:id/comments', (req,res)=> res.json(comms.get(req.params.id) || []))
app.post('/api/docs/:id/comments', (req,res)=>{
  const arr = comms.get(req.params.id)
  if (!arr) return res.status(404).json({message:'Doc not found'})
  const item = {
    id: uuid().slice(0,8),
    threadId: req.body?.threadId || uuid().slice(0,8),
    anchor: req.body?.anchor || { index:0, length:0 },
    text: req.body?.text || '',
    author: req.body?.author || 'anon',
    resolved: false,
    createdAt: now()
  }
  arr.unshift(item)
  io.to(`doc:${req.params.id}`).emit('comment-new', item)
  res.status(201).json(item)
})
app.patch('/api/comments/:id', (req,res)=>{
  for (const [docId, arr] of comms) {
    const i = arr.findIndex(x => x.id === req.params.id)
    if (i !== -1) {
      const c = arr[i]
      if (typeof req.body?.text === 'string') c.text = req.body.text   // "rename" comment text
      if (typeof req.body?.resolved === 'boolean') c.resolved = req.body.resolved
      io.to(`doc:${docId}`).emit('comment-edit', c)
      return res.json(c)
    }
  }
  res.status(404).json({message:'Not found'})
})
app.delete('/api/comments/:id', (req,res)=>{
  for (const [docId, arr] of comms) {
    const i = arr.findIndex(x => x.id === req.params.id)
    if (i !== -1) {
      const [removed] = arr.splice(i,1)
      io.to(`doc:${docId}`).emit('comment-delete', removed.id)
      return res.json({ ok:true })
    }
  }
  res.status(404).json({message:'Not found'})
})

// ---- Revisions
app.get('/api/docs/:id/revisions', (req,res)=> res.json(revs.get(req.params.id) || []))
app.post('/api/docs/:id/restore/:v', (req,res)=>{
  const id = req.params.id, v = Number(req.params.v)
  const list = revs.get(id) || []
  const r = list.find(x => x.version === v)
  if (!r) return res.status(404).json({message:'Version not found'})
  const d = docs.get(id)
  d.delta = r.snapshot; d.version = v; d.updatedAt = now()
  io.to(`doc:${id}`).emit('load-document', {
    delta: d.delta, version: d.version, activeUsers: [...(pres.get(id)?.values()||[])]
  })
  res.json({ ok:true })
})

// ---- Socket.io collaboration
io.on('connection', (socket)=>{
  let docId = null
  socket.on('join-document', ({ docId:did, user })=>{
    docId = did; socket.join(`doc:${docId}`)
    if (!docs.has(docId)) {
      docs.set(docId, { title:'Untitled document', delta: empty, version:0, updatedAt: now() })
      revs.set(docId, [{ version:0, snapshot: empty, author:null, createdAt: now() }])
      comms.set(docId, [])
    }
    if (!pres.has(docId)) pres.set(docId, new Map())
    pres.get(docId).set(socket.id, {
      userId: user?.id || socket.id,
      name: user?.name || 'Guest',
      color: user?.color || '#22c55e',
      range: null
    })
    const d = docs.get(docId)
    socket.emit('load-document', { delta: d.delta, version: d.version, activeUsers: [...pres.get(docId).values()] })
    socket.to(`doc:${docId}`).emit('presence-update', [...pres.get(docId).values()])
  })

  socket.on('send-changes', ({ delta, author })=>{
    if (!docId) return
    const d = docs.get(docId)
    // ✅ Proper compose using Delta to avoid broken lines
    const next = new Delta(d.delta).compose(new Delta(delta))
    d.delta = next
    d.version += 1
    d.updatedAt = now()
    revs.get(docId).push({ version: d.version, snapshot: d.delta, author: author || 'anon', createdAt: now() })
    socket.to(`doc:${docId}`).emit('receive-changes', { delta, serverVersion: d.version, author })
  })

  socket.on('cursor-update', ({ range })=>{
    if (!docId) return
    const m = pres.get(docId)
    const rec = m?.get(socket.id)
    if (rec) {
      rec.range = range
      socket.to(`doc:${docId}`).emit('cursor-update', rec)
    }
  })

  socket.on('disconnect', ()=>{
    if (docId) {
      const m = pres.get(docId)
      if (m) { m.delete(socket.id); io.to(`doc:${docId}`).emit('presence-update', [...m.values()]) }
    }
  })
})

const PORT = process.env.PORT || 5000
server.listen(PORT, ()=> console.log('Server http://localhost:'+PORT))
