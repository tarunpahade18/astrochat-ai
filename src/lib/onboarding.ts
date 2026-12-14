import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const key = 'astrovaani_onboarding_seen';

export async function hasSeenOnboarding() {
  return Platform.OS === 'web' ? globalThis.localStorage?.getItem(key) === 'yes' : (await SecureStore.getItemAsync(key)) === 'yes';
}

export async function finishOnboarding() {
  if (Platform.OS === 'web') globalThis.localStorage?.setItem(key, 'yes');
  else await SecureStore.setItemAsync(key, 'yes');
}
