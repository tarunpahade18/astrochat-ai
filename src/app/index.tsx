import { useEffect, useRef, useState } from 'react';
import { Animated, Dimensions, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, Ellipse, Path, RadialGradient, Stop } from 'react-native-svg';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioPlayer, useAudioRecorder } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import { requireOptionalNativeModule } from 'expo';
import { router } from 'expo-router';
import { api, getToken, saveToken, type Message } from '@/lib/api';
import { splitForSpeech } from '@/lib/speech';

const gold = '#E7C994';
const orbSize = Math.min(Dimensions.get('window').width - 72, Dimensions.get('window').height * .34, 280);
type VoicePhase = 'idle' | 'listening' | 'thinking' | 'speaking';
type SpeechQueue = { run: number; parts: string[]; audio: Map<number, Promise<{ audio: string }>>; credential: string };

function CosmicOrb({ phase, volume }: { phase: VoicePhase; volume: Animated.Value }) {
  const [breath] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const duration = phase === 'speaking' ? 650 : phase === 'thinking' ? 1050 : 1800;
    const animation = Animated.loop(Animated.sequence([
      Animated.timing(breath, { toValue: 1, duration, useNativeDriver: true }),
      Animated.timing(breath, { toValue: 0, duration, useNativeDriver: true }),
    ]));
    animation.start();
    return () => animation.stop();
  }, [breath, phase]);
  const pulse = breath.interpolate({ inputRange: [0, 1], outputRange: [1, phase === 'speaking' ? 1.1 : 1.04] });
  const halo = phase === 'listening'
    ? volume.interpolate({ inputRange: [0, 1], outputRange: [1.03, 1.28] })
    : breath.interpolate({ inputRange: [0, 1], outputRange: [1.06, phase === 'speaking' ? 1.23 : 1.13] });
  return <View style={{ width: orbSize, height: orbSize, alignItems: 'center', justifyContent: 'center' }}>
    <Animated.View style={[s.halo, { width: orbSize * .76, height: orbSize * .76, borderRadius: orbSize, transform: [{ scale: halo }], opacity: phase === 'idle' ? .28 : .6 }]} />
    <Animated.View style={{ width: orbSize, height: orbSize, transform: [{ scale: pulse }] }}>
      <Svg width={orbSize} height={orbSize} viewBox="0 0 320 320">
        <Defs>
          <RadialGradient id="orbGlow"><Stop offset="0" stopColor={phase === 'listening' ? '#FCEDD9' : '#FFE7DC'}/><Stop offset=".24" stopColor={phase === 'thinking' ? '#B9ACDD' : '#DEB7D8'}/><Stop offset=".52" stopColor="#8F73B7"/><Stop offset=".8" stopColor="#42385F"/><Stop offset="1" stopColor="#19182F"/></RadialGradient>
        </Defs>
        <Circle cx="160" cy="160" r="148" fill="none" stroke="#D2B7E8" strokeOpacity=".12"/>
        <Circle cx="160" cy="160" r="120" fill="none" stroke="#E8C9EC" strokeOpacity=".25"/>
        <Circle cx="160" cy="160" r="96" fill="url(#orbGlow)"/>
        <Ellipse cx="160" cy="160" rx="141" ry="51" rotation="-27" origin="160,160" fill="none" stroke="#F5DDEB" strokeOpacity=".63" strokeWidth="1.6"/>
        <Ellipse cx="160" cy="160" rx="117" ry="33" rotation="28" origin="160,160" fill="none" stroke="#D9B7E7" strokeOpacity=".37"/>
        <Circle cx="77" cy="80" r="2" fill={gold}/><Circle cx="268" cy="210" r="2" fill={gold}/>
      </Svg>
    </Animated.View>
  </View>;
}

