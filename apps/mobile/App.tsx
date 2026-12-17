import { StatusBar } from "expo-status-bar";
import { useState } from "react";
import { ActivityIndicator, Pressable, SafeAreaView, StyleSheet, Text, View } from "react-native";
import { AuthProvider, useAuth } from "./src/auth/AuthProvider";
import { OrganizationsScreen } from "./src/screens/OrganizationsScreen";
import { PlaceholderScreen } from "./src/screens/PlaceholderScreen";
import { ProfileScreen } from "./src/screens/ProfileScreen";
import { ProfileSetupScreen } from "./src/screens/ProfileSetupScreen";
import { SignInScreen } from "./src/screens/SignInScreen";

// The five tabs from the business case. Home, Sessions and Wallet are
// placeholders that the next pull requests replace.
const TABS = [
  { key: "home", label: "Home" },
  { key: "orgs", label: "Organizations" },
  { key: "sessions", label: "Sessions" },
  { key: "wallet", label: "Wallet" },
  { key: "profile", label: "Profile" },
] as const;

type TabKey = (typeof TABS)[number]["key"];

export default function App() {
  return (
    <AuthProvider>
      <Root />
      <StatusBar style="auto" />
    </AuthProvider>
  );
}

function Root() {
  const { authUser, profile } = useAuth();
  if (authUser === undefined || (authUser && profile === undefined)) {
    return (
      <View style={[styles.container, { justifyContent: "center" }]}>
        <ActivityIndicator />
      </View>
    );
  }
  if (!authUser) return <SignInScreen />;
  if (!profile) return <ProfileSetupScreen />;
  return <Tabs />;
}

function Tabs() {
  const [tab, setTab] = useState<TabKey>("home");
  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.content}>
        {tab === "home" && <PlaceholderScreen title="Home" note="Sponsor banner, upcoming sessions, Book session and Join organization." />}
        {tab === "orgs" && <OrganizationsScreen />}
        {tab === "sessions" && <PlaceholderScreen title="Sessions" note="Drop-in sessions and kids training seasons; book for yourself or a family member." />}
        {tab === "wallet" && <PlaceholderScreen title="Wallet" note="Credits per organization, buy a 5 or 10 pack on Zeffy, history." />}
        {tab === "profile" && <ProfileScreen />}
      </View>
      <View style={styles.tabBar}>
        {TABS.map((t) => (
          <Pressable key={t.key} onPress={() => setTab(t.key)} style={styles.tab} accessibilityRole="tab" accessibilityState={{ selected: t.key === tab }}>
            <Text style={[styles.tabLabel, t.key === tab && styles.tabActive]}>{t.label}</Text>
          </Pressable>
        ))}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#f6f7f9" },
  content: { flex: 1 },
  tabBar: { flexDirection: "row", borderTopWidth: 1, borderTopColor: "#e3e5e8", backgroundColor: "#fff" },
  tab: { flex: 1, paddingVertical: 12, alignItems: "center" },
  tabLabel: { fontSize: 12, color: "#5b6270" },
  tabActive: { color: "#1f6feb", fontWeight: "600" },
});
