import React from 'react';
import { StyleSheet, Platform, Pressable, View, Text } from 'react-native';
import type { BottomTabBarButtonProps } from '@react-navigation/bottom-tabs';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../hooks/useAuth';
import { COLORS, ROLES } from '../utils/constants';
import OryzaLogo from '../components/common/OryzaLogo';
import Ricey from '../components/common/Ricey';
import { useAlertsContext } from '../context/AlertsContext';

// Screens
import HomeScreen from '../screens/farmer/HomeScreen';
import MapScreen from '../screens/farmer/MapScreen';
import AlertsScreen from '../screens/farmer/AlertsScreen';
import ProfileScreen from '../screens/farmer/ProfileScreen';
import SubmitReportScreen from '../screens/common/SubmitReportScreen';
import AdminDashboardScreen from '../screens/mao/AdminDashboardScreen';

export type MainTabParamList = {
  Home: undefined;
  Map: { focusHotspotId?: number } | undefined;
  Report: undefined;   // every role can submit a scan
  Alerts: undefined;
  Profile: undefined;
};

const Tab = createBottomTabNavigator<MainTabParamList>();

type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

const TAB_ICONS: Record<string, { active: IoniconName; inactive: IoniconName }> = {
  Home: { active: 'leaf', inactive: 'leaf-outline' },
  Map: { active: 'map', inactive: 'map-outline' },
  Report: { active: 'document-text', inactive: 'document-text-outline' },
  Alerts: { active: 'notifications', inactive: 'notifications-outline' },
  Profile: { active: 'person', inactive: 'person-outline' },
};

function ScannerTabButton({
  onPress, onLongPress, accessibilityLabel, accessibilityState, testID,
}: BottomTabBarButtonProps) {
  const selected = accessibilityState?.selected;
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || 'Scan rice leaf'}
      accessibilityState={accessibilityState}
      testID={testID}
      style={({ pressed }) => [styles.scanTab, pressed && styles.scanPressed]}
    >
      <View style={[styles.scanCircle, selected && styles.scanCircleActive]}>
        <View pointerEvents="none" style={styles.scanEmblem}>
          <Ionicons name="scan-outline" size={46} color={COLORS.primary} style={styles.scanFrame} />
          <OryzaLogo size={26} />
        </View>
      </View>
      <Text style={[styles.scanLabel, selected && styles.scanLabelActive]}>Scan</Text>
    </Pressable>
  );
}

export default function MainTabs() {
  const { user } = useAuth();
  const { unreadCount } = useAlertsContext();
  const insets = useSafeAreaInsets();
  const role = user?.role;

  const bottomInset = Math.max(insets.bottom, Platform.OS === 'ios' ? 16 : 8);
  const tabHeight = 58 + bottomInset;

  return (
    <Tab.Navigator
      layout={({ children, navigation }) => (
        <View style={{ flex: 1 }}>
          {children}
          <Ricey onNavigate={route => navigation.navigate(route as keyof MainTabParamList)} />
        </View>
      )}
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: COLORS.tabActive,
        tabBarInactiveTintColor: COLORS.tabInactive,
        tabBarStyle: {
          backgroundColor: COLORS.white,
          borderTopColor: COLORS.border,
          borderTopWidth: 1,
          paddingBottom: bottomInset,
          paddingTop: 6,
          height: tabHeight,
          elevation: 8,
          shadowColor: '#12301c',
          shadowOffset: { width: 0, height: -3 },
          shadowOpacity: 0.05,
          shadowRadius: 8,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '700',
          letterSpacing: 0.1,
        },
        tabBarIcon: ({ focused, color, size }) => {
          const icons = TAB_ICONS[route.name] || { active: 'ellipse', inactive: 'ellipse-outline' };
          const iconName = focused ? icons.active : icons.inactive;
          return (
            <View>
              <Ionicons name={iconName} size={size} color={color} />
              {route.name === 'Alerts' && unreadCount > 0 && (
                <View pointerEvents="none" style={styles.notificationDot} />
              )}
            </View>
          );
        },
      })}
    >
      {/* MAO_ADMIN gets dashboard as Home */}
      {role === ROLES.MAO_ADMIN ? (
        <Tab.Screen
          name="Home"
          component={AdminDashboardScreen}
          options={{ tabBarLabel: 'Dashboard' }}
        />
      ) : (
        <Tab.Screen name="Home" component={HomeScreen} />
      )}

      <Tab.Screen name="Map" component={MapScreen} />

      {/* All roles can capture and submit a leaf diagnostic scan. */}
      <Tab.Screen
        name="Report"
        component={SubmitReportScreen}
        options={{
          tabBarLabel: 'Scan',
          tabBarButton: (props) => <ScannerTabButton {...props} />,
        }}
      />

      <Tab.Screen
        name="Alerts"
        component={AlertsScreen}
        options={{
          tabBarAccessibilityLabel: unreadCount > 0
            ? `Alerts, ${unreadCount} unread notifications`
            : 'Alerts',
        }}
      />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  );
}

const styles = StyleSheet.create({
  notificationDot: {
    position: 'absolute',
    top: -1,
    right: -3,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: COLORS.danger,
    borderWidth: 2,
    borderColor: COLORS.white,
  },
  scanTab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-start',
    marginTop: -28,
    height: 80,
  },
  scanPressed: { opacity: 0.75, transform: [{ scale: 0.96 }] },
  scanCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: COLORS.white,
    borderWidth: 3,
    borderColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: COLORS.primaryDark,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.22,
    shadowRadius: 5,
    elevation: 6,
  },
  scanCircleActive: { borderColor: COLORS.primaryDark },
  scanEmblem: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center' },
  scanFrame: { position: 'absolute' },
  scanLabel: { marginTop: 4, fontSize: 11, fontWeight: '700', color: COLORS.tabInactive },
  scanLabelActive: { color: COLORS.tabActive },
});
