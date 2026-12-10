// Where Chrome (or Edge, also Chromium) is on this machine: $CHROME first, then the usual places on Mac, Windows, Linux.
// Windows installs Chrome per machine (Program Files) or per user (AppData\Local); every Windows 10/11 has Edge.
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export function chromeCandidates(env = process.env) {
  const win = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA, 'C:/Program Files', 'C:/Program Files (x86)'].filter(Boolean);
  return [
    env.CHROME,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    join(env.HOME || '', 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
    ...win.map(b => join(b, 'Google/Chrome/Application/chrome.exe')),
    ...win.map(b => join(b, 'Microsoft/Edge/Application/msedge.exe')),
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  ].filter(Boolean);
}
export const findChrome = (env = process.env) => chromeCandidates(env).find(p => existsSync(p)) ?? null;
