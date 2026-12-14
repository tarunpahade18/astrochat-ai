import { Platform } from 'react-native';
import Constants from 'expo-constants';
import Purchases, { type CustomerInfo } from 'react-native-purchases';
import RevenueCatUI from 'react-native-purchases-ui';

export const PRO_ENTITLEMENT = 'astroivaani_pro';

let configured = false;
let currentUserId: string | null = null;

function publicKey() {
  const testKey = process.env.EXPO_PUBLIC_REVENUECAT_TEST_KEY;
  if (__DEV__) return testKey;
  if (Platform.OS === 'ios') return process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY || testKey;
  if (Platform.OS === 'android') return process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY || testKey;
  return testKey;
}

export async function configurePurchases(userId: string): Promise<CustomerInfo | null> {
  if (Platform.OS === 'web') return null;
  const apiKey = publicKey();
  if (!apiKey) throw new Error('RevenueCat public key is unavailable in this app build. Set EXPO_PUBLIC_REVENUECAT_TEST_KEY and restart Expo.');
  if (!configured) {
    Purchases.configure({ apiKey, appUserID: userId });
    configured = true;
    currentUserId = userId;
  } else if (currentUserId !== userId) {
    await Purchases.logIn(userId);
    currentUserId = userId;
  }
  return Purchases.getCustomerInfo();
}

export function hasPro(customerInfo: CustomerInfo | null | undefined) {
  return Boolean(customerInfo?.entitlements.active[PRO_ENTITLEMENT]);
}

export async function refreshCustomerInfo() {
  if (!configured) return null;
  return Purchases.getCustomerInfo();
}

export async function getSubscriptionPackages() {
  if (!configured) throw new Error('Purchases are not ready.');
  const offerings = await Purchases.getOfferings();
  return offerings.current?.availablePackages || [];
}

export async function buyPackage(subscriptionPackage: Awaited<ReturnType<typeof getSubscriptionPackages>>[number]) {
  if (!configured) throw new Error('Purchases are not ready.');
  if (Constants.expoGoConfig) throw new Error('Purchases require an iOS or Android preview build. Expo Go can show plans but cannot complete a purchase.');
  const result = await Purchases.purchasePackage(subscriptionPackage);
  return hasPro(result.customerInfo);
}

export async function restoreSubscription() {
  if (!configured) throw new Error('Purchases are not ready.');
  return Purchases.restorePurchases();
}

export async function showCustomerCenter() {
  if (!configured) throw new Error('Purchases are not ready.');
  await RevenueCatUI.presentCustomerCenter();
}
