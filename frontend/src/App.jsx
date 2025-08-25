import { Routes, Route, Navigate, Link } from 'react-router-dom'
import DocsList from './pages/DocsList.jsx'
import Editor from './pages/Editor.jsx'
export default function App(){return(<div className='min-h-screen'><header className='border-b bg-white sticky top-0 z-10'><div className='max-w-6xl mx-auto px-4 py-3 flex items-center justify-between'><Link to='/' className='text-xl font-semibold'>Collab Docs</Link><nav className='text-sm text-slate-600 flex gap-4'><Link to='/' className='hover:underline'>Home</Link></nav></div></header><main className='max-w-6xl mx-auto px-4 py-6'><Routes><Route path='/' element={<DocsList/>}/><Route path='/doc/:id' element={<Editor/>}/><Route path='*' element={<Navigate to='/' replace/>}/></Routes></main></div>)}
