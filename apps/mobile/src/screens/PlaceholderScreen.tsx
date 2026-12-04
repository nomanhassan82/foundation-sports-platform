import { StyleSheet, Text, View } from "react-native";

export function PlaceholderScreen({ title, note }: { title: string; note: string }) {
  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.note}>{note}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, padding: 24, justifyContent: "center" },
  title: { fontSize: 24, fontWeight: "600", marginBottom: 8 },
  note: { fontSize: 15, color: "#5b6270", lineHeight: 22 },
});
