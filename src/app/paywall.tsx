import { useCallback, useEffect, useState } from 'react';
import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, getToken } from '@/lib/api';
import { buyPackage, configurePurchases, getSubscriptionPackages, hasPro, refreshCustomerInfo, restoreSubscription } from '@/lib/subscriptions';

type Package = Awaited<ReturnType<typeof getSubscriptionPackages>>[number];
const planOrder = ['$rc_weekly', '$rc_monthly', '$rc_annual'];
function planName(item: Package) {
  if (item.identifier === '$rc_weekly') return 'Weekly';
  if (item.identifier === '$rc_monthly') return 'Monthly';
  if (item.identifier === '$rc_annual') return 'Yearly';
  return item.product.title || item.identifier;
}

export default function PaywallScreen() {
  const [packages, setPackages] = useState<Package[]>([]);
  const [selectedPlan, setSelectedPlan] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    const token = await getToken();
    if (!token) { router.replace('/auth'); return; }
    const profile = await api<{ email: string }>('/profile', { token });
    const info = await configurePurchases(profile.email.trim().toLowerCase());
    const currentPackages = await getSubscriptionPackages();
    const orderedPackages = currentPackages.filter(item => planOrder.includes(item.identifier)).sort((a, b) => planOrder.indexOf(a.identifier) - planOrder.indexOf(b.identifier));
    setPackages(orderedPackages);
    setSelectedPlan(orderedPackages[0]?.identifier ?? null);
    if (hasPro(info)) router.replace('/');
  }, []);
  useEffect(() => { void Promise.resolve().then(refresh).catch(cause => setError(cause instanceof Error ? cause.message : 'Subscriptions are unavailable.')); }, [refresh]);

  async function act(action: () => Promise<boolean>) {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const unlocked = await action();
      if (unlocked) { router.replace('/'); return; }
      const info = await refreshCustomerInfo();
      if (hasPro(info)) router.replace('/');
    } catch (cause) {
      if (!(cause && typeof cause === 'object' && 'userCancelled' in cause && cause.userCancelled))
        setError(cause instanceof Error ? cause.message : 'Purchase could not be completed.');
    } finally { setBusy(false); }
  }

  return <View style={s.root}><SafeAreaView style={s.safe}><ScrollView contentContainerStyle={s.content}>
    <Text style={s.brand}>ASTROVAANI PRO</Text>
    <Text style={s.title}>Keep the conversation going</Text>
    <Text style={s.body}>Choose a subscription to start voice conversations and keep your history in one place.</Text>
    <View style={s.plans}>{packages.map(item => <Pressable key={item.identifier} accessibilityRole="radio" accessibilityState={{ checked: selectedPlan === item.identifier }} disabled={busy} onPress={() => setSelectedPlan(item.identifier)} style={[s.plan, selectedPlan === item.identifier && s.selectedPlan]}>
      <Text style={s.planName}>{planName(item)}</Text><Text style={s.price}>{item.product.priceString}</Text>
    </Pressable>)}</View>
    {packages.length === 0 && <Text style={s.notice}>Subscription plans are being prepared. Please try again later.</Text>}
    {!!error && <Text style={s.error}>{error}</Text>}
    <View style={s.actions}>
      {packages.length > 0 && <Pressable accessibilityRole="button" disabled={busy || !selectedPlan} onPress={() => { const item = packages.find(plan => plan.identifier === selectedPlan); if (item) void act(() => buyPackage(item)); }} style={s.native}><Text style={s.nativeText}>{busy ? 'Please wait…' : 'Purchase'}</Text></Pressable>}
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => { void act(async () => hasPro(await restoreSubscription())); }} style={s.restore}><Text style={s.link}>Restore purchases</Text></Pressable>
    </View>
  </ScrollView></SafeAreaView></View>;
}

const s = StyleSheet.create({
  root:{flex:1,backgroundColor:'#0A0917'},safe:{flex:1},content:{flexGrow:1,paddingHorizontal:26,paddingTop:48,paddingBottom:34},
  brand:{color:'#E7C994',fontSize:13,fontWeight:'700',letterSpacing:3},title:{color:'#F7ECF6',fontFamily:'serif',fontSize:39,lineHeight:45,marginTop:25},
  body:{color:'#C9BDD2',fontSize:16,lineHeight:24,marginTop:18},plans:{marginTop:32,gap:12},plan:{borderColor:'#8D70A4',borderWidth:1,borderRadius:17,padding:18,backgroundColor:'#21182E',flexDirection:'row',justifyContent:'space-between',alignItems:'center'},
  selectedPlan:{borderColor:'#E7C994',borderWidth:2,backgroundColor:'#2D2139'},
  planName:{color:'#F5EAF5',fontSize:17,fontWeight:'600',flex:1},price:{color:'#E7C994',fontSize:16,fontWeight:'700',marginLeft:12},
  notice:{color:'#BFAFCB',fontSize:14,marginTop:20},error:{color:'#FFB8B8',fontSize:13,marginTop:20},
  actions:{marginTop:'auto',paddingTop:60},native:{backgroundColor:'#E7C994',padding:17,borderRadius:16,alignItems:'center'},nativeText:{color:'#24162D',fontSize:14,fontWeight:'700'},
  restore:{paddingTop:28,paddingBottom:8},link:{color:'#E5D2EA',textAlign:'center',fontSize:14},
});
