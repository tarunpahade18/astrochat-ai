import { useState } from 'react';
import { router } from 'expo-router';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, saveToken } from '@/lib/api';

export default function AuthScreen() {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit() {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const result = await api<{token: string}>('/auth/' + mode, { method: 'POST', body: { name, email, password } });
      await saveToken(result.token);
      router.replace('/');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not sign in'); }
    finally { setBusy(false); }
  }
  return <View style={s.root}><SafeAreaView style={s.safe}><KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.center}>
    <Text style={s.symbol}>✦</Text><Text style={s.brand}>ASTROCHAT</Text>
    <Text style={s.heading}>{mode === 'signin' ? 'Welcome back' : 'Begin your journey'}</Text>
    <Text style={s.subtitle}>Your space to reflect, explore, and connect.</Text>
    {mode === 'signup' && <TextInput style={s.input} placeholder="Your name" placeholderTextColor="#898397" value={name} onChangeText={setName} autoCapitalize="words"/>}
    <TextInput style={s.input} placeholder="Email address" placeholderTextColor="#898397" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address"/>
    <TextInput style={s.input} placeholder="Password" placeholderTextColor="#898397" value={password} onChangeText={setPassword} secureTextEntry/>
    {!!error && <Text style={s.error}>{error}</Text>}
    <Pressable style={s.button} onPress={submit} disabled={busy}><Text style={s.buttonText}>{busy ? 'PLEASE WAIT…' : mode === 'signin' ? 'SIGN IN' : 'CREATE ACCOUNT'}</Text></Pressable>
    <Pressable onPress={() => { setError(''); setMode(mode === 'signin' ? 'signup' : 'signin'); }}><Text style={s.switch}>{mode === 'signin' ? 'New to Astrochat? Create an account' : 'Already have an account? Sign in'}</Text></Pressable>
  </KeyboardAvoidingView></SafeAreaView></View>;
}
const s = StyleSheet.create({root:{flex:1,backgroundColor:'#080914'},safe:{flex:1},center:{flex:1,justifyContent:'center',padding:28},symbol:{color:'#E7C994',fontSize:52,textAlign:'center'},brand:{color:'#E7C994',fontSize:13,letterSpacing:4,textAlign:'center',marginTop:7},heading:{color:'#F3EEF4',fontFamily:Platform.OS==='ios'?'Georgia':'serif',fontSize:39,textAlign:'center',marginTop:44},subtitle:{color:'#AAA8BA',fontSize:13,textAlign:'center',marginTop:10,marginBottom:36},input:{height:56,borderColor:'#42374F',borderWidth:1,backgroundColor:'#181624',borderRadius:16,color:'#F3EEF4',paddingHorizontal:17,marginBottom:12},error:{color:'#E8A1A1',fontSize:12,marginBottom:12},button:{height:54,borderRadius:16,backgroundColor:'#E7C994',alignItems:'center',justifyContent:'center',marginTop:8},buttonText:{color:'#282035',fontWeight:'700',letterSpacing:2},switch:{color:'#C9B5D4',textAlign:'center',marginTop:25,fontSize:13}});
