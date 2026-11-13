import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, AppState, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import FloatingRicey from './FloatingRicey';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../hooks/useAuth';
import { useAlertsContext } from '../../context/AlertsContext';
import { diagnosticsApi } from '../../api/diagnostics';
import { analyticsApi } from '../../api/analytics';
import { getCurrentWeather, type CurrentWeather } from '../../api/weather';
import { COLORS, DISEASE_LABELS } from '../../utils/constants';
import type { LeafScan, DiseaseHotspot } from '../../types';

// Native shapes keep Ricey's face crisp even at header size.
export function RiceyCharacter({ size = 48 }: { size?: number }) {
  const [expression, setExpression] = useState<'smile' | 'blink' | 'happy' | 'wink'>('smile');
  const [reduceMotion, setReduceMotion] = useState(true);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (alive) setReduceMotion(value); });
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => { alive = false; listener.remove(); };
  }, []);
  useEffect(() => {
    setExpression('smile');
    if (reduceMotion) return;
    let step = 0;
    let reset: ReturnType<typeof setTimeout> | undefined;
    const timer = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      const next = (['blink', 'happy', 'wink'] as const)[step++ % 3];
      setExpression(next);
      reset = setTimeout(() => setExpression('smile'), next === 'blink' ? 180 : 1000);
    }, 4000);
    return () => { clearInterval(timer); if (reset) clearTimeout(reset); };
  }, [reduceMotion]);
  const leftClosed = expression === 'blink' || expression === 'happy';
  const rightClosed = leftClosed || expression === 'wink';
  return <View accessible accessibilityLabel="Ricey, a smiling rice grain with a golden rice stalk" style={{ width: size, height: size }}>
    <View style={{ position: 'absolute', left: '49%', top: '2%', width: '5%', height: '42%', backgroundColor: '#67943a', transform: [{ rotate: '18deg' }] }} />
    {[0, 1, 2].map(i => <React.Fragment key={i}>
      <View style={{ position: 'absolute', top: `${3 + i * 9}%`, left: `${35 + i * 3}%`, width: '18%', height: '11%', borderRadius: size, backgroundColor: '#e8b63e', transform: [{ rotate: '35deg' }] }} />
      <View style={{ position: 'absolute', top: `${5 + i * 9}%`, left: `${54 + i * 2}%`, width: '18%', height: '11%', borderRadius: size, backgroundColor: '#f5ce61', transform: [{ rotate: '-35deg' }] }} />
    </React.Fragment>)}
    <View style={{ position: 'absolute', bottom: '4%', left: '15%', width: '70%', height: '65%', backgroundColor: '#fff4cf', borderColor: '#dfb75c', borderWidth: 1.5, borderRadius: size * 0.3, transform: [{ rotate: '-6deg' }] }}>
      <View style={{ position: 'absolute', left: '23%', top: leftClosed ? '42%' : '35%', width: leftClosed ? '15%' : '9%', height: leftClosed ? '4%' : '14%', backgroundColor: '#244c32', borderRadius: size, transform: [{ rotate: expression === 'happy' ? '-15deg' : '0deg' }] }} />
      <View style={{ position: 'absolute', right: '23%', top: rightClosed ? '42%' : '35%', width: rightClosed ? '15%' : '9%', height: rightClosed ? '4%' : '14%', backgroundColor: '#244c32', borderRadius: size, transform: [{ rotate: expression === 'happy' ? '15deg' : '0deg' }] }} />
      <View style={{ position: 'absolute', left: '36%', top: '54%', width: '28%', height: expression === 'happy' ? '24%' : '19%', backgroundColor: expression === 'happy' ? '#244c32' : 'transparent', borderBottomWidth: 2, borderColor: '#244c32', borderRadius: size }} />
      <View style={{ position: 'absolute', left: '12%', top: '55%', width: '16%', height: '10%', backgroundColor: '#f4b49a', borderRadius: size }} />
      <View style={{ position: 'absolute', right: '12%', top: '55%', width: '16%', height: '10%', backgroundColor: '#f4b49a', borderRadius: size }} />
    </View>
    <View style={{ position: 'absolute', bottom: '2%', right: '2%', width: '32%', height: '22%', backgroundColor: '#4c914f', borderTopLeftRadius: size, borderBottomRightRadius: size, transform: [{ rotate: '-20deg' }] }} />
  </View>;
}

