import { StatusBar } from "expo-status-bar";
import { useState } from "react";
import { Pressable, SafeAreaView, StyleSheet, Text, View } from "react-native";
import { PlaceholderScreen } from "./src/screens/PlaceholderScreen";

// The five tabs from the business case. Each screen is a placeholder that the
// next pull requests replace, in the wireframe order: Home, Organizations,
// Sessions (list, detail, booking), Wallet, Profile.
const TABS = [
  { key: "home", label: "Home", note: "Sponsor banner, upcoming sessions, Book session and Join organization." },
  { key: "orgs", label: "Organizations", note: "Search and filter organizations, view a profile and join." },
  { key: "sessions", label: "Sessions", note: "Drop-in sessions and kids training seasons; book and cancel." },
  { key: "wallet", label: "Wallet", note: "Credits per organization, buy a 5 or 10 pack on Zeffy, history." },
  { key: "profile", label: "Profile", note: "Personal info, organizations, kid profiles, notifications." },
] as const;

type TabKey = (typeof TABS)[number]["key"];

export default function App() {
  const [tab, setTab] = useState<TabKey>("home");
  const current = TABS.find((t) => t.key === tab)!;

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.content}>
        <PlaceholderScreen title={current.label} note={current.note} />
      </View>
      <View style={styles.tabBar}>
        {TABS.map((t) => (
          <Pressable key={t.key} onPress={() => setTab(t.key)} style={styles.tab} accessibilityRole="tab" accessibilityState={{ selected: t.key === tab }}>
            <Text style={[styles.tabLabel, t.key === tab && styles.tabActive]}>{t.label}</Text>
          </Pressable>
        ))}
      </View>
      <StatusBar style="auto" />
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
