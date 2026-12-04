// latchZones editor page. The client script sends the whole editor state ("latchZones:state"); the page sends back
// actions ("latchZones:action"). Built by build.mjs into web/app.js.
import { createRoot } from 'react-dom/client'
import { inGame, listen, send } from './bridge'
import { App } from './components/App'
import { runDemo } from './demo'

listen()
createRoot(document.getElementById('root')!).render(<App />)
send('ready')

if (!inGame) runDemo()
