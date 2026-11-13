import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, AppState, PanResponder, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const SIZE = 72;
const GREETINGS = [
  'Hi, I’m Ricey!',
  'Rooting for you!',
  'A little grain of joy!',
  'You make my day sprout!',
  'Sending a tiny leaf hug!',
  'Happy to grow with you!',
];
export default function FloatingRicey({ children, restoreHead, onPress, paused }: {
  children: React.ReactNode; restoreHead: React.ReactNode; onPress: () => void; paused: boolean;
}) {
  const insets = useSafeAreaInsets();
  const [area, setArea] = useState({ width: 0, height: 0 });
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const current = useRef(position);
  const origin = useRef(position);
  const moved = useRef(false);
  const placed = useRef(false);
  const [dragging, setDragging] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [overRemove, setOverRemove] = useState(false);
  const [talking, setTalking] = useState(true);
  const [greetingIndex, setGreetingIndex] = useState(0);
  const message = GREETINGS[greetingIndex];
  const [reduced, setReduced] = useState(false);
  const [active, setActive] = useState(AppState.currentState === 'active');
  const bob = useRef(new Animated.Value(0)).current;
  const clamp = (x: number, y: number) => ({
    x: Math.max(8, Math.min(x, area.width - SIZE - 8)),
    y: Math.max(insets.top + 8, Math.min(y, area.height - insets.bottom - SIZE - 8)),
  });
  const place = (x: number, y: number) => {
    const next = clamp(x, y); current.current = next; setPosition(next);
  };
  const dock = () => place(current.current.x + SIZE / 2 < area.width / 2 ? 8 : area.width - SIZE - 8,
    Math.min(current.current.y, area.height - insets.bottom - SIZE - 95));
  const inRemoveTarget = () => Math.hypot(current.current.x + SIZE / 2 - area.width / 2,
    current.current.y + SIZE / 2 - (area.height - insets.bottom - 48)) < 58;
  useEffect(() => {
    if (!area.width) return;
    place(placed.current ? current.current.x : area.width - SIZE - 16,
      placed.current ? current.current.y : area.height * 0.58);
    placed.current = true;
    dock();
  }, [area.width, area.height, insets.top, insets.bottom]);
  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (mounted) setReduced(value); });
    const motion = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    const state = AppState.addEventListener('change', value => setActive(value === 'active'));
    return () => { mounted = false; motion.remove(); state.remove(); };
  }, []);
  useEffect(() => {
    if (reduced || dragging || paused || hidden || !active) { bob.setValue(0); return; }
    const animation = Animated.loop(Animated.sequence([
      Animated.timing(bob, { toValue: -5, duration: 1400, useNativeDriver: true, isInteraction: false }),
      Animated.timing(bob, { toValue: 0, duration: 1400, useNativeDriver: true, isInteraction: false }),
    ]));
    animation.start();
    return () => animation.stop();
  }, [reduced, dragging, paused, hidden, active, bob]);
  useEffect(() => {
    if (paused || hidden || !active) return;
    setTalking(true);
    const hide = setTimeout(() => setTalking(false), 6000);
    const repeat = setInterval(() => {
      setGreetingIndex(index => (index + 1) % GREETINGS.length);
      setTalking(true);
    }, 45000);
    return () => { clearTimeout(hide); clearInterval(repeat); };
  }, [paused, hidden, active]);
  useEffect(() => {
    if (!talking) return;
    const timer = setTimeout(() => setTalking(false), 6000);
    return () => clearTimeout(timer);
  }, [talking]);
  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: () => { origin.current = current.current; moved.current = false; setDragging(true); setTalking(false); },
    onPanResponderMove: (_, gesture) => {
      if (Math.abs(gesture.dx) + Math.abs(gesture.dy) > 6) moved.current = true;
      if (moved.current) {
        place(origin.current.x + gesture.dx, origin.current.y + gesture.dy);
        setOverRemove(inRemoveTarget());
      }
    },
    onPanResponderRelease: () => {
      setDragging(false); setOverRemove(false);
      if (!moved.current) onPress();
      else if (inRemoveTarget()) { setHidden(true); setTalking(false); }
      else dock();
    },
    onPanResponderTerminate: () => { setDragging(false); setOverRemove(false); dock(); },
  }), [area.width, area.height, insets.top, insets.bottom, onPress]);
  const speechWidth = Math.min(190, area.width - 24);
  return <View pointerEvents="box-none" style={StyleSheet.absoluteFill} onLayout={event => setArea(event.nativeEvent.layout)}>
    {hidden && !paused && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Bring Ricey back"
      onPress={() => { dock(); setHidden(false); }} style={[styles.restore, { top: insets.top + 8 }]}>
      <View pointerEvents="none">{restoreHead}</View>
    </TouchableOpacity>}
    {area.width > 0 && !paused && !hidden && <>
      {dragging && <View pointerEvents="none" style={[styles.removeTarget, { left: area.width / 2 - 34, bottom: insets.bottom + 14,
        backgroundColor: overRemove ? '#dc2626' : '#35483d', transform: [{ scale: overRemove ? 1.15 : 1 }] }]}>
        <Text style={{ color: 'white', fontSize: 30 }}>×</Text>
        <Text style={styles.removeLabel}>{overRemove ? 'Release to hide' : 'Drag here to hide'}</Text>
      </View>}
      {talking && !dragging && <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${message} Open Ricey`} onPress={onPress}
        style={[styles.speech, { width: speechWidth, left: Math.max(12, Math.min(position.x - 80, area.width - speechWidth - 12)),
          ...(position.y > insets.top + 145 ? { bottom: area.height - position.y + 10 } : { top: position.y + SIZE + 10 }) }]}>
        <Text style={styles.message}>{message}</Text>
      </TouchableOpacity>}
      <View {...responder.panHandlers} accessible accessibilityRole="button" accessibilityLabel="Ricey, farm companion"
        accessibilityHint="Tap to open. Drag to either side, or onto the bottom X to hide." accessibilityActions={[{ name: 'activate', label: 'Open Ricey' }, { name: 'dismiss', label: 'Hide Ricey' }]}
        onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'dismiss') setHidden(true); else onPress(); }} style={[styles.position, { left: position.x, top: position.y }]}>
        <Animated.View pointerEvents="none" style={[styles.bubble, { transform: [{ translateY: bob }] }]}>{children}</Animated.View>
      </View>
    </>}
  </View>;
}
const styles = StyleSheet.create({
  restore: { position: 'absolute', right: 18, width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  removeTarget: { position: 'absolute', width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center' },
  removeLabel: { position: 'absolute', bottom: 76, width: 150, textAlign: 'center', color: 'white', backgroundColor: '#35483d', borderRadius: 10, padding: 6, fontSize: 12 },
  position: { position: 'absolute', width: SIZE, height: SIZE },
  bubble: { width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' },
  speech: { position: 'absolute', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: '#fffef7', borderColor: '#d8e5c6', borderWidth: 1, elevation: 3, shadowColor: '#183b21', shadowOpacity: 0.1, shadowRadius: 4, shadowOffset: { width: 0, height: 2 } },
  message: { color: '#243c2d', fontSize: 14, lineHeight: 20, textAlign: 'center' },
});
