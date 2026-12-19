import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter';
import '@fontsource-variable/fraunces';
import '@fontsource-variable/fraunces/wght-italic.css';
import './index.css'
import App from './App.jsx'
import Gate from './components/Gate.jsx'
import PublicCouncil from './components/PublicCouncil.jsx'
import { STATIC } from './services/api'

// On GitHub Pages the app opens only after the password unlocks the data; the council page is public.
createRoot(document.getElementById('root')).render(
  <StrictMode>
    {STATIC ? <Gate publicPage={leave => <PublicCouncil onLeave={leave} />}><App /></Gate> : <App />}
  </StrictMode>,
)
