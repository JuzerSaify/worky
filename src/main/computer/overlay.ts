import { BrowserWindow, screen } from 'electron'

/**
 * A click-through, always-on-top window over the screen while an agent uses the computer: a soft
 * glowing edge, the agent's cursor gliding to each target, and a pill with Stop. It is left out of
 * the agent's screenshots. The Stop pill is the only part that takes the mouse: hovering it flips
 * the window to clickable through a hash change, and clicking it navigates to worky-stop:.
 */

const HTML = (label: string, hotkey: string) => `<!doctype html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}
html,body{width:100%;height:100%;overflow:hidden;background:transparent;font:500 13px/1.2 'Segoe UI',system-ui,-apple-system,sans-serif;-webkit-user-select:none;cursor:default}
#edge{position:fixed;inset:0;border-radius:10px;box-shadow:inset 0 0 0 2px rgba(86,159,255,.85),inset 0 0 36px 4px rgba(86,159,255,.35);animation:pulse 2.4s ease-in-out infinite}
@keyframes pulse{50%{box-shadow:inset 0 0 0 2px rgba(86,159,255,.65),inset 0 0 22px 2px rgba(86,159,255,.22)}}
#pill{position:fixed;top:10px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:10px;padding:6px 6px 6px 14px;border-radius:999px;background:rgba(18,18,20,.92);color:#f1f2f3;box-shadow:0 0 0 1px rgba(255,255,255,.08),0 12px 32px -8px rgba(0,0,0,.6);backdrop-filter:blur(12px)}
#dot{width:8px;height:8px;border-radius:50%;background:#569fff;box-shadow:0 0 0 0 rgba(86,159,255,.7);animation:ping 1.6s infinite}
@keyframes ping{70%{box-shadow:0 0 0 8px rgba(86,159,255,0)}100%{box-shadow:0 0 0 0 rgba(86,159,255,0)}}
#what{max-width:340px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#c9cbcf;font-weight:400}
#stop{border:0;border-radius:999px;padding:6px 12px;background:#f1f2f3;color:#101214;font:600 12.5px 'Segoe UI',system-ui,sans-serif;cursor:pointer}
#stop:hover{background:#fff}
#stop small{font-weight:500;opacity:.55;margin-left:6px}
#cur{position:fixed;left:-100px;top:-100px;transition:left .42s cubic-bezier(.22,1,.36,1),top .42s cubic-bezier(.22,1,.36,1);pointer-events:none;filter:drop-shadow(0 2px 4px rgba(0,0,0,.35))}
#cur .tag{position:absolute;left:20px;top:20px;padding:3px 8px;border-radius:999px;background:#569fff;color:#fff;font-size:11.5px;font-weight:600;white-space:nowrap}
.ripple{position:fixed;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;border:2px solid #569fff;pointer-events:none;animation:rip .55s ease-out forwards}
@keyframes rip{from{transform:scale(.2);opacity:1}to{transform:scale(1.4);opacity:0}}
@media (prefers-reduced-motion:reduce){#edge,#dot{animation:none}#cur{transition:none}}
</style></head><body>
<div id="edge"></div>
<div id="pill"><span id="dot"></span><span><b id="who"></b> is using your computer</span><span id="what"></span><button id="stop">Stop<small>${hotkey}</small></button></div>
<div id="cur"><svg width="22" height="22" viewBox="0 0 24 24"><path d="M4 2.5l15.5 9.2-6.6 1.6 3.9 7-2.9 1.6-3.9-7-4.9 4.6z" fill="#569fff" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg><span class="tag" id="tag"></span></div>
<script>
const who=document.getElementById('who');who.textContent=${JSON.stringify(label)};
const tag=document.getElementById('tag');tag.textContent=${JSON.stringify(label)};
const pill=document.getElementById('pill');
pill.addEventListener('mouseenter',()=>{location.hash='hot'});
pill.addEventListener('mouseleave',()=>{location.hash='cold'});
document.getElementById('stop').addEventListener('click',()=>{location.href='worky-stop:now'});
window.__wk={
  move(x,y){const c=document.getElementById('cur');c.style.left=x+'px';c.style.top=y+'px'},
  click(x,y){this.move(x,y);setTimeout(()=>{const r=document.createElement('div');r.className='ripple';r.style.left=x+'px';r.style.top=y+'px';document.body.appendChild(r);setTimeout(()=>r.remove(),600)},380)},
  say(t){document.getElementById('what').textContent=t?'· '+t:''},
  who(t){who.textContent=t;tag.textContent=t}
};
</script></body></html>`

export class ComputerOverlay {
  private win: BrowserWindow | null = null
  private origin = { x: 0, y: 0 }

  constructor(private onStop: () => void) {}

  /** Linux X11 without a compositor draws transparent windows black, so the overlay is Windows and macOS only. */
  get supported() {
    return process.platform === 'win32' || process.platform === 'darwin'
  }

  show(label: string, hotkey: string) {
    if (!this.supported) return
    if (this.win && !this.win.isDestroyed()) {
      void this.exec(`__wk.who(${JSON.stringify(label)})`)
      if (!this.win.isVisible()) this.win.showInactive()
      return
    }
    const d = screen.getPrimaryDisplay()
    this.origin = { x: d.bounds.x, y: d.bounds.y }
    const win = new BrowserWindow({
      ...d.bounds,
      transparent: true,
      frame: false,
      resizable: false,
      movable: false,
      focusable: false,
      skipTaskbar: true,
      hasShadow: false,
      alwaysOnTop: true,
      fullscreenable: false,
      show: false,
      backgroundColor: '#00000000',
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
    })
    this.win = win
    win.setAlwaysOnTop(true, 'screen-saver')
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    win.setIgnoreMouseEvents(true, { forward: true })
    // Left out of screen captures, so the agent sees the screen, not its own overlay.
    win.setContentProtection(true)
    win.webContents.on('will-navigate', (e, url) => {
      e.preventDefault()
      if (url.startsWith('worky-stop:')) this.onStop()
    })
    win.webContents.on('did-navigate-in-page', (_e, url) => {
      if (!this.win || this.win.isDestroyed()) return
      this.win.setIgnoreMouseEvents(!url.endsWith('#hot'), { forward: true })
    })
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    void win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(HTML(label, hotkey)))
    win.once('ready-to-show', () => win.showInactive())
  }

  private exec(js: string) {
    if (!this.win || this.win.isDestroyed()) return Promise.resolve()
    return this.win.webContents.executeJavaScript(`window.__wk && (${js})`, true).catch(() => {})
  }

  /** Move the cursor to a point on the screen, in DIPs. */
  move(x: number, y: number) {
    return this.exec(`__wk.move(${Math.round(x - this.origin.x)}, ${Math.round(y - this.origin.y)})`)
  }

  click(x: number, y: number) {
    return this.exec(`__wk.click(${Math.round(x - this.origin.x)}, ${Math.round(y - this.origin.y)})`)
  }

  say(text: string) {
    return this.exec(`__wk.say(${JSON.stringify(text.slice(0, 80))})`)
  }

  /** Fully transparent for a capture (content protection isn't honoured everywhere). */
  async hideForCapture<T>(fn: () => Promise<T>): Promise<T> {
    const w = this.win
    if (!w || w.isDestroyed() || !w.isVisible()) return fn()
    w.setOpacity(0)
    await new Promise((r) => setTimeout(r, 40))
    try {
      return await fn()
    } finally {
      if (!w.isDestroyed()) w.setOpacity(1)
    }
  }

  hide() {
    if (this.win && !this.win.isDestroyed()) this.win.destroy()
    this.win = null
  }
}