export default function Ricey({ onNavigate }: { onNavigate: (route: string) => void }) {
  const [open, setOpen] = useState(false);
  const [topic, setTopic] = useState('Farm updates');
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(false);
  const [scans, setScans] = useState<LeafScan[] | null>(null);
  const [hotspots, setHotspots] = useState<DiseaseHotspot[] | null>(null);
  const [weather, setWeather] = useState<CurrentWeather | null>(null);
  const { user } = useAuth();
  const { alerts, unreadCount } = useAlertsContext();

  const insets = useSafeAreaInsets();
  useEffect(() => {
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') setRevision(value => value + 1);
    }, 60000);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') setRevision(value => value + 1);
    });
    return () => { clearInterval(timer); subscription.remove(); };
  }, []);
  useEffect(() => {

    let active = true;
    setLoading(true);
    setScans(null); setHotspots(null); setWeather(null);
    Promise.allSettled([
      diagnosticsApi.getScanHistory(), analyticsApi.getHotspots(),
      user?.municipality ? getCurrentWeather(user.municipality) : Promise.reject(new Error('No municipality')),
    ]).then(([s, h, w]) => {
      if (!active) return;
      if (s.status === 'fulfilled') setScans(s.value.filter(scan => scan.reporter_username === user?.username).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)));
      if (h.status === 'fulfilled') setHotspots(h.value.filter(spot => spot.is_active && spot.scan.reporter_username === user?.username));
      if (w.status === 'fulfilled') setWeather(w.value);
      setLoading(false);
    });
    return () => { active = false; };
  }, [open, revision, user?.username, user?.municipality]);
  const go = (route: string) => { setOpen(false); onNavigate(route); };
  const latest = scans?.[0];
  const update = alerts.find(alert => !alert.is_read);
  const message = topic === 'Weather'
    ? weather ? `Here’s the weather for ${user?.municipality}: ${weather.description}, ${weather.temperature}°C, ${weather.humidity}% humidity, and wind ${weather.windSpeed} km/h (${weather.windDirection}).\n\nRain: ${weather.precipitation} mm.\nObserved: ${weather.observedAt.replace('T', ' ')} (Philippine time).\n\nSource: Open-Meteo. These are municipality conditions; your field may differ.`
      : 'I couldn’t get the weather right now. Check your connection and your municipality in Profile, then tap Refresh.'
    : topic === 'Leaf tips'
      ? 'For a useful scan, photograph one rice leaf clearly and straight, in good light. Keep the leaf in focus and avoid shadows.\n\nYou can capture a new photo or upload one, add field observations, then submit for analysis. If the result suggests disease, use the report option to contact your Agri-Kagawad and MAO.'
      : topic === 'Explore'
        ? 'I can help you find your way!\n\nScan: photograph a leaf and submit it for analysis.\nMap: view farm locations and reported hotspots.\nAlerts: read updates from your agricultural office.\nProfile: review your account and farm information.'
        : `${hotspots === null ? 'I couldn’t load your farm reports. Tap Refresh to try again.' : hotspots.length ? `You have ${hotspots.length} active report(s) linked to your scans. Open the map to review them.` : 'There are no active reports linked to your scans. Keep checking your field; this does not confirm that every plant is healthy.'}\n\n${scans === null ? 'Your scan history is unavailable right now.' : latest ? `Your latest scan (${new Date(latest.created_at).toLocaleDateString()}) shows ${DISEASE_LABELS[latest.detected_disease] ?? latest.detected_disease}, with ${Math.round(latest.confidence_score * 100)}% model confidence. Review the result before deciding what to do next.` : 'No scans yet. Let’s start with a clear rice leaf photo!'}${update ? `\n\nLatest unread alert: ${update.title}\n${update.message}` : ''}`;
  return <>
    <FloatingRicey paused={open} onPress={() => setOpen(true)} restoreHead={<RiceyCharacter size={44} />}>
      <RiceyCharacter size={68} />
    </FloatingRicey>
    <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
      <View style={[styles.page, { paddingTop: insets.top + 12, paddingBottom: insets.bottom }]}>
        <View style={styles.heading}><Text style={styles.title}>Ricey · Your farm companion</Text><TouchableOpacity accessibilityRole="button" accessibilityLabel="Close Ricey" onPress={() => setOpen(false)} style={styles.close}><Text style={styles.name}>Close</Text></TouchableOpacity></View>
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.welcome}><RiceyCharacter size={110} /><Text style={styles.greeting}>Hi, I’m Ricey!</Text><Text style={styles.subtitle}>A little grain, here to help you grow.</Text></View>
          <View style={styles.topics}>{['Farm updates', 'Weather', 'Leaf tips', 'Explore'].map(item => <TouchableOpacity key={item} accessibilityRole="button" accessibilityState={{ selected: topic === item }} onPress={() => setTopic(item)} style={[styles.chip, topic === item && styles.selected]}><Text style={styles.name}>{item}</Text></TouchableOpacity>)}</View>
          <View style={styles.bubble}><Text style={styles.bubbleTitle}>{topic}</Text>{loading && (topic === 'Weather' || topic === 'Farm updates') ? <ActivityIndicator color={COLORS.primary} /> : <Text style={styles.message}>{message}</Text>}</View>
          <TouchableOpacity disabled={loading} onPress={() => setRevision(value => value + 1)} accessibilityRole="button" style={styles.refresh}><Text style={styles.name}>{loading ? 'Checking your updates…' : 'Refresh updates'}</Text></TouchableOpacity>
          <Text style={styles.bubbleTitle}>Let’s do something</Text>
          <View style={styles.topics}>{[['Scan a leaf', 'Report'], ['Open map', 'Map'], [`Alerts${unreadCount ? ` (${unreadCount})` : ''}`, 'Alerts'], ['My profile', 'Profile']].map(([label, route]) => <TouchableOpacity key={route} accessibilityRole="button" onPress={() => go(route)} style={styles.chip}><Text style={styles.name}>{label}</Text></TouchableOpacity>)}</View>
        </ScrollView>
      </View>
    </Modal>
  </>;
}
const styles = StyleSheet.create({
  launcher: { alignItems: 'center', minWidth: 52 }, name: { color: COLORS.primary, fontSize: 12, fontWeight: '800' },
  dot: { position: 'absolute', right: 3, top: 1, width: 9, height: 9, borderRadius: 5, backgroundColor: COLORS.danger },
  page: { flex: 1, backgroundColor: '#f7faf3' }, heading: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, gap: 8 },
  title: { flex: 1, fontSize: 16, fontWeight: '800', color: COLORS.primary }, close: { padding: 14 }, content: { padding: 22, gap: 18, paddingBottom: 40 },
  welcome: { alignItems: 'center', paddingVertical: 10 }, greeting: { fontSize: 28, fontWeight: '800', color: COLORS.primary, marginTop: 8 }, subtitle: { color: COLORS.textSecondary, marginTop: 6 },
  topics: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, chip: { backgroundColor: 'white', borderWidth: 1, borderColor: '#dbe6cf', borderRadius: 18, paddingHorizontal: 15, paddingVertical: 13 }, selected: { backgroundColor: '#e4efcd', borderColor: '#6e963e' },
  bubble: { backgroundColor: 'white', borderRadius: 22, borderTopLeftRadius: 4, padding: 20, borderWidth: 1, borderColor: '#e2e8da', gap: 12 }, bubbleTitle: { color: COLORS.primary, fontSize: 16, fontWeight: '800' }, message: { color: COLORS.textPrimary, fontSize: 15, lineHeight: 24 }, refresh: { alignSelf: 'center', padding: 12 },
});
