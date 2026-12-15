import { Menu, Tray, nativeImage } from 'electron'
import trayIco from '../../build/icon.ico?asset'
import trayPng from '../../build/icon.png?asset'
import { trayMenu, type TrayActions } from './lifecycle'

/** Worky's icon by the clock while it runs in the tray. Click to open, right-click for Open, New chat and Quit. */
let tray: Tray | null = null

function icon() {
  // Windows picks the right size from the .ico; elsewhere the large PNG is scaled down.
  if (process.platform === 'win32') return nativeImage.createFromPath(trayIco)
  return nativeImage.createFromPath(trayPng).resize({ width: 22, height: 22, quality: 'best' })
}

export function showTray(actions: TrayActions): void {
  if (tray && !tray.isDestroyed()) return
  tray = new Tray(icon())
  tray.setToolTip('Worky')
  tray.setContextMenu(Menu.buildFromTemplate(trayMenu(actions)))
  tray.on('click', actions.open)
  tray.on('double-click', actions.open)
}

export function hasTray(): boolean {
  return !!tray && !tray.isDestroyed()
}

export function destroyTray(): void {
  if (tray && !tray.isDestroyed()) tray.destroy()
  tray = null
}
