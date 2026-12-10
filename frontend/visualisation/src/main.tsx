/* The page: React draws it, xyflow draws the ring and the DADR board. public/config.js has run before this (index.html),
   so the deployment's settings are in window.OA_CONFIG. */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@xyflow/react/dist/base.css'
import './styles.css'
import { App } from './ui/App'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
