import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { api, getToken, saveToken } from '@/lib/api';
import { configurePurchases, hasPro, refreshCustomerInfo, restoreSubscription, showCustomerCenter } from '@/lib/subscriptions';

type Profile = { name: string; email: string };

export default function ProfileScreen() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState('');
  const [pro, setPro] = useState(false);
  useEffect(() => {
    getToken().then(token => {
      if (!token) { router.replace('/auth'); return; }
      api<Profile>('/profile', { token }).then(async result => {
        setProfile(result);
        setPro(hasPro(await configurePurchases(result.email.trim().toLowerCase())));
      }).catch(cause => setError(cause instanceof Error ? cause.message : 'Could not load your profile.'));
    }).catch(() => setError('Could not load your profile.'));
  }, []);
  async function manageSubscription() {
    setError('');
    try { await showCustomerCenter(); setPro(hasPro(await refreshCustomerInfo())); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not open subscriptions.'); }
  }
  async function restore() {
    setError('');
    try { setPro(hasPro(await restoreSubscription())); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not restore purchases.'); }
  }
  async function signOut() {
    const token = await getToken();
    if (token) await api('/auth/signout', { method: 'POST', token }).catch(() => {});
    await saveToken(null);
    router.replace('/auth');
  }
  return <View style={s.root}><SafeAreaView style={s.safe}>
    <View style={s.header}><Pressable accessibilityRole="button" onPress={() => router.back()} style={s.back}><Text style={s.backText}>‹  Back</Text></Pressable><Text style={s.headerTitle}>PROFILE</Text><View style={s.spacer}/></View>
    <View style={s.content}><View style={s.avatar}><Text style={s.initial}>{profile?.name?.trim().charAt(0).toUpperCase() || '✦'}</Text></View>
      <Text style={s.name}>{profile?.name || 'Your space'}</Text>
      {!!profile?.email && <Text style={s.email}>{profile.email}</Text>}
      {!!error && <Text style={s.error}>{error}</Text>}
      <View style={s.card}><Text style={s.cardTitle}>Your account</Text><Text style={s.cardText}>Your conversations are saved to your account so you can return to them.</Text></View>
      <Pressable accessibilityRole="button" onPress={() => pro ? void manageSubscription() : router.push('/paywall')} style={s.signOut}><Text style={s.signOutText}>{pro ? 'Manage subscription' : 'Explore Astrovaani Pro'}</Text></Pressable>
      <Pressable accessibilityRole="button" onPress={() => { void restore(); }} style={s.signOut}><Text style={s.signOutText}>Restore purchases</Text></Pressable>
      <Pressable accessibilityRole="button" onPress={signOut} style={s.signOut}><Text style={s.signOutText}>Sign out</Text></Pressable>
    </View>
  </SafeAreaView></View>;
}

const s = StyleSheet.create({
  root:{flex:1,backgroundColor:'#0A0917'},safe:{flex:1},
  header:{height:65,paddingHorizontal:22,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  back:{minWidth:65,paddingVertical:9},backText:{color:'#CBB5D9',fontSize:14},headerTitle:{color:'#E7C994',fontSize:11,fontWeight:'700',letterSpacing:2.2},spacer:{width:65},
  content:{flex:1,alignItems:'center',paddingHorizontal:25,paddingTop:48},
  avatar:{width:92,height:92,borderRadius:46,backgroundColor:'#423454',borderWidth:1,borderColor:'#9B7DB2',alignItems:'center',justifyContent:'center',shadowColor:'#AC82CD',shadowOpacity:.35,shadowRadius:22,elevation:7},
  initial:{color:'#F5E4D5',fontSize:38,fontFamily:'serif'},name:{color:'#F2EAF4',fontSize:27,fontFamily:'serif',marginTop:23},email:{color:'#AFA4BE',fontSize:14,marginTop:7},
  error:{color:'#E8A1A1',fontSize:13,marginTop:16},
  card:{width:'100%',backgroundColor:'#191625',borderWidth:1,borderColor:'#393049',borderRadius:18,padding:20,marginTop:48},
  cardTitle:{color:'#EEE5F1',fontSize:16,fontWeight:'600'},cardText:{color:'#ACA3B8',fontSize:13,lineHeight:20,marginTop:8},
  signOut:{marginTop:30,paddingVertical:14,paddingHorizontal:35,borderWidth:1,borderColor:'#6E587B',borderRadius:24},
  signOutText:{color:'#E8C9DD',fontSize:14}
});
