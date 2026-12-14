import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { api, getToken, saveToken } from '@/lib/api';

export default function DeleteAccountScreen() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  function confirmDelete() {
    const perform = () => { void deleteAccount(); };
    if (process.env.EXPO_OS === 'web') {
      if (globalThis.confirm('Permanently delete your account and saved conversations? This cannot be undone.')) perform();
      return;
    }
    Alert.alert('Delete account?', 'This permanently deletes your account and saved conversations. This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete account', style: 'destructive', onPress: perform },
    ]);
  }
  async function deleteAccount() {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const token = await getToken();
      if (!token) { router.replace('/auth'); return; }
      await api('/auth/delete-account', { method: 'POST', token });
      await saveToken(null);
      router.replace('/auth');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not delete your account.'); }
    finally { setBusy(false); }
  }
  return <View style={s.root}><SafeAreaView style={s.safe}>
    <Pressable accessibilityRole="button" onPress={() => router.back()} style={s.back}><Text style={s.backText}>‹  Back</Text></Pressable>
    <View style={s.content}><Text style={s.title}>Delete your account</Text><Text style={s.body}>Your account and saved conversations will be permanently deleted.</Text>
      {!!error && <Text style={s.error}>{error}</Text>}
      <Pressable accessibilityRole="button" disabled={busy} onPress={confirmDelete} style={s.button}><Text style={s.buttonText}>{busy ? 'Deleting…' : 'Delete account'}</Text></Pressable>
    </View>
  </SafeAreaView></View>;
}

const s=StyleSheet.create({root:{flex:1,backgroundColor:'#0A0917'},safe:{flex:1},back:{padding:22},backText:{color:'#CBB5D9',fontSize:14},content:{padding:26,marginTop:52},title:{color:'#F2EAF4',fontFamily:'serif',fontSize:34},body:{color:'#ACA3B8',fontSize:15,lineHeight:23,marginTop:16},error:{color:'#E8A1A1',fontSize:13,marginTop:18},button:{marginTop:36,borderRadius:16,backgroundColor:'#8C303B',padding:17,alignItems:'center'},buttonText:{color:'#FFF1F1',fontSize:15,fontWeight:'700'}});
