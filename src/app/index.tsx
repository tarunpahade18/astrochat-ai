import { useEffect, useState } from 'react';
import { Animated, Dimensions, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioPlayer, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import { router } from 'expo-router';
import { api, getToken, saveToken, type Message } from '@/lib/api';

const gold = '#E7C994';
const orbSize = Math.min(Dimensions.get('window').width - 90, 320);

function CosmicOrb({ active }: { active: boolean }) {
  const [scale] = useState(() => new Animated.Value(1));
  useEffect(() => {
    const animation = Animated.loop(Animated.sequence([
      Animated.timing(scale, { toValue: active ? 1.07 : 1.03, duration: 1700, useNativeDriver: true }),
      Animated.timing(scale, { toValue: 1, duration: 1700, useNativeDriver: true }),
    ]));
    animation.start();
    return () => animation.stop();
  }, [active, scale]);
  return <Animated.View style={{ transform: [{ scale }], width: orbSize, height: orbSize }}>
    <Svg width={orbSize} height={orbSize} viewBox="0 0 320 320">
      <Defs><RadialGradient id="glow"><Stop offset="0" stopColor="#F5D8C9"/><Stop offset=".24" stopColor="#D3ADC9"/><Stop offset=".52" stopColor="#76608F"/><Stop offset=".83" stopColor="#37304F"/><Stop offset="1" stopColor="#171627"/></RadialGradient></Defs>
      <Circle cx="160" cy="160" r="151" fill="none" stroke="#AA8AC8" strokeOpacity=".11"/>
      <Circle cx="160" cy="160" r="125" fill="none" stroke="#B9A0D1" strokeOpacity=".18"/>
      <Circle cx="160" cy="160" r="99" fill="url(#glow)"/>
      <Ellipse cx="160" cy="160" rx="147" ry="54" rotation="-28" origin="160,160" fill="none" stroke="#D9BDCC" strokeOpacity=".65" strokeWidth="1.3"/>
      <Ellipse cx="160" cy="160" rx="127" ry="34" rotation="26" origin="160,160" fill="none" stroke="#C3A1C9" strokeOpacity=".25"/>
      <Circle cx="65" cy="91" r="2" fill={gold}/><Circle cx="264" cy="210" r="2" fill={gold}/>
      <Circle cx="274" cy="65" r="1.2" fill="#FAF1F5"/><Circle cx="32" cy="212" r="1" fill="#FAF1F5"/>
    </Svg>
  </Animated.View>;
}

export default function HomeScreen() {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const player = useAudioPlayer(null);
  const recording = useAudioRecorderState(recorder);
  const [status, setStatus] = useState('Tap the microphone to begin');
  const [message, setMessage] = useState('');
  const [notes, setNotes] = useState<Message[]>([]);
  const [voiceReady, setVoiceReady] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getToken().then(value => {
      if (!value) { router.replace('/auth'); return; }
      setToken(value);
      api<{messages: Message[]}>('/messages', { token: value }).then(result => setNotes(result.messages)).catch(error => {
        if (error instanceof Error && error.message.includes('sign in')) { void saveToken(null); router.replace('/auth'); }
        else setStatus('Could not load previous messages');
      });
    }).catch(() => router.replace('/auth'));
  }, []);

  async function speak(reply: string, credential: string) {
    try {
      const result = await api<{audio: string}>('/speech', { method: 'POST', body: { text: reply }, token: credential });
      if (Platform.OS === 'web') player.replace('data:audio/mpeg;base64,' + result.audio);
      else {
        const file = new File(Paths.cache, 'astrochat-reply.mp3');
        await file.write(result.audio, { encoding: 'base64' });
        player.replace(file.uri);
      }
      player.play();
    } catch { setStatus('Reply ready · audio unavailable'); }
  }

  async function chat(value: string, credential = token) {
    if (!credential || busy) return;
    setBusy(true);
    setNotes(previous => [...previous, { role: 'user', content: value }]);
    setStatus('Reading the stars…');
    try {
      const result = await api<{reply: string}>('/chat', { method: 'POST', body: { message: value }, token: credential });
      setNotes(previous => [...previous, { role: 'assistant', content: result.reply }]);
      setStatus('A little cosmic clarity for you');
      await speak(result.reply, credential);
    } catch (cause) {
      setNotes(previous => previous.slice(0, -1));
      setStatus(cause instanceof Error ? cause.message : 'Could not send message');
    } finally { setBusy(false); }
  }

  async function toggleRecording() {
    try {
      if (recording.isRecording) {
        await recorder.stop();
        if (!recorder.uri || !token) throw new Error('Recording unavailable');
        setVoiceReady(true);
        setStatus('Transcribing your voice…');
        const data = Platform.OS === 'web'
          ? await new Promise<string>((resolve, reject) => {
              fetch(recorder.uri!).then(response => response.blob()).then(blob => {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
                reader.onerror = reject;
                reader.readAsDataURL(blob);
              }).catch(reject);
            })
          : await new File(recorder.uri).base64();
        const format = Platform.OS === 'web' ? 'webm' : 'm4a';
        const result = await api<{text: string}>('/transcribe', { method: 'POST', body: { data, format }, token });
        if (!result.text.trim()) { setStatus('No speech detected. Try again.'); return; }
        await chat(result.text.trim(), token);
      } else {
        const permission = await AudioModule.requestRecordingPermissionsAsync();
        if (!permission.granted) { setStatus('Microphone access is needed to record'); return; }
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        recorder.record();
        setVoiceReady(false);
        setStatus('Listening to your universe…');
      }
    } catch (cause) { setStatus(cause instanceof Error ? cause.message : 'Recording failed. Please try again.'); }
  }
  function sendMessage() {
    const value = message.trim();
    if (!value) return;
    setMessage('');
    void chat(value);
  }
  return <View style={s.root}><SafeAreaView style={s.safe}><KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <View style={s.header}><View style={s.mark}><Text style={s.markText}>✦</Text></View><View style={s.brandBlock}><Text style={s.brand}>ASTROCHAT</Text><Text style={s.brandSub}>A SPACE TO EXPLORE WITHIN</Text></View><Pressable accessibilityLabel="Sign out" onPress={() => { if (token) void api('/auth/signout', { method: 'POST', token }).catch(() => {}); void saveToken(null); router.replace('/auth'); }} style={s.profile}><Text style={s.moon}>☾</Text></Pressable></View>
    <ScrollView style={s.flex} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <View style={s.eyebrow}><View style={s.dot}/><Text style={s.eyebrowText}>YOUR COSMIC COMPANION</Text></View>
      <Text style={s.heading}>The universe{'\n'}is listening<Text style={{ color: gold }}>.</Text></Text>
      <Text style={s.description}>A little clarity, a little cosmic magic. What’s on your mind today?</Text>
      <View style={s.orbArea}><CosmicOrb active={recording.isRecording}/><Text style={s.orbCaption}>✧   CONNECT WITH YOUR INNER UNIVERSE   ✧</Text></View>
      <View style={s.panel}><View style={s.panelHeader}><View><Text style={s.label}>VOICE SESSION</Text><Text style={s.panelTitle}>{recording.isRecording ? 'I’m listening…' : voiceReady ? 'Your voice is captured' : 'Let’s talk about it'}</Text></View><View style={s.ready}><View style={s.readyDot}/><Text style={s.readyText}>READY</Text></View></View>
        <View style={s.wave}>{[9,16,24,13,32,21,40,28,17,34,46,23,37,18,29,14,22,10].map((h,i) => <View key={i} style={[s.bar,{height: recording.isRecording ? h : Math.max(5,h*.35), opacity: recording.isRecording ? 1 : .5}]}/>)}</View>
        <Text style={s.status}>{status}</Text><Pressable onPress={toggleRecording} accessibilityRole="button" accessibilityLabel={recording.isRecording ? 'Stop recording' : 'Start recording'} style={s.mic}><Text style={s.micText}>{recording.isRecording ? '■' : '🎙'}</Text></Pressable><Text style={s.tap}>{recording.isRecording ? 'TAP TO FINISH' : 'TAP TO SPEAK'}</Text>
      </View>
      <View style={s.prompts}><Text style={s.promptTitle}>NEED A STARTING POINT?                                   ✧</Text><View style={s.chips}>{['What’s my energy today?', 'Tell me about my chart', 'I need some guidance'].map(prompt => <Pressable key={prompt} onPress={() => setMessage(prompt)} style={s.chip}><Text style={s.chipText}>{prompt}  ↗</Text></Pressable>)}</View></View>
      {notes.length > 0 && <View style={s.notes}><Text style={s.promptTitle}>YOUR CONVERSATION</Text>{notes.map((note,i) => <View key={note.id || i} style={[s.note, note.role === 'assistant' && { borderColor: '#6C547A', borderWidth: 1 }]}><Text style={{ color: note.role === 'assistant' ? gold : '#A9A0B7', fontSize: 9, letterSpacing: 1.5, marginBottom: 6 }}>{note.role === 'assistant' ? 'ASTROCHAT' : 'YOU'}</Text><Text style={{ color: '#E1DAE5', lineHeight: 21 }}>{note.content}</Text></View>)}</View>}
    </ScrollView>
    <View style={s.bottom}><View style={s.inputBox}><TextInput value={message} onChangeText={setMessage} onSubmitEditing={sendMessage} placeholder="Or type what’s on your mind..." placeholderTextColor="#777485" style={s.input} returnKeyType="send"/><Pressable onPress={sendMessage} accessibilityLabel="Save thought" style={s.send}><Text style={s.sendText}>↗</Text></Pressable></View><Text style={s.disclaimer}>A SAFE SPACE FOR REFLECTION  ·  GUIDED BY THE STARS</Text></View>
  </KeyboardAvoidingView></SafeAreaView></View>;
}

