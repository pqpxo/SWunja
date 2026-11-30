// Keys set once in SWSuite's Settings → Keys and shared by its apps. Inside SWSuite the portal's settings folder
// is mounted read-only at /run/swsuite; secrets.json is re-read when it changes, so a new key applies without a
// restart. Standalone the folder isn't there and SWunja uses its own secrets table as before.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname } from 'node:path';

let file = process.env.SWSUITE_KEYS_FILE ?? '/run/swsuite/secrets.json';
let cache: { mtime: number; data: Record<string, unknown> } | null = null;

/** Tests point this at a temporary file. */
export function setSuiteKeysFile(path: string) { file = path; cache = null; }

/** True inside SWSuite: the keys below are set there, not in SWunja. */
export const suiteManaged = () => existsSync(dirname(file));

export function suiteKey(name: string): string | null {
  try {
    const mtime = statSync(file).mtimeMs;
    if (cache?.mtime !== mtime) cache = { mtime, data: JSON.parse(readFileSync(file, 'utf8')) };
  } catch { return null; }
  const v = cache!.data[name];
  return typeof v === 'string' && v ? v : null;
}

// SWunja's secret names → SWSuite's. Channel secrets go by the channel's kind; webhooks keep their own token.
const FIXED: Record<string, string> = {
  claude: 'ANTHROPIC_API_KEY', github_token: 'GITHUB_TOKEN', unifi: 'UNIFI_API_KEY', gdrive_secret: 'GDRIVE_CLIENT_SECRET',
};
export const CHANNEL_KEYS: Record<string, string> = {
  ntfy: 'NTFY_TOKEN', gotify: 'GOTIFY_TOKEN', pushover: 'PUSHOVER_TOKEN', homeassistant: 'HOMEASSISTANT_TOKEN', email: 'SMTP_PASSWORD',
};

/** The SWSuite key name for a secrets-table key, or null if SWunja keeps it itself. */
export function suiteName(key: string, channelKind?: string): string | null {
  if (FIXED[key]) return FIXED[key];
  if (key.startsWith('proxmox:')) return 'PROXMOX_TOKEN_SECRET';
  if (key.startsWith('channel:') && channelKind) return CHANNEL_KEYS[channelKind] ?? null;
  return null;
}
