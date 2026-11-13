import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, AppState, Linking, StyleSheet, Text,
  TouchableOpacity, View,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import OryzaLogo from '../common/OryzaLogo';
import { COLORS } from '../../utils/constants';

export type LeafPhoto = {
  uri: string;
  width: number;
  height: number;
  base64?: string | null;
  fileName?: string | null;
};

type Props = {
  onCapture: (photo: LeafPhoto) => void;
  onUpload: () => Promise<void>;
  onClose: () => void;
};

export default function LeafCamera({ onCapture, onUpload, onClose }: Props) {
  const camera = useRef<CameraView>(null);
  const busy = useRef(false);
  const askedPermission = useRef(false);
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  const [appState, setAppState] = useState(AppState.currentState);
  const [ready, setReady] = useState(false);
  const [working, setWorking] = useState(false);
  const [cameraError, setCameraError] = useState(false);
  const [cameraKey, setCameraKey] = useState(0);
  const focused = useIsFocused();
  const insets = useSafeAreaInsets();
  const active = focused && appState === 'active';

  useEffect(() => {
    const subscription = AppState.addEventListener('change', setAppState);
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (active) void getPermission().catch(() => setCameraError(true));
  }, [active, getPermission]);

  const allowCamera = async () => {
    try {
      if (permission?.canAskAgain === false) await Linking.openSettings();
      else await requestPermission();
    } catch {
      Alert.alert('Camera Unavailable', 'Please enable camera access in Settings, or upload a leaf image.');
    }
  };

  useEffect(() => {
    if (active && permission && !askedPermission.current) {
      askedPermission.current = true;
      if (!permission.granted && permission.canAskAgain) {
        void requestPermission().catch(() => setCameraError(true));
      }
    }
  }, [active, permission, requestPermission]);

  useEffect(() => {
    setReady(false);
  }, [active, cameraKey]);

  const capture = async () => {
    if (!camera.current || !ready || busy.current || !active) return;
    busy.current = true;
    setWorking(true);
    try {
      const photo = await camera.current.takePictureAsync({ quality: 0.8, base64: true });
      if (!photo?.uri) throw new Error('No photo returned');
      onCapture({ ...photo, fileName: `leaf_${Date.now()}.jpg` });
    } catch {
      Alert.alert('Capture Failed', 'Please try again, or upload a clear photo of your rice leaf.');
    } finally {
      busy.current = false;
      setWorking(false);
    }
  };

  const upload = async () => {
    if (busy.current) return;
    busy.current = true;
    setWorking(true);
    try {
      await onUpload();
    } catch {
      Alert.alert('Upload Unavailable', 'Could not open this image. Please try another photo.');
    } finally {
      busy.current = false;
      setWorking(false);
    }
  };

  return (
    <View style={styles.container}>
      {active && permission?.granted && !cameraError && (
        <CameraView
          key={cameraKey}
          ref={camera}
          style={StyleSheet.absoluteFill}
          facing="back"
          mode="picture"
          onCameraReady={() => setReady(true)}
          onMountError={() => { setReady(false); setCameraError(true); }}
        />
      )}

      <View style={[styles.top, { paddingTop: insets.top + 12 }]}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onClose} disabled={working} style={styles.back}
            accessibilityRole="button" accessibilityLabel="Close scanner">
            <Ionicons name="arrow-back" size={25} color="white" />
          </TouchableOpacity>
          <Text style={styles.title}>Scan a rice leaf</Text>
          <OryzaLogo size={36} />
        </View>
        <View style={styles.guide}>
          <Ionicons name="information-circle-outline" size={21} color="#86efac" />
          <View style={styles.guideCopy}>
            <Text style={styles.guideTitle}>Must be clear and straight</Text>
            <Text style={styles.guideText}>Keep one rice leaf in the frame. Hold steady in good light.</Text>
          </View>
        </View>
      </View>

      <View style={styles.viewfinderRow} pointerEvents="box-none">
        <View style={styles.sideShade} />
        <View style={styles.viewfinder} pointerEvents="box-none">
          <View pointerEvents="none" style={[styles.corner, styles.topLeft]} />
          <View pointerEvents="none" style={[styles.corner, styles.topRight]} />
          <View pointerEvents="none" style={[styles.corner, styles.bottomLeft]} />
          <View pointerEvents="none" style={[styles.corner, styles.bottomRight]} />
          {!permission || (!ready && permission.granted && !cameraError) ? (
            <View style={styles.message}>
              <ActivityIndicator color="white" />
              <Text style={styles.messageText}>Opening camera…</Text>
            </View>
          ) : (!permission.granted || cameraError) ? (
            <View style={styles.message}>
              <Ionicons name="camera-outline" size={38} color="white" />
              <Text style={styles.messageText}>
                {cameraError ? 'Camera unavailable. Try again or upload an image.'
                  : 'Allow camera access to scan a leaf, or upload an image below.'}
              </Text>
              <TouchableOpacity style={styles.permissionButton} onPress={() => {
                if (cameraError && permission.granted) {
                  setCameraError(false);
                  setCameraKey(value => value + 1);
                } else void allowCamera();
              }} accessibilityRole="button">
                <Text style={styles.permissionText}>
                  {cameraError && permission.granted ? 'Retry camera'
                    : permission.canAskAgain ? 'Allow camera' : 'Open Settings'}
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
        <View style={styles.sideShade} />
      </View>

      <View style={styles.bottom}>
        <Text style={styles.frameHint}>Position the leaf inside the frame</Text>
        <View style={styles.controls}>
          <TouchableOpacity style={styles.upload} onPress={upload} disabled={working}
            accessibilityRole="button" accessibilityLabel="Upload image">
            <Ionicons name="images-outline" size={27} color="white" />
            <Text style={styles.controlLabel}>Upload image</Text>
          </TouchableOpacity>
          <View style={styles.captureGroup}>
            <TouchableOpacity
              style={[styles.shutter, (!ready || working || !active || cameraError) && styles.disabled]}
              onPress={capture} disabled={!ready || working || !active || cameraError}
              accessibilityRole="button" accessibilityLabel="Capture leaf photo">
              {working ? <ActivityIndicator color={COLORS.primary} /> : <View style={styles.shutterInner} />}
            </TouchableOpacity>
            <Text style={styles.controlLabel}>Capture</Text>
          </View>
          <View style={styles.controlSpacer} />
        </View>
        <Text style={styles.footer}>Capture or upload to continue to your report</Text>
      </View>
    </View>
  );
}

const SHADE = 'rgba(3, 20, 14, 0.72)';
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#071c14' },
  top: { backgroundColor: SHADE, paddingHorizontal: 20, paddingBottom: 22 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  back: { width: 40, height: 44, justifyContent: 'center' },
  title: { flex: 1, color: 'white', fontSize: 21, fontWeight: '800', textAlign: 'center' },
  guide: { marginTop: 20, padding: 14, borderRadius: 16, backgroundColor: 'rgba(22, 82, 51, 0.8)',
    borderWidth: 1, borderColor: 'rgba(134, 239, 172, 0.3)', flexDirection: 'row', alignItems: 'center', gap: 10 },
  guideCopy: { flex: 1 },
  guideTitle: { color: 'white', fontWeight: '800', fontSize: 15 },
  guideText: { color: '#dcfce7', fontSize: 12, lineHeight: 18, marginTop: 4 },
  viewfinderRow: { flex: 1, flexDirection: 'row' },
  sideShade: { width: '9%', backgroundColor: SHADE },
  viewfinder: { flex: 1, minHeight: 140, justifyContent: 'center', alignItems: 'center' },
  corner: { position: 'absolute', width: 34, height: 34, borderColor: '#4ade80' },
  topLeft: { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 14 },
  topRight: { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 14 },
  bottomLeft: { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 14 },
  bottomRight: { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 14 },
  message: { alignItems: 'center', gap: 12, padding: 20 },
  messageText: { color: 'white', textAlign: 'center', fontSize: 14, lineHeight: 21 },
  permissionButton: { backgroundColor: COLORS.primary, borderRadius: 12, paddingHorizontal: 18, paddingVertical: 12 },
  permissionText: { color: 'white', fontWeight: '700' },
  bottom: { backgroundColor: SHADE, paddingHorizontal: 24, paddingTop: 18, paddingBottom: 38 },
  frameHint: { color: '#dcfce7', fontSize: 12, textAlign: 'center', marginBottom: 22 },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  upload: { flex: 1, alignItems: 'center', gap: 9, paddingVertical: 12 },
  controlLabel: { color: 'white', fontWeight: '700', fontSize: 12, textAlign: 'center' },
  captureGroup: { alignItems: 'center', gap: 9, marginHorizontal: 14 },
  shutter: { width: 76, height: 76, borderRadius: 38, borderWidth: 4, borderColor: '#86efac',
    alignItems: 'center', justifyContent: 'center', backgroundColor: 'white' },
  shutterInner: { width: 58, height: 58, borderRadius: 29, backgroundColor: 'white', borderWidth: 2, borderColor: '#d1fae5' },
  disabled: { opacity: 0.45 },
  controlSpacer: { flex: 1 },
  footer: { color: '#bbd4c6', textAlign: 'center', fontSize: 11, marginTop: 22 },
});
