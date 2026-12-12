import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import Constants from 'expo-constants';

const devHost = Constants.expoConfig?.hostUri?.split(':')[0];
const base = process.env.EXPO_PUBLIC_API_URL || (devHost ? `http://${devHost}:3001` : 'http://localhost:3001');
const tokenKey = 'astrochat_token';
export type Message = { id?: string; role: 'user' | 'assistant'; content: string; created_at?: string };

export async function getToken() {
  return Platform.OS === 'web' ? globalThis.localStorage?.getItem(tokenKey) : SecureStore.getItemAsync(tokenKey);
}
export async function saveToken(value: string | null) {
  if (Platform.OS === 'web') {
    if (value) globalThis.localStorage?.setItem(tokenKey, value);
    else globalThis.localStorage?.removeItem(tokenKey);
  } else if (value) await SecureStore.setItemAsync(tokenKey, value);
  else await SecureStore.deleteItemAsync(tokenKey);
}
export async function api<T>(path: string, options: { method?: string; body?: unknown; token?: string } = {}): Promise<T> {
  const response = await fetch(base + '/api' + path, {
    method: options.method || 'GET',
    headers: { 'Content-Type': 'application/json', ...(options.token ? { Authorization: 'Bearer ' + options.token } : {}) },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'Request failed');
  return result as T;
}
