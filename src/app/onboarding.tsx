import { useState } from 'react';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { finishOnboarding } from '@/lib/onboarding';

const pages = [
  { title: 'A space to explore', body: 'Ask about your stars in your own words. Astrovaani responds through a natural voice conversation.' },
  { title: 'Speak and reflect', body: 'Tap to talk, then tap again when you finish. Your conversation stays in your account so you can revisit it.' },
  { title: 'Continue with Astrovaani Pro', body: 'Choose a Weekly, Monthly, or Yearly subscription to start your voice conversations.' },
];

export default function OnboardingScreen() {
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  async function advance() {
    if (page < pages.length - 1) { setPage(value => value + 1); return; }
    if (busy) return;
    setBusy(true);
    try { await finishOnboarding(); /* Hard paywall: router.replace('/paywall'); */ router.replace('/'); }
    finally { setBusy(false); }
  }
  return <View style={s.root}><SafeAreaView style={s.safe}>
    <Text style={s.brand}>ASTROVAANI</Text>
    <View style={s.content}><Text style={s.step}>{page + 1} OF 3</Text><Text style={s.title}>{pages[page].title}</Text><Text style={s.body}>{pages[page].body}</Text></View>
    <Pressable accessibilityRole="button" onPress={() => { void advance(); }} disabled={busy} style={s.button}><Text style={s.buttonText}>{page === 2 ? 'VIEW SUBSCRIPTIONS' : 'CONTINUE'}</Text></Pressable>
  </SafeAreaView></View>;
}

const s = StyleSheet.create({
  root:{flex:1,backgroundColor:'#0A0917'},safe:{flex:1,paddingHorizontal:28,paddingTop:26,paddingBottom:30},
  brand:{color:'#E7C994',fontSize:13,fontWeight:'700',letterSpacing:3,textAlign:'center'},
  content:{flex:1,justifyContent:'center'},step:{color:'#B898C7',fontSize:12,letterSpacing:2,marginBottom:20},
  title:{color:'#F4E8F4',fontFamily:'serif',fontSize:43,lineHeight:50},body:{color:'#C4B8CC',fontSize:17,lineHeight:27,marginTop:23},
  button:{height:56,borderRadius:16,backgroundColor:'#E7C994',alignItems:'center',justifyContent:'center'},
  buttonText:{color:'#25162F',fontSize:12,fontWeight:'700',letterSpacing:1.1},
});
