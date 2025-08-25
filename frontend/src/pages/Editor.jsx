// frontend/src/pages/Editor.jsx
import { useEffect, useMemo, useRef, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { io } from 'socket.io-client'
import Quill from 'quill'
import QuillCursors from 'quill-cursors'
import 'quill/dist/quill.snow.css'
import { MenuBar, Menu, MenuItem, MenuGroup, Divider } from '../components/Menu'

Quill.register('modules/cursors', QuillCursors)

const SERVER = import.meta.env.VITE_SERVER_URL || 'http://localhost:5000'
const API = import.meta.env.VITE_API_URL || 'http://localhost:5000'
const SAVE_MS = 1500

// Fonts: key → human label (for dropdown + preview)
const FONT_OPTIONS = {
  'calibri': 'Calibri',
  'cambria': 'Cambria',
  'times-new-roman': 'Times New Roman',
  'georgia': 'Georgia',
  'garamond': 'Garamond',
  'segoe-ui': 'Segoe UI',
  'tahoma': 'Tahoma',
  'verdana': 'Verdana',
  'trebuchet-ms': 'Trebuchet MS',
  'arial': 'Arial',
  'courier-new': 'Courier New',
  'consolas': 'Consolas',
  'lucida-sans': 'Lucida Sans',
  'impact': 'Impact',
  'comic-sans-ms': 'Comic Sans MS',
  'sans-serif': 'Sans Serif',
  'serif': 'Serif',
  'monospace': 'Monospace'
}

// Register allowed fonts in Quill
const FONTS = Object.keys(FONT_OPTIONS)
const Font = Quill.import('formats/font'); Font.whitelist = FONTS; Quill.register(Font, true)
const Size = Quill.import('attributors/style/size'); Quill.register(Size, true)

const rand = () => '#' + Math.floor(Math.random()*0xffffff).toString(16).padStart(6,'0')
const percentSteps = [50, 75, 90, 100, 110, 125, 150, 200]

export default function Editor() {
  const { id } = useParams()
  const nav = useNavigate()
  const pageRef = useRef(null)
  const wrap = useRef(null)
  const [quill, setQuill] = useState(null)
  const [socket, setSocket] = useState(null)
  const [cursors, setCursors] = useState(null)
  const [versions, setVersions] = useState([])
  const [threads, setThreads] = useState([])
  const [title, setTitle] = useState('Untitled document')
  const [titleEditing, setTitleEditing] = useState(false)
  const [zoomPct, setZoomPct] = useState(100)
  const [commentText, setCommentText] = useState('')
  const me = useMemo(()=>({ id: Math.random().toString(36).slice(2), name:'Guest', color: rand() }),[])

  // Quill toolbar incl. font family + size dropdowns
  const modules = useMemo(()=>({
    toolbar: {
      container: [
        [{ font: FONTS }, { size: [] }],
        [{ header: [1,2,3,4,5,6,false] }],
        ['bold','italic','underline','strike'],
        [{ color: [] }, { background: [] }],
        [{ script: 'sub' }, { script: 'super' }],
        [{ list:'ordered' }, { list:'bullet' }, { indent:'-1' }, { indent:'+1' }],
        [{ align: [] }],
        ['blockquote','code-block','link','image','clean']
      ]
    },
    cursors: true,
    history: { delay: 300, maxStack: 200, userOnly: true }
  }),[])

  // init page (full-height writing board)
  useEffect(()=>{
    const el = document.createElement('div')
    wrap.current.innerHTML = ''; wrap.current.append(el)
    const q = new Quill(el, { theme:'snow', modules })
    q.disable(); q.setText('Loading document...')
    setQuill(q); setCursors(q.getModule('cursors'))
    // paper-like page
    pageRef.current.style.minHeight = `calc(100vh - 140px)`
  },[modules])

  // load title meta
  useEffect(()=>{
    ;(async ()=>{
      const r = await fetch(`${API}/api/docs/${id}`); if (!r.ok) return
      const d = await r.json(); setTitle(d.title || 'Untitled document')
    })()
  },[id])

  // socket
  useEffect(()=>{ const s=io(SERVER,{transports:['websocket']}); setSocket(s); return ()=>s.disconnect() },[])

  // join & load
  useEffect(()=>{
    if (!socket || !quill) return
    const onLoad = ({ delta, activeUsers }) => {
      quill.setContents(delta); quill.enable()
      activeUsers?.forEach(u => cursors?.createCursor(u.userId, u.name, u.color))
    }
    socket.once('load-document', onLoad)
    socket.emit('join-document', { docId:id, user: me })
    return ()=> socket.off('load-document', onLoad)
  },[socket,quill,id,me,cursors])

  // text-change + cursor + autosave
  useEffect(()=>{
    if (!socket || !quill) return
    const onChange = (delta, _old, src) => { if (src==='user') socket.emit('send-changes', { delta, author: me.id }) }
    const onSel = () => {
      const range = quill.getSelection()
      if (!range) return
      socket.emit('cursor-update', { range })
      cursors.createCursor(me.id, me.name, me.color); cursors.moveCursor(me.id, range)
    }
    quill.on('text-change', onChange)
    quill.on('selection-change', onSel)
    const t = setInterval(()=> socket.emit('save-document', quill.getContents()), SAVE_MS)
    return ()=>{ quill.off('text-change', onChange); quill.off('selection-change', onSel); clearInterval(t) }
  },[socket,quill,cursors,me])

  // receive deltas + cursor updates
  useEffect(()=>{
    if (!socket || !quill) return
    const onRecv = ({ delta }) => quill.updateContents(delta)
    const onCur  = (p) => { cursors.createCursor(p.userId,p.name||'User',p.color||'#22c55e'); if (p.range) cursors.moveCursor(p.userId,p.range) }
    socket.on('receive-changes', onRecv)
    socket.on('cursor-update', onCur)
    return ()=>{ socket.off('receive-changes', onRecv); socket.off('cursor-update', onCur) }
  },[socket,quill,cursors])

  // versions/comments
  useEffect(()=>{ refreshVersions(); refreshComments() },[])
  async function refreshVersions(){ const r = await fetch(`${API}/api/docs/${id}/revisions`); setVersions(await r.json()) }
  async function refreshComments(){ const r = await fetch(`${API}/api/docs/${id}/comments`); setThreads(await r.json()) }

  async function addComment(){
    const range = quill.getSelection() || { index: 0, length: 0 }
    await fetch(`${API}/api/docs/${id}/comments`,{
      method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ anchor: range, text: commentText, author:'Guest' })
    })
    setCommentText(''); refreshComments()
  }
  async function renameComment(cid){
    const cur = threads.find(t=>t.id===cid)?.text || ''
    const next = prompt('Edit comment', cur)
    if (!next || next === cur) return
    await fetch(`${API}/api/comments/${cid}`,{ method:'PATCH', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ text: next }) })
    refreshComments()
  }
  async function deleteComment(cid){
    if (!confirm('Delete this comment?')) return
    await fetch(`${API}/api/comments/${cid}`,{ method:'DELETE' })
    refreshComments()
  }

  async function restore(v){
    await fetch(`${API}/api/docs/${id}/restore/${v}`,{ method:'POST' })
    refreshVersions()
  }

  // --- Title rename inline ---
  async function persistTitle(next){
    setTitleEditing(false)
    await fetch(`${API}/api/docs/${id}`,{
      method:'PATCH', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ title: next || 'Untitled document' })
    })
  }

  // --- File actions / exports ---
  function undo(){ quill?.history.undo() }
  function redo(){ quill?.history.redo() }
  function newDoc(){ nav('/'); }
  async function openDoc(){ nav('/'); }
  async function makeCopy(){
    const r = await fetch(`${API}/api/docs`,{ method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ title: `${title} (Copy)` }) })
    const d = await r.json(); nav(`/doc/${d.id}`)
  }
  function share(){ alert('Share: integrate auth & ACL to invite users (placeholder).') }
  function email(){ window.location.href = `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(window.location.href)}` }
  function toBlob(text, mime, filename){
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([text], { type: mime }))
    a.download = filename; a.click(); URL.revokeObjectURL(a.href)
  }
  function download(ext){
    const delta = quill.getContents()
    const text = quill.getText()
    const html = wrap.current.querySelector('.ql-editor').innerHTML
    switch (ext) {
      case 'txt':  return toBlob(text, 'text/plain', `${title||'document'}.txt`)
      case 'html': return toBlob(`<!doctype html><meta charset="utf-8"><title>${title}</title>${html}`, 'text/html', `${title||'document'}.html`)
      case 'md':   return toBlob(text.replace(/\n{2,}/g, '\n\n'), 'text/markdown', `${title||'document'}.md`)
      case 'pdf':  return window.print() // simple client-side print to PDF
      // The following require real converters; stub to HTML payload with extension to unblock download:
      case 'docx': case 'odt': case 'rtf': case 'epub':
        alert(`${ext.toUpperCase()} export needs a converter on client/server. Downloading HTML as placeholder.`)
        return toBlob(`<!doctype html><meta charset="utf-8"><title>${title}</title>${html}`, 'text/html', `${title||'document'}.${ext}`)
      case 'txtzip':
        alert('Zip export requires a bundler like JSZip. Not included here.')
        break
      default:
        toBlob(JSON.stringify(delta, null, 2), 'application/json', `${title||'document'}.json`)
    }
  }
  async function rename(){ const next = prompt('Rename document', title); if (next && next !== title) { setTitle(next); await persistTitle(next) } }
  async function move(){ alert('Move: integrate folders/storage (placeholder).') }
  async function addShortcut(){ alert('Add shortcut to Drive: placeholder.') }
  async function moveToBin(){
    if (!confirm('Move to Bin (delete)?')) return
    await fetch(`${API}/api/docs/${id}`,{ method:'DELETE' })
    nav('/')
  }
  function details(){ alert(`Title: ${title}\nZoom: ${zoomPct}%`) }
  function pageSetup(){ alert('Page setup (margins, size): placeholder.') }

  // --- Edit menu actions ---
  function cut(){ document.execCommand('cut') }
  function copy(){ document.execCommand('copy') }
  function paste(){ document.execCommand('paste') }
  function pasteMatchStyle(){ alert('Paste with formatting: use OS paste or implement sanitizer.') }
  function selectAll(){ quill?.setSelection(0, quill.getLength()) }
  function del(){ const r = quill.getSelection(true); quill.deleteText(r.index, r.length) }
  function findReplace(){
    const find = prompt('Find'); if (!find) return
    const replace = prompt(`Replace "${find}" with:`)
    const txt = quill.getText()
    const idx = txt.indexOf(find)
    if (idx >= 0) {
      quill.deleteText(idx, find.length)
      if (replace) quill.insertText(idx, replace)
      quill.setSelection(idx, (replace||'').length)
    } else alert('Not found')
  }

  // --- View menu (modes + comments visibility) ---
  const [mode, setMode] = useState('editing') // 'editing' | 'suggesting' | 'viewing' (placeholder)
  const [showComments, setShowComments] = useState(true)
  function setZoom(p){ setZoomPct(p); if (wrap.current) wrap.current.style.zoom = String(p/100) }

  // --- Insert menu ---
  function insertImageUrl(){
    const url = prompt('Image URL')
    if (!url) return
    const r = quill.getSelection(true); quill.insertEmbed(r.index, 'image', url); quill.setSelection(r.index+1,0)
  }
  function insertLink(){
    const url = prompt('Link URL', 'https://'); if (!url) return
    quill.format('link', url)
  }
  function insertTable(){
    const r = quill.getSelection(true)
    quill.insertText(r.index, '\n')
    quill.clipboard.dangerouslyPasteHTML(r.index, `
      <table border="1" style="border-collapse:collapse;width:100%">
        <tr><td>&nbsp;</td><td>&nbsp;</td></tr>
        <tr><td>&nbsp;</td><td>&nbsp;</td></tr>
      </table><p></p>`)
  }
  function horizontalLine(){
    const r = quill.getSelection(true); quill.clipboard.dangerouslyPasteHTML(r.index, '<hr/>'); quill.setSelection(r.index+1,0)
  }
  function insertBreak(){
    const r = quill.getSelection(true); quill.insertText(r.index, '\n'); quill.setSelection(r.index+1,0)
  }
  function bookmark(){ alert('Bookmark anchor: placeholder') }

  // --- Format menu ---
  function clearFormatting(){ const r = quill.getSelection(true); quill.removeFormat(r.index, r.length) }
  function lineSpacing(mult=1.0){
    const r = quill.getSelection(true)
    quill.formatLine(r.index, r.length, { 'line-height': `${mult}` })
  }
  function setColumns(n=2){
    const el = wrap.current.querySelector('.ql-editor')
    el.style.columnCount = String(n)
    el.style.columnGap = '2rem'
  }
  function headerFooter(){ alert('Headers/Footers: placeholder') }
  function pageNumbers(){ alert('Page numbers: placeholder') }
  function orientation(o='portrait'){
    const el = wrap.current.querySelector('.ql-editor')
    el.style.maxWidth = (o==='landscape') ? '1100px' : '800px'
  }
  function switchPageless(){ const el = wrap.current.querySelector('.ql-editor'); el.style.maxWidth = '100%'; el.style.columnCount = '1' }

  // --- Tools / Extensions / Help ---
  function spellGrammar(){ alert('Spell & Grammar: integrate API (placeholder)') }
  function wordCount(){
    const text = quill.getText().trim()
    const words = text ? text.split(/\s+/).length : 0
    alert(`Words: ${words}`)
  }
  function docsHelp(){ window.open('https://support.google.com/docs','_blank') }
  function training(){ window.open('https://workspace.google.com/training/','_blank') }
  function updates(){ window.open('https://workspaceupdates.googleblog.com/','_blank') }
  function privacy(){ window.open('https://policies.google.com/privacy','_blank') }
  function terms(){ window.open('https://policies.google.com/terms','_blank') }
  function kbShortcuts(){ alert('Keyboard shortcuts: placeholder') }

  return (
    <div className="max-w-[1200px] mx-auto w-full px-4">
      {/* Title + quick actions */}
      <div className="flex items-center justify-between gap-3 py-2">
        {!titleEditing ? (
          <div
            className="text-lg font-semibold px-2 py-1 rounded hover:bg-slate-100 cursor-text"
            title="Rename"
            onClick={()=>setTitleEditing(true)}
          >
            {title}
          </div>
        ) : (
          <input
            className="text-lg font-semibold px-2 py-1 rounded border"
            value={title}
            autoFocus
            onChange={e=>setTitle(e.target.value)}
            onBlur={e=>persistTitle(e.target.value)}
            onKeyDown={e=>{ if (e.key==='Enter') e.currentTarget.blur() }}
          />
        )}
        <div className="flex items-center gap-2">
          {/* Undo / Redo icons */}
          <button title="Undo" onClick={undo} className="p-2 rounded hover:bg-slate-100">
            <svg width="18" height="18" viewBox="0 0 24 24"><path d="M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6 0 .9-.2 1.75-.56 2.5l1.47 1.47C19.6 15.77 20 14.43 20 13c0-4.42-3.58-8-8-8z" fill="currentColor"/></svg>
          </button>
          <button title="Redo" onClick={redo} className="p-2 rounded hover:bg-slate-100">
            <svg width="18" height="18" viewBox="0 0 24 24"><path d="M12 5V1l5 5-5 5V7c-3.31 0-6 2.69-6 6 0 .9.2 1.75.56 2.5L5.09 17.0C4.4 15.77 4 14.43 4 13c0-4.42-3.58-8 8-8z" fill="currentColor"/></svg>
          </button>

          {/* Font family (labels + preview) */}
          <select
            className="border rounded px-2 py-1"
            onChange={e=>quill?.format('font', e.target.value)}
            defaultValue="calibri"
            title="Font"
          >
            {FONTS.map(f => (
              <option key={f} value={f} style={{ fontFamily: FONT_OPTIONS[f] }}>
                {FONT_OPTIONS[f]}
              </option>
            ))}
          </select>

          {/* Zoom percent */}
          <select
            className="border rounded px-2 py-1"
            value={zoomPct}
            onChange={e=>setZoom(Number(e.target.value))}
            onBlur={()=>setZoom(zoomPct)}
            onInput={e=>{ const p=Number(e.currentTarget.value); setZoom(p) }}
            title="Zoom"
          >
            {percentSteps.map(p=> <option key={p} value={p}>{p}%</option>)}
          </select>
        </div>
      </div>

      {/* Menu Bar */}
      <MenuBar>
        <Menu label="File">
          <MenuItem onClick={newDoc}>New</MenuItem>
          <MenuItem onClick={openDoc}>Open</MenuItem>
          <MenuItem onClick={makeCopy}>Make a copy</MenuItem>
          <MenuItem onClick={email}>Email</MenuItem>
          <MenuGroup label="Download">
            <MenuItem onClick={()=>download('docx')}>Microsoft Word (.docx)</MenuItem>
            <MenuItem onClick={()=>download('pdf')}>PDF (.pdf)</MenuItem>
            <MenuItem onClick={()=>download('txt')}>Plain Text (.txt)</MenuItem>
            <MenuItem onClick={()=>download('html')}>Web Page (.html)</MenuItem>
          </MenuGroup>
          <Divider/>
          <MenuItem onClick={rename}>Rename</MenuItem>
          <MenuItem danger onClick={moveToBin}>Move to bin</MenuItem>
          <Divider/>
          <MenuItem onClick={()=>nav('/')}>Version history</MenuItem>
          <MenuItem onClick={details}>Details</MenuItem>
          <MenuItem onClick={()=>window.print()}>Print</MenuItem>
        </Menu>

        <Menu label="Edit">
          <MenuItem onClick={undo} shortcut="Ctrl+Z">Undo</MenuItem>
          <MenuItem onClick={redo} shortcut="Ctrl+Y">Redo</MenuItem>
          <Divider/>
          <MenuItem onClick={cut} shortcut="Ctrl+X">Cut</MenuItem>
          <MenuItem onClick={copy} shortcut="Ctrl+C">Copy</MenuItem>
          <MenuItem onClick={paste} shortcut="Ctrl+V">Paste</MenuItem>
          <MenuItem onClick={pasteMatchStyle}>Paste with formatting</MenuItem>
          <Divider/>
          <MenuItem onClick={selectAll} shortcut="Ctrl+A">Select all</MenuItem>
          <MenuItem onClick={del} shortcut="Del">Delete</MenuItem>
          <Divider/>
          <MenuItem onClick={findReplace} shortcut="Ctrl+F">Find and replace</MenuItem>
        </Menu>

        <Menu label="View">
          <MenuItem onClick={()=>setMode('suggesting')}>Suggesting</MenuItem>
          <MenuItem onClick={()=>setMode('viewing')}>Viewing</MenuItem>
          <MenuItem onClick={()=>setMode('editing')}>Editing</MenuItem>
          <Divider/>
          <MenuItem onClick={()=>setShowComments(false)}>Hide comments</MenuItem>
          <MenuItem onClick={()=>setShowComments(true)}>Show comments</MenuItem>
          <Divider/>
        </Menu>

        <Menu label="Insert">
          <MenuItem onClick={insertImageUrl}>Image (by URL)</MenuItem>
          <MenuItem onClick={insertTable}>Table (2x2)</MenuItem>
          <MenuItem onClick={insertLink}>Link</MenuItem>
          <MenuItem onClick={horizontalLine}>Horizontal line</MenuItem>
          <MenuItem onClick={insertBreak}>Break</MenuItem>
          <MenuItem onClick={bookmark}>Bookmark</MenuItem>
        </Menu>

        <Menu label="Format">
          <MenuItem onClick={()=>quill.format('bold', true)}>Text → Bold</MenuItem>
          <MenuItem onClick={()=>quill.format('italic', true)}>Text → Italic</MenuItem>
          <MenuItem onClick={()=>quill.format('underline', true)}>Text → Underline</MenuItem>
          <Divider/>
          <MenuItem onClick={()=>quill.format('align','left')}>Align & indent → Left</MenuItem>
          <MenuItem onClick={()=>quill.format('align','center')}>Align & indent → Center</MenuItem>
          <MenuItem onClick={()=>quill.format('align','right')}>Align & indent → Right</MenuItem>
          <Divider/>
          <MenuItem onClick={()=>lineSpacing(1.15)}>Line spacing 1.15</MenuItem>
          <MenuItem onClick={()=>lineSpacing(1.5)}>Line spacing 1.5</MenuItem>
          <MenuItem onClick={()=>lineSpacing(2)}>Line spacing 2</MenuItem>
          <Divider/>
          <MenuItem onClick={()=>setColumns(2)}>Columns: 2</MenuItem>
          <MenuItem onClick={()=>setColumns(1)}>Columns: 1</MenuItem>
          <Divider/>
          <MenuItem onClick={()=>orientation('landscape')}>Orientation: Landscape</MenuItem>
          <MenuItem onClick={()=>orientation('portrait')}>Orientation: Portrait</MenuItem>
          <MenuItem onClick={switchPageless}>Switch to pageless</MenuItem>
          <Divider/>
          <MenuItem onClick={clearFormatting}>Clear formatting</MenuItem>
        </Menu>

        <Menu label="Tools">
          <MenuItem onClick={wordCount}>Word count</MenuItem>
        </Menu>

        <Menu label="Help" right>
          <MenuItem onClick={docsHelp}>Docs help</MenuItem>
          <MenuItem onClick={training}>Training</MenuItem>
          <MenuItem onClick={updates}>Updates</MenuItem>
          <MenuItem onClick={()=>alert('Help improve Docs: placeholder')}>Help improve Docs</MenuItem>
          <MenuItem onClick={privacy}>Privacy policy</MenuItem>
          <MenuItem onClick={terms}>Terms of service</MenuItem>
        </Menu>
      </MenuBar>

      {/* Paper area + sidebar */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        {/* Paper */}
        <div ref={pageRef} className="lg:col-span-3 bg-white rounded-2xl border shadow-sm">
          <div ref={wrap} className="p-6 ql-paper ql-page" />
        </div>

        {/* Comments + Versions */}
        <aside className="lg:col-span-1 grid gap-6">
          {/* Comments */}
          {showComments && (
            <div className="rounded-2xl border bg-white p-4">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-semibold">Comments</h3>
                <button onClick={refreshComments} className="text-sm underline">Refresh</button>
              </div>
              <div className="grid gap-2">
                <textarea className="border rounded-xl px-3 py-2" rows={2}
                          placeholder="Add a comment…" value={commentText}
                          onChange={e=>setCommentText(e.target.value)} />
                <button onClick={addComment} className="px-3 py-2 rounded-xl bg-black text-white">Add</button>
              </div>
              <div className="mt-3 grid gap-3 max-h-72 overflow-auto">
                {threads.map(t=>(
                  <div key={t.id} className="border rounded-xl p-2 text-sm">
                    <div className="text-slate-700">{t.text}</div>
                    <div className="text-xs text-slate-500 mt-1">{new Date(t.createdAt).toLocaleString()}</div>
                    <div className="flex gap-3 mt-2">
                      <button onClick={()=>renameComment(t.id)} className="text-xs underline">Rename</button>
                      <button onClick={()=>deleteComment(t.id)} className="text-xs underline text-red-600">Delete</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Versions */}
          <div className="rounded-2xl border bg-white p-4">
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-semibold">Version history</h3>
              <button onClick={refreshVersions} className="text-sm underline">Refresh</button>
            </div>
            <div className="grid gap-2 max-h-72 overflow-auto text-sm">
              {versions.slice().reverse().map(v=>(
                <div key={v.version} className="flex items-center justify-between border rounded-xl px-3 py-2">
                  <div>v{v.version}</div>
                  <button onClick={()=>restore(v.version)} className="text-xs underline">Restore</button>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </div>
  )
}
