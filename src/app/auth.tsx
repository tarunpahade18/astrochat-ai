import { useEffect, useState } from 'react';
import * as AppleAuthentication from 'expo-apple-authentication';
import { router } from 'expo-router';
import { ImageBackground, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, saveToken } from '@/lib/api';
import { hasSeenOnboarding } from '@/lib/onboarding';

const ink='#0c0718', gold='#ffcf93';

export default function AuthScreen(){
 const [mode,setMode]=useState<'signin'|'signup'>('signin');
 const [name,setName]=useState('');const [email,setEmail]=useState('');const [password,setPassword]=useState('');
 const [busy,setBusy]=useState(false);const [error,setError]=useState('');
 const [appleAvailable,setAppleAvailable]=useState(false);
 useEffect(()=>{if(Platform.OS==='ios') void AppleAuthentication.isAvailableAsync().then(setAppleAvailable).catch(()=>setAppleAvailable(false));},[]);
 async function submit(){
 if(busy)return;setBusy(true);setError('');
 try{const result=await api<{token:string}>('/auth/'+mode,{method:'POST',body:{name,email,password}});await saveToken(result.token);
 // Hard paywall: router.replace((await hasSeenOnboarding()) ? '/paywall' : '/onboarding');
 router.replace((await hasSeenOnboarding()) ? '/' : '/onboarding');}
 catch(cause){setError(cause instanceof Error?cause.message:'Could not sign in');}finally{setBusy(false);}
 }
 async function signInWithApple(){
 if(busy)return;setBusy(true);setError('');
 try{
 const credential=await AppleAuthentication.signInAsync({requestedScopes:[AppleAuthentication.AppleAuthenticationScope.FULL_NAME,AppleAuthentication.AppleAuthenticationScope.EMAIL]});
 if(!credential.identityToken)throw new Error('Apple did not return an identity token.');
 const result=await api<{token:string}>('/auth/apple',{method:'POST',body:{identityToken:credential.identityToken}});
 await saveToken(result.token);
 // Hard paywall: router.replace((await hasSeenOnboarding()) ? '/paywall' : '/onboarding');
 router.replace((await hasSeenOnboarding()) ? '/' : '/onboarding');
 }catch(cause){if(cause instanceof Error&&'code' in cause&&cause.code==='ERR_REQUEST_CANCELED')return;setError(cause instanceof Error?cause.message:'Apple sign-in failed');}
 finally{setBusy(false);}
 }
 return <ImageBackground source={require('@/assets/images/oracle.png')} resizeMode="cover" style={s.background} imageStyle={s.art}>
 <View style={s.tint}/><SafeAreaView style={s.safe}><KeyboardAvoidingView style={s.flex} behavior={Platform.OS==='ios'?'padding':undefined}>
 <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
 <View style={s.brandMark}><Text style={s.star}>✦</Text></View><Text style={s.brand}>ASTROVAANI</Text><Text style={s.brandCaption}>A LITTLE MAGIC IS WAITING</Text>
 <View style={s.card}><Text style={s.eyebrow}>✧  YOUR COSMIC SPACE  ✧</Text><Text style={s.heading}>{mode==='signin'?'Welcome back':'Begin your journey'}</Text><Text style={s.subtitle}>Your space to reflect, explore, and connect.</Text>
 {mode==='signup'&&<TextInput style={s.input} placeholder="Your name" placeholderTextColor="#a997ae" value={name} onChangeText={setName} autoCapitalize="words"/>}
 <TextInput style={s.input} placeholder="Email address" placeholderTextColor="#a997ae" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address"/>
 <TextInput style={s.input} placeholder="Password" placeholderTextColor="#a997ae" value={password} onChangeText={setPassword} secureTextEntry/>
 {!!error&&<Text style={s.error}>{error}</Text>}
 <Pressable style={s.button} onPress={submit} disabled={busy}><Text style={s.buttonText}>{busy?'OPENING YOUR COSMIC SPACE...':mode==='signin'?'SIGN IN':'CREATE ACCOUNT'}</Text></Pressable>
 {appleAvailable&&<><Text style={s.or}>OR</Text><AppleAuthentication.AppleAuthenticationButton buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE} buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE} cornerRadius={15} style={s.appleButton} onPress={()=>{void signInWithApple();}} /></>}
 <Pressable onPress={()=>{setError('');setMode(mode==='signin'?'signup':'signin')}}><Text style={s.switch}>{mode==='signin'?'New to Astrovaani? Create an account':'Already have an account? Sign in'}</Text></Pressable>
 </View><Text style={s.foot}>✦  GUIDED BY THE STARS  ✦</Text>
 </ScrollView></KeyboardAvoidingView></SafeAreaView></ImageBackground>;
}

const s=StyleSheet.create({background:{flex:1,backgroundColor:ink},art:{opacity:.62},tint:{...StyleSheet.absoluteFill,backgroundColor:'rgba(10,5,20,.50)'},safe:{flex:1},flex:{flex:1},scroll:{flexGrow:1,justifyContent:'center',paddingHorizontal:23,paddingVertical:28},brandMark:{alignSelf:'center',width:53,height:53,borderRadius:27,borderWidth:1,borderColor:'#d8a66e',backgroundColor:'rgba(30,13,43,.86)',alignItems:'center',justifyContent:'center'},star:{color:gold,fontSize:29},brand:{color:'#ffe2bc',textAlign:'center',fontSize:14,fontWeight:'700',letterSpacing:4,marginTop:11},brandCaption:{color:'#d9b9db',textAlign:'center',fontSize:8,letterSpacing:2.7,marginTop:6,marginBottom:31},card:{padding:22,borderRadius:25,backgroundColor:'rgba(19,10,31,.93)',borderWidth:1,borderColor:'#805182'},eyebrow:{color:gold,textAlign:'center',fontSize:9,letterSpacing:2},heading:{color:'#fff1e7',fontFamily:Platform.OS==='ios'?'Georgia':'serif',fontSize:34,textAlign:'center',marginTop:16},subtitle:{color:'#c5aecb',fontSize:12,textAlign:'center',marginTop:7,marginBottom:25},input:{height:54,borderColor:'#63436d',borderWidth:1,backgroundColor:'#241631',borderRadius:15,color:'#fff3f1',paddingHorizontal:16,marginBottom:12,fontSize:13},error:{color:'#ffb5b5',fontSize:12,marginBottom:12},button:{height:53,borderRadius:16,backgroundColor:gold,alignItems:'center',justifyContent:'center',marginTop:5,shadowColor:'#ffcf93',shadowOpacity:.25,shadowRadius:12,elevation:4},buttonText:{color:'#301b37',fontWeight:'700',letterSpacing:1.7,fontSize:11},or:{color:'#bba9c5',textAlign:'center',fontSize:11,marginVertical:15},appleButton:{height:53,width:'100%'},switch:{color:'#edc9ea',textAlign:'center',marginTop:21,fontSize:12},foot:{color:'#d8b0d3',textAlign:'center',letterSpacing:2.5,fontSize:9,marginTop:27}});

