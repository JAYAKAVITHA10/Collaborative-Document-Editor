// frontend/src/components/Menu.jsx
import { useEffect, useRef, useState } from 'react'

export function MenuBar({ children }) {
  return <div className="flex flex-wrap items-center gap-1">{children}</div>
}

export function Menu({ label, children, right }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('click', h); return () => document.removeEventListener('click', h)
  }, [])
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((v) => !v)} className="px-2 py-1 rounded hover:bg-slate-100">{label}</button>
      {open && (
        <div className={`absolute z-20 mt-1 min-w-[220px] bg-white border rounded shadow ${right ? 'right-0' : ''}`}>
          <div className="py-1">{children}</div>
        </div>
      )}
    </div>
  )
}

export function MenuItem({ onClick, children, danger, shortcut }) {
  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left hover:bg-slate-100 ${danger ? 'text-red-600' : ''}`}
    >
      <span className="truncate">{children}</span>
      {shortcut && <span className="text-[11px] text-slate-500">{shortcut}</span>}
    </button>
  )
}

export function MenuGroup({ label, children }) {
  return (
    <div className="py-1">
      {label && <div className="px-3 pb-1 text-[11px] uppercase tracking-wide text-slate-400">{label}</div>}
      {children}
      <div className="my-1 h-px bg-slate-100" />
    </div>
  )
}

export function Divider() {
  return <div className="my-1 h-px bg-slate-100" />
}