const s = StyleSheet.create({
  root:{flex:1,backgroundColor:'#080914'},safe:{flex:1},flex:{flex:1},
  header:{height:72,paddingHorizontal:24,flexDirection:'row',alignItems:'center',borderBottomWidth:1,borderColor:'#242132'},
  mark:{width:38,height:38,borderRadius:12,borderWidth:1,borderColor:'#625577',alignItems:'center',justifyContent:'center',backgroundColor:'#1A1728'},markText:{color:gold,fontSize:25},
  brandBlock:{marginLeft:11,flex:1},brand:{color:'#F3EEF4',fontSize:16,fontWeight:'700',letterSpacing:2.7},brandSub:{color:'#777285',fontSize:8,letterSpacing:1.6,marginTop:3},
  profile:{width:38,height:38,borderRadius:19,backgroundColor:'#1C1A2B',borderWidth:1,borderColor:'#3D354B',justifyContent:'center',alignItems:'center'},moon:{color:gold,fontSize:22},
  content:{paddingHorizontal:24,paddingTop:35,paddingBottom:30,alignItems:'center'},
  eyebrow:{flexDirection:'row',alignItems:'center',alignSelf:'flex-start',gap:8},dot:{width:6,height:6,borderRadius:3,backgroundColor:gold},eyebrowText:{color:gold,fontSize:10,fontWeight:'600',letterSpacing:2.5},
  heading:{alignSelf:'flex-start',color:'#F2ECF3',fontSize:43,lineHeight:48,letterSpacing:-1.7,fontFamily:Platform.OS==='ios'?'Georgia':'serif',marginTop:13},
  description:{alignSelf:'flex-start',color:'#AAA8BA',fontSize:13,lineHeight:21,maxWidth:320,marginTop:12},
  orbArea:{width:'100%',height:orbSize+47,alignItems:'center',justifyContent:'center',marginTop:3},orbCaption:{position:'absolute',bottom:0,color:'#9B8BAF',fontSize:8,letterSpacing:2.2},
  panel:{width:'100%',backgroundColor:'#151421',borderRadius:24,borderWidth:1,borderColor:'#393147',padding:20,alignItems:'center',marginTop:14,shadowColor:'#4E375C',shadowOpacity:.25,shadowRadius:24,elevation:5},
  panelHeader:{width:'100%',flexDirection:'row',justifyContent:'space-between',alignItems:'flex-start'},label:{color:gold,fontSize:9,fontWeight:'700',letterSpacing:2.3},panelTitle:{color:'#F4EDF5',fontFamily:Platform.OS==='ios'?'Georgia':'serif',fontSize:23,marginTop:8},
  ready:{flexDirection:'row',gap:5,alignItems:'center',paddingHorizontal:9,paddingVertical:6,borderRadius:20,backgroundColor:'#202B29'},readyDot:{height:5,width:5,borderRadius:3,backgroundColor:'#8DD5B4'},readyText:{color:'#9AD7BB',fontSize:8,letterSpacing:1.1},
  wave:{height:53,flexDirection:'row',gap:5,alignItems:'center',marginTop:18},bar:{width:3,borderRadius:3,backgroundColor:'#C9A8D8'},status:{color:'#A8A0B5',fontSize:11,marginTop:2,textAlign:'center'},
  mic:{width:66,height:66,borderRadius:33,backgroundColor:gold,alignItems:'center',justifyContent:'center',marginTop:18,shadowColor:gold,shadowOpacity:.3,shadowRadius:18,elevation:7},micText:{color:'#30233A',fontSize:27},tap:{color:gold,fontSize:9,fontWeight:'700',letterSpacing:2,marginTop:12},
  prompts:{width:'100%',marginTop:28},promptTitle:{color:'#8F899F',fontSize:9,fontWeight:'700',letterSpacing:2},chips:{flexDirection:'row',flexWrap:'wrap',gap:9,marginTop:14},chip:{paddingHorizontal:14,paddingVertical:11,borderRadius:20,borderWidth:1,borderColor:'#40364D',backgroundColor:'#161420'},chipText:{color:'#D9CADD',fontSize:11},
  notes:{width:'100%',marginTop:25,gap:10},note:{color:'#E1DAE5',fontSize:13,backgroundColor:'#1B1828',padding:14,borderRadius:14},
  bottom:{borderTopWidth:1,borderColor:'#242132',paddingHorizontal:24,paddingTop:13,paddingBottom:8,backgroundColor:'#080914'},inputBox:{height:48,backgroundColor:'#191724',borderWidth:1,borderColor:'#393147',borderRadius:24,flexDirection:'row',alignItems:'center',paddingLeft:17,paddingRight:5},input:{flex:1,color:'#F0E9F2',fontSize:12,height:'100%'},send:{width:38,height:38,borderRadius:19,backgroundColor:gold,alignItems:'center',justifyContent:'center'},sendText:{color:'#2B2334',fontSize:21,fontWeight:'600'},disclaimer:{color:'#666174',textAlign:'center',letterSpacing:1.3,fontSize:8,marginTop:13}
});