export default function HomeScreen() {
  const player = useAudioPlayer(null);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const nativeRecognitionAvailable = Platform.OS !== 'web' && !!requireOptionalNativeModule('ExpoSpeechRecognition');
  const [status, setStatus] = useState('Your companion is arriving…');
  const [visibleReply, setVisibleReply] = useState('');
  const [replyPage, setReplyPage] = useState(0);
  const [replyPageCount, setReplyPageCount] = useState(0);
  const [message, setMessage] = useState('');
  const [notes, setNotes] = useState<Message[]>([]);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showTyping, setShowTyping] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [volume] = useState(() => new Animated.Value(0));
  const heard = useRef('');
  const active = useRef(false);
  const busyRef = useRef(false);
  const tokenRef = useRef<string | null>(null);
  const greetStarted = useRef(false);
  const micPermissionReady = useRef(false);
  const speechRun = useRef(0);
  const speechQueue = useRef<SpeechQueue | null>(null);
  const speechIndex = useRef(-1);
  const completedIndex = useRef(-1);

  useEffect(() => {
    if (!nativeRecognitionAvailable) return;
    // Expo Go does not include this module; load it only after checking the native runtime.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const recognition = require('expo-speech-recognition').ExpoSpeechRecognitionModule as typeof import('expo-speech-recognition').ExpoSpeechRecognitionModule;
    const result = recognition.addListener('result', (event) => {
      const text = event.results.map((item) => item.transcript).join(' ').trim();
      if (text) { heard.current = text; setStatus(text); }
    });
    const meter = recognition.addListener('volumechange', (event) => {
      volume.setValue(Math.max(0, Math.min(1, (event.value + 2) / 12)));
    });
    const end = recognition.addListener('end', () => {
      setListening(false);
      volume.setValue(0);
      if (!active.current) return;
      const text = heard.current.trim();
      heard.current = '';
      if (text && tokenRef.current) void chat(text, tokenRef.current);
      else setStatus('I’m here. Touch the orb when you’re ready to talk.');
    });
    const error = recognition.addListener('error', (event) => {
      setListening(false);
      volume.setValue(0);
      if (event.error !== 'no-speech' && event.error !== 'aborted') setStatus('Could not hear you. Touch the orb to try again.');
    });
    return () => { result.remove(); meter.remove(); end.remove(); error.remove(); };
  // Recognition listeners are attached once for the current native runtime.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nativeRecognitionAvailable, volume]);

  useEffect(() => {
    getToken().then(value => {
      if (!value) { router.replace('/auth'); return; }
      setToken(value);
      tokenRef.current = value;
      active.current = true;
      api<{messages: Message[]}>('/messages', { token: value }).then(result => setNotes(result.messages)).catch(error => {
        if (error instanceof Error && error.message.includes('sign in')) { void saveToken(null); router.replace('/auth'); }
        else setStatus('Could not load previous messages');
      }).finally(() => {
        if (greetStarted.current) return;
        greetStarted.current = true;
        const greeting = 'Hi. What’s your Sun sign? We can start there, or explore what’s on your mind through astrology.';
        setNotes(previous => previous.length ? previous : [{ role: 'assistant', content: greeting }]);
        setStatus(greeting);
        void speak(greeting, value);
      });
    }).catch(() => router.replace('/auth'));
  // The welcome message is sent once after the saved session is loaded.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const subscription = player.addListener('playbackStatusUpdate', playback => {
      if (playback.didJustFinish && active.current) {
        const queue = speechQueue.current;
        if (!queue || completedIndex.current === speechIndex.current) return;
        completedIndex.current = speechIndex.current;
        if (speechIndex.current + 1 < queue.parts.length) void playSpeechPart(queue, speechIndex.current + 1);
        else {
          speechQueue.current = null;
          setSpeaking(false);
          setStatus('I’m listening…');
          void startListening();
        }
      }
    });
    return () => subscription.remove();
  // The player event handler uses the current session refs.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player]);

  function prepareSpeechPart(queue: SpeechQueue, index: number) {
    if (index >= queue.parts.length) return null;
    let pending = queue.audio.get(index);
    if (!pending) {
      pending = api<{ audio: string }>('/speech', { method: 'POST', body: { text: queue.parts[index] }, token: queue.credential });
      void pending.catch(() => {});
      queue.audio.set(index, pending);
    }
    return pending;
  }

  async function playSpeechPart(queue: SpeechQueue, index: number) {
    try {
      const pending = prepareSpeechPart(queue, index);
      if (!pending) return;
      const result = await pending;
      if (speechQueue.current?.run !== queue.run) return;
      if (Platform.OS === 'web') player.replace('data:audio/mpeg;base64,' + result.audio);
      else {
        const file = new File(Paths.cache, `astrovaani-reply-${queue.run}-${index}.mp3`);
        await file.write(result.audio, { encoding: 'base64' });
        if (speechQueue.current?.run !== queue.run) return;
        player.replace(file.uri);
      }
      speechIndex.current = index;
      completedIndex.current = -1;
      setVisibleReply(queue.parts[index]);
      setReplyPage(index + 1);
      setReplyPageCount(queue.parts.length);
      setThinking(false);
      setSpeaking(true);
      setStatus('Speaking');
      prepareSpeechPart(queue, index + 1);
      prepareSpeechPart(queue, index + 2);
      player.play();
    } catch {
      if (speechQueue.current?.run !== queue.run) return;
      speechQueue.current = null;
      setVisibleReply(queue.parts[Math.max(0, index)]);
      setReplyPage(Math.max(0, index) + 1);
      setThinking(false);
      setSpeaking(false);
      setStatus('Audio unavailable. Touch Tap to talk to reply.');
    }
  }

  async function startListening() {
    if (!active.current || busyRef.current) return;
    try {
      if (!nativeRecognitionAvailable) {
        if (!micPermissionReady.current) {
          const permission = await AudioModule.requestRecordingPermissionsAsync();
          if (!permission.granted) { setStatus('Microphone access is needed. Touch the orb to try again.'); return; }
          micPermissionReady.current = true;
        }
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        recorder.record();
        setListening(true);
        setStatus('I’m listening. Touch the orb when you finish.');
        return;
      }
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const recognition = require('expo-speech-recognition').ExpoSpeechRecognitionModule as typeof import('expo-speech-recognition').ExpoSpeechRecognitionModule;
      if (!micPermissionReady.current) {
        const permission = await recognition.requestPermissionsAsync();
        if (!permission.granted) { setStatus('Microphone access is needed. Touch the orb to try again.'); return; }
        micPermissionReady.current = true;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      heard.current = '';
      recognition.start({ lang: 'en-US', interimResults: true, continuous: false, volumeChangeEventOptions: { enabled: true, intervalMillis: 100 } });
      setListening(true);
      setStatus('I’m listening…');
    } catch { setStatus('Could not start listening. Touch the orb to try again.'); }
  }

  async function finishFallbackRecording() {
    try {
      await recorder.stop();
      setListening(false);
      if (!recorder.uri || !tokenRef.current) throw new Error('Recording unavailable');
      setThinking(true);
      setStatus('Understanding your voice…');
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
      const result = await api<{ text: string }>('/transcribe', { method: 'POST', body: { data, format: Platform.OS === 'web' ? 'webm' : 'm4a' }, token: tokenRef.current });
      if (result.text.trim()) await chat(result.text.trim(), tokenRef.current);
      else setStatus('I didn’t catch that. Touch the orb to try again.');
    } catch (cause) { setStatus(cause instanceof Error ? cause.message : 'Could not understand the recording.'); }
    finally { setThinking(false); }
  }

  async function speak(reply: string, credential: string) {
    const parts = splitForSpeech(reply);
    if (!parts.length) return;
    const queue: SpeechQueue = { run: ++speechRun.current, parts, audio: new Map(), credential };
    speechQueue.current = queue;
    speechIndex.current = -1;
    completedIndex.current = -1;
    setThinking(true);
    setVisibleReply('');
    setReplyPage(0);
    setReplyPageCount(parts.length);
    setStatus('Preparing voice…');
    prepareSpeechPart(queue, 0);
    prepareSpeechPart(queue, 1);
    try {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      await playSpeechPart(queue, 0);
    } catch {
      if (speechQueue.current?.run === queue.run) {
        speechQueue.current = null;
        setVisibleReply(parts[0]);
        setReplyPage(1);
        setThinking(false);
        setStatus('Audio unavailable. Tap to talk to continue.');
      }
    }
  }

  async function chat(value: string, credential = token) {
    if (!credential || busyRef.current) return;
    if (speechQueue.current) {
      speechRun.current += 1;
      speechQueue.current = null;
      player.pause();
      setSpeaking(false);
    }
    busyRef.current = true;
    setThinking(true);
    setVisibleReply('');
    setReplyPage(0);
    setReplyPageCount(0);
    setNotes(previous => [...previous, { role: 'user', content: value }]);
    setStatus('Reading the stars…');
    try {
      const result = await api<{reply: string}>('/chat', { method: 'POST', body: { message: value }, token: credential });
      setNotes(previous => [...previous, { role: 'assistant', content: result.reply }]);
      await speak(result.reply, credential);
    } catch (cause) {
      setNotes(previous => previous.slice(0, -1));
      setStatus(cause instanceof Error ? cause.message : 'Could not send message');
    } finally { setThinking(false); busyRef.current = false; }
  }
  function touchOrb() {
    active.current = true;
    if (speaking || speechQueue.current) {
      const queue = speechQueue.current;
      speechRun.current += 1;
      speechQueue.current = null;
      if (queue) {
        setVisibleReply(queue.parts[Math.max(0, speechIndex.current)]);
        setReplyPage(Math.max(0, speechIndex.current) + 1);
      }
      player.pause();
      setSpeaking(false);
      setThinking(false);
      busyRef.current = false;
    }
    if (listening && !nativeRecognitionAvailable) void finishFallbackRecording();
    else if (listening) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const recognition = require('expo-speech-recognition').ExpoSpeechRecognitionModule as typeof import('expo-speech-recognition').ExpoSpeechRecognitionModule;
      recognition.stop();
    }
    else void startListening();
  }
  function sendMessage() {
    const value = message.trim();
    if (!value) return;
    setMessage('');
    void chat(value);
  }
  const phase: VoicePhase = listening ? 'listening' : thinking ? 'thinking' : speaking ? 'speaking' : 'idle';
  const phaseLabel = phase === 'listening' ? 'Listening' : phase === 'thinking' ? 'Thinking' : phase === 'speaking' ? 'Speaking' : 'Ready to listen';
  const voiceLabel = speaking || speechQueue.current ? 'Interrupt' : listening ? nativeRecognitionAvailable ? 'Listening…' : 'Listening · Finish' : thinking ? 'Preparing…' : 'Talk Now';
  return <View style={s.root}><SafeAreaView style={s.safe}><KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <View style={s.header}>
      <Text style={s.brand}>✦  ASTROVAANI</Text>
      <View style={s.headerActions}>
        <Pressable accessibilityRole="button" accessibilityLabel={showHistory ? 'Close conversation history' : 'Open conversation history'} onPress={() => setShowHistory(value => !value)} style={s.headerButton}><Text style={s.headerButtonText}>{showHistory ? 'Close' : 'History'}</Text></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Open profile" onPress={() => router.push('/profile')} style={s.avatar}><Svg width={21} height={21} viewBox="0 0 24 24"><Circle cx="12" cy="8" r="3.4" fill="none" stroke={gold} strokeWidth="1.5"/><Path d="M5.5 20c.5-3.5 3-5.2 6.5-5.2s6 1.7 6.5 5.2" fill="none" stroke={gold} strokeWidth="1.5" strokeLinecap="round"/></Svg></Pressable>
      </View>
    </View>
    {showHistory ? <ScrollView style={s.flex} contentContainerStyle={s.historyContent}>
      <Text style={s.historyTitle}>Your conversation</Text>
      {notes.length === 0 ? <Text style={s.emptyHistory}>Your conversation will appear here.</Text> : notes.map((note, i) => <View key={note.id || i} style={[s.note, note.role === 'assistant' && s.assistantNote]}><Text style={s.noteRole}>{note.role === 'assistant' ? 'ASTROVAANI' : 'YOU'}</Text><Text style={s.noteText}>{note.content}</Text></View>)}
    </ScrollView> : <View style={s.stage}>
      <Text style={s.welcome}>Explore your stars, one conversation at a time.</Text>
      <Pressable onPress={touchOrb} accessibilityRole="button" accessibilityLabel={listening ? 'Finish speaking' : 'Talk to Astrovaani'} style={s.orbTouch}><CosmicOrb phase={phase} volume={volume}/></Pressable>
      <View style={s.liveText}>
        <View style={s.phaseRow}><View style={[s.phaseDot, phase === 'listening' && s.listeningDot]}/><Text style={s.phaseLabel}>{phaseLabel.toUpperCase()}</Text></View>
        <Text style={s.statusText} numberOfLines={2}>{status}</Text>
        {!!visibleReply && <View style={s.replyPage}><Text style={s.caption} numberOfLines={3}>{visibleReply}</Text>{replyPageCount > 1 && <Text style={s.replyCount}>{replyPage} / {replyPageCount}</Text>}</View>}
      </View>
    </View>}
    <View style={s.footer}>
      <View style={s.actionRow}>
        <Pressable accessibilityRole="button" accessibilityLabel={voiceLabel} onPress={touchOrb} disabled={thinking && !speechQueue.current} style={[s.voiceButton, listening && s.voiceListening, (speaking || speechQueue.current) && s.voiceInterrupt]}><View style={s.voiceDot}/><Text style={s.voiceButtonText}>{voiceLabel}</Text></Pressable>
        <Pressable accessibilityRole="button" onPress={() => setShowTyping(value => !value)} style={s.typeButton}><Text style={s.typeButtonText}>{showTyping ? 'Close typing' : 'Type instead'}</Text></Pressable>
      </View>
      {showTyping && <View style={s.inputBox}><TextInput autoFocus value={message} onChangeText={setMessage} onSubmitEditing={sendMessage} placeholder="Type your message" placeholderTextColor="#8E879C" style={s.input} returnKeyType="send"/><Pressable onPress={sendMessage} accessibilityLabel="Send message" style={s.send}><Text style={s.sendText}>↑</Text></Pressable></View>}
    </View>
  </KeyboardAvoidingView></SafeAreaView></View>;
}

const s = StyleSheet.create({
  root:{flex:1,backgroundColor:'#0A0917'},safe:{flex:1},flex:{flex:1},
  header:{height:66,paddingHorizontal:22,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  brand:{color:'#EEE6F3',fontSize:14,fontWeight:'700',letterSpacing:2},
  headerActions:{flexDirection:'row',alignItems:'center',gap:14},
  headerButton:{paddingVertical:10,paddingHorizontal:4},headerButtonText:{color:'#B7AEC5',fontSize:12},
  avatar:{height:38,width:38,borderRadius:19,borderWidth:1,borderColor:'#665776',backgroundColor:'#1E192D',alignItems:'center',justifyContent:'center'},
  stage:{flex:1,alignItems:'center',paddingHorizontal:24,paddingBottom:8,minHeight:0},
  welcome:{color:'#9992A9',fontSize:13,textAlign:'center',marginTop:8,marginBottom:2},
  orbTouch:{width:orbSize,height:orbSize,alignItems:'center',justifyContent:'center'},
  halo:{position:'absolute',backgroundColor:'#7D62AC',shadowColor:'#AF8AE7',shadowOpacity:.8,shadowRadius:44,elevation:13},
  liveText:{flex:1,minHeight:0,width:'100%',maxWidth:380,alignItems:'center',paddingHorizontal:4,marginTop:4},
  phaseRow:{flexDirection:'row',alignItems:'center',gap:8},phaseDot:{width:7,height:7,borderRadius:4,backgroundColor:'#A78DC6'},listeningDot:{backgroundColor:'#C8DCA8'},
  phaseLabel:{color:gold,fontSize:10,fontWeight:'700',letterSpacing:2.2},
  statusText:{color:'#AAA0BA',fontSize:13,lineHeight:19,textAlign:'center',marginTop:8},
  replyPage:{width:'100%',minHeight:78,alignItems:'center',justifyContent:'center',paddingHorizontal:8,marginTop:8},
  caption:{color:'#F0E8F3',fontSize:15,lineHeight:22,textAlign:'center'},
  replyCount:{color:'#786F8B',fontSize:10,marginTop:7},
  footer:{paddingHorizontal:24,paddingBottom:13,paddingTop:8,alignItems:'center',gap:9},
  actionRow:{alignItems:'center',justifyContent:'center',gap:1},
  voiceButton:{minWidth:190,height:50,borderRadius:25,backgroundColor:'#DAC09A',paddingHorizontal:22,flexDirection:'row',gap:9,alignItems:'center',justifyContent:'center'},
  voiceListening:{backgroundColor:'#D8E0B5'},voiceInterrupt:{backgroundColor:'#D77E84'},
  voiceDot:{width:7,height:7,borderRadius:4,backgroundColor:'#32253D'},
  voiceButtonText:{color:'#2B2334',fontSize:13,fontWeight:'700'},
  typeButton:{paddingVertical:10,paddingHorizontal:12},typeButtonText:{color:'#BBAECA',fontSize:11},
  inputBox:{height:48,width:'100%',backgroundColor:'#1D192B',borderWidth:1,borderColor:'#544763',borderRadius:24,flexDirection:'row',alignItems:'center',paddingLeft:17,paddingRight:5},
  input:{flex:1,color:'#F0E9F2',fontSize:14,height:'100%'},send:{width:38,height:38,borderRadius:19,backgroundColor:gold,alignItems:'center',justifyContent:'center'},sendText:{color:'#2B2334',fontSize:22,fontWeight:'700'},
  historyContent:{paddingHorizontal:24,paddingTop:28,paddingBottom:40,gap:12},historyTitle:{color:'#F2EAF4',fontSize:25,fontFamily:Platform.OS==='ios'?'Georgia':'serif',marginBottom:9},
  emptyHistory:{color:'#A9A0B7',fontSize:14,marginTop:20},note:{backgroundColor:'#191726',padding:17,borderRadius:16,borderWidth:1,borderColor:'#292438'},
  assistantNote:{borderColor:'#615074'},noteRole:{color:gold,fontSize:9,fontWeight:'700',letterSpacing:1.5,marginBottom:8},noteText:{color:'#E1DAE5',fontSize:14,lineHeight:21}
});
