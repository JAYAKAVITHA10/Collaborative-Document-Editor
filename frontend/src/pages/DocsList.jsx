import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000'

export default function DocsList() {
  const [docs, setDocs] = useState([])
  const [q, setQ] = useState('')
  const [title, setTitle] = useState('')
  const [openMenu, setOpenMenu] = useState(null) // docId of open menu
  const nav = useNavigate()
  const menuRef = useRef(null)

  useEffect(() => { load() }, [])
  async function load() {
    const r = await fetch(`${API}/api/docs`)
    setDocs(await r.json())
  }

  async function search(s) {
    setQ(s)
    const r = await fetch(`${API}/api/docs/search?q=${encodeURIComponent(s)}`)
    setDocs(await r.json())
  }

  async function createDoc() {
    const r = await fetch(`${API}/api/docs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title })
    })
    const d = await r.json()
    nav(`/doc/${d.id}`)
  }

  // close menu on outside click
  useEffect(() => {
    const h = e => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setOpenMenu(null)
    }
    document.addEventListener('click', h)
    return () => document.removeEventListener('click', h)
  }, [])

  async function renameDoc(id) {
    const current = docs.find(d => d.id === id)?.title || ''
    const next = prompt('Rename document', current)
    if (!next || next === current) return
    await fetch(`${API}/api/docs/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: next })
    })
    await load()
  }

  async function deleteDoc(id) {
    if (!confirm('Delete this document?')) return
    await fetch(`${API}/api/docs/${id}`, { method: 'DELETE' })
    await load()
  }

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap gap-3 items-center">
        <input
          className="border rounded-xl px-3 py-2"
          placeholder="Search"
          value={q}
          onChange={e => search(e.target.value)}
        />
        <div className="flex gap-2">
          <input
            className="border rounded-xl px-3 py-2"
            placeholder="New doc title (optional)"
            value={title}
            onChange={e => setTitle(e.target.value)}
          />
          <button
            onClick={createDoc}
            className="px-4 py-2 rounded-xl bg-black text-white hover:opacity-90"
          >New Document</button>
        </div>
      </div>

      <div className="grid md:grid-cols-3 gap-4">
        {docs.map(d => (
          <div key={d.id} className="relative">
            <button
              onClick={() => nav(`/doc/${d.id}`)}
              className="w-full text-left rounded-2xl border bg-white p-4 hover:shadow"
            >
              <div className="font-medium">{d.title}</div>
              <div className="text-xs text-slate-500 mt-1">
                Updated {new Date(d.updatedAt).toLocaleString()}
              </div>
            </button>

            {/* 3-dots */}
            <button
              onClick={(e) => { e.stopPropagation(); setOpenMenu(openMenu===d.id?null:d.id) }}
              className="absolute top-2 right-2 px-2 py-1 text-slate-500 hover:text-black"
              title="Options"
            >⋮</button>

            {openMenu === d.id && (
              <div ref={menuRef}
                   className="absolute right-2 top-8 z-10 bg-white border rounded-xl shadow p-2 w-40">
                <button onClick={()=>{ setOpenMenu(null); renameDoc(d.id) }}
                        className="block w-full text-left px-3 py-2 hover:bg-slate-100 rounded">
                  Rename
                </button>
                <button onClick={()=>{ setOpenMenu(null); deleteDoc(d.id) }}
                        className="block w-full text-left px-3 py-2 hover:bg-slate-100 rounded text-red-600">
                  Delete
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
