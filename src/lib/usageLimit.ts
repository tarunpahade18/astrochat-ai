import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const storageKey = 'astrovaani_daily_usage';
const windowMs = 24 * 60 * 60 * 1000;
const maxMessages = 30;
type Usage = Record<string, number[]>;

async function readUsage(): Promise<Usage> {
  try {
    const raw = Platform.OS === 'web' ? globalThis.localStorage?.getItem(storageKey) : await SecureStore.getItemAsync(storageKey);
    return raw ? JSON.parse(raw) as Usage : {};
  } catch { return {}; }
}

async function writeUsage(usage: Usage) {
  const value = JSON.stringify(usage);
  if (Platform.OS === 'web') globalThis.localStorage?.setItem(storageKey, value);
  else await SecureStore.setItemAsync(storageKey, value);
}

export async function checkMessageLimit(accountId: string, consume = false) {
  const usage = await readUsage();
  const now = Date.now();
  const recent = (usage[accountId] || []).filter(time => Number.isFinite(time) && time > now - windowMs && time <= now);
  if (recent.length >= maxMessages) {
    return { allowed: false, remaining: 0, resetsAt: Math.min(...recent) + windowMs };
  }
  if (consume) {
    usage[accountId] = [...recent, now];
    await writeUsage(usage);
  }
  return { allowed: true, remaining: maxMessages - recent.length - (consume ? 1 : 0), resetsAt: recent[0] ? recent[0] + windowMs : now + windowMs };
}
