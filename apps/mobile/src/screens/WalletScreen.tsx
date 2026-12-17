import * as Clipboard from "expo-clipboard";
import { collection, doc, onSnapshot, query, where } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Linking, Pressable, ScrollView, Text, View } from "react-native";
import {
  encodePlayerReference,
  formatCents,
  openSeasons,
  toCents,
  type CreditLedgerEntry,
  type FamilyMember,
  type LedgerReason,
  type Membership,
  type Organization,
  type Payment,
  type SeasonEnrolment,
  type SessionSeries,
} from "@fsp/shared";
import { useAuth } from "../auth/AuthProvider";
import { Button, Card, colors, styles } from "../components/ui";
import { db, functions } from "../firebase";

const enrolInSeason = httpsCallable<{ seriesId: string; memberId?: string }, { enrolmentId: string; sessions: number }>(functions, "enrolInSeason");

const REASON_LABEL: Record<LedgerReason, string> = {
  topup: "Top-up",
  booking: "Drop-in session",
  season: "Training season",
  refund: "Refund to wallet",
  admin_adjust: "Adjusted by the organization",
  purchase: "Old credit pack",
};

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" });

/**
 * One wallet per organization for the whole family, in dollars. The account
 * holder tops it up on the org's Zeffy form; drop-ins and kids training
 * seasons for anyone in the family are paid from it. Everything listens live,
 * so a top-up shows here as soon as the payment is applied.
 */
export function WalletScreen() {
  const { authUser, profile } = useAuth();
  const uid = authUser?.uid;
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [orgs, setOrgs] = useState<Record<string, Organization>>({});
  const [ledger, setLedger] = useState<CreditLedgerEntry[] | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [enrolments, setEnrolments] = useState<SeasonEnrolment[]>([]);
  const [family, setFamily] = useState<FamilyMember[]>([]);
  const [orgId, setOrgId] = useState<string | null>(null);
  const [seasons, setSeasons] = useState<SessionSeries[]>([]);
  const [topUpCents, setTopUpCents] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) return;
    const unsubs = [
      onSnapshot(query(collection(db, "memberships"), where("userId", "==", uid)), (s) => setMemberships(s.docs.map((d) => d.data() as Membership))),
      onSnapshot(query(collection(db, "creditLedger"), where("userId", "==", uid)), (s) =>
        setLedger(s.docs.map((d) => ({ ...(d.data() as CreditLedgerEntry), id: d.id }))),
      ),
      onSnapshot(query(collection(db, "payments"), where("userId", "==", uid)), (s) => setPayments(s.docs.map((d) => ({ ...(d.data() as Payment), id: d.id })))),
      onSnapshot(query(collection(db, "seasonEnrolments"), where("userId", "==", uid)), (s) => setEnrolments(s.docs.map((d) => d.data() as SeasonEnrolment))),
      onSnapshot(collection(db, "users", uid, "family"), (s) => setFamily(s.docs.map((d) => ({ ...(d.data() as FamilyMember), id: d.id })))),
    ];
    return () => unsubs.forEach((u) => u());
  }, [uid]);

  // Name, Zeffy link and top-up amounts of each org the household belongs to.
  const orgIds = memberships.map((m) => m.orgId).sort().join(",");
  useEffect(() => {
    const ids = orgIds ? orgIds.split(",") : [];
    const unsubs = ids.map((id) =>
      onSnapshot(doc(db, "organizations", id), (s) => s.exists() && setOrgs((prev) => ({ ...prev, [id]: { ...(s.data() as Organization), id } }))),
    );
    if (ids.length && (!orgId || !ids.includes(orgId))) setOrgId(ids[0]);
    return () => unsubs.forEach((u) => u());
  }, [orgIds]);

  useEffect(() => {
    setTopUpCents(null);
    if (!orgId) return;
    return onSnapshot(query(collection(db, "sessionSeries"), where("orgId", "==", orgId), where("type", "==", "training")), (s) =>
      setSeasons(s.docs.map((d) => ({ ...(d.data() as SessionSeries), id: d.id }))),
    );
  }, [orgId]);

  const balances = useMemo(() => {
    const b: Record<string, number> = {};
    for (const e of ledger ?? []) if (typeof e.amountCents === "number") b[e.orgId] = (b[e.orgId] ?? 0) + e.amountCents;
    return b;
  }, [ledger]);

  // Tell the player when a top-up lands while the Wallet is open.
  const seenTopUps = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!ledger) return;
    const topUps = ledger.filter((e) => e.reason === "topup");
    if (seenTopUps.current) {
      const fresh = topUps.filter((e) => !seenTopUps.current!.has(e.id)).reduce((n, e) => n + (e.amountCents ?? 0), 0);
      if (fresh > 0) {
        setNotice(`${formatCents(fresh)} added to your wallet. Thanks for your payment!`);
        setTopUpCents(null);
      }
    }
    seenTopUps.current = new Set(topUps.map((e) => e.id));
  }, [ledger]);

  if (!uid || !profile) return null;

  if (memberships.length === 0) {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.scroll}>
        <Text style={styles.title}>Wallet</Text>
        <Text style={styles.subtitle}>Join an organization on the Organizations tab, then top up your wallet here.</Text>
      </ScrollView>
    );
  }

  const org = orgId ? orgs[orgId] : undefined;
  const balance = orgId ? balances[orgId] ?? 0 : 0;
  const history = (ledger ?? []).filter((e) => e.orgId === orgId && typeof e.amountCents === "number").sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const inReview = payments.filter((p) => p.orgId === orgId && p.status === "needs_review");
  const topUps = org?.topUpAmountsCad ?? [];
  const people = [{ id: undefined as string | undefined, name: `${profile.firstName} (you)` }, ...family.map((m) => ({ id: m.id as string | undefined, name: m.firstName }))];
  const enrolledIn = (seriesId: string, memberId?: string) => enrolments.some((e) => e.seriesId === seriesId && (e.memberId ?? undefined) === memberId);
  const seasonsOpen = openSeasons(seasons, new Date());

  function paySeason(s: SessionSeries, person: { id?: string; name: string }) {
    const price = toCents(s.seasonPriceCad!);
    const who = person.id ? person.name : "you";
    Alert.alert("Pay from wallet", `Enrol ${who} in ${s.title} for ${formatCents(price)}? It's taken from your wallet now.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Pay",
        onPress: async () => {
          setBusy(`${s.id}_${person.id ?? "me"}`);
          try {
            const res = await enrolInSeason({ seriesId: s.id, ...(person.id ? { memberId: person.id } : {}) });
            setNotice(`Enrolled ${who} in ${s.title}: ${res.data.sessions} upcoming classes booked.`);
          } catch (err) {
            Alert.alert("Could not enrol", err instanceof Error ? err.message : "Please try again.");
          } finally {
            setBusy(null);
          }
        },
      },
    ]);
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.scroll}>
      <Text style={styles.title}>Wallet</Text>

      {notice && (
        <Pressable onPress={() => setNotice(null)} style={[styles.card, { backgroundColor: "#e8f5ec", borderColor: "#b7e1c4" }]}>
          <Text style={{ color: "#1a6b37", fontWeight: "600" }}>{notice}</Text>
        </Pressable>
      )}

      {/* Balance per organization; tap one to top up or see its history. */}
      {memberships.map((m) => (
        <Pressable key={m.orgId} onPress={() => setOrgId(m.orgId)}>
          <View style={[styles.card, styles.row, m.orgId === orgId && { borderColor: colors.primary, borderWidth: 2 }]}>
            <Text style={{ fontSize: 16, fontWeight: "600", flex: 1 }}>{orgs[m.orgId]?.name ?? m.orgId}</Text>
            <Text style={{ fontSize: 22, fontWeight: "700" }}>{ledger ? formatCents(balances[m.orgId] ?? 0) : "…"}</Text>
          </View>
        </Pressable>
      ))}
      <Text style={styles.subtitle}>One wallet for your whole family. It pays for drop-ins and training seasons for anyone in your family, never expires, and works only at the organization you paid.</Text>

      {inReview.map((p) => (
        <Card key={p.id}>
          <Text style={{ fontWeight: "600" }}>Payment of {formatCents(toCents(p.amountCad))} is being checked</Text>
          <Text style={styles.subtitle}>We couldn't match it automatically. {org?.name ?? "The organization"} will review it and add it to your wallet.</Text>
        </Card>
      ))}

      <Text style={styles.h2}>Top up</Text>
      {!org?.zeffyFormUrl || topUps.length === 0 ? (
        <Text style={styles.subtitle}>{org?.name ?? "This organization"} hasn't set up online top-ups yet.</Text>
      ) : (
        <>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {topUps.map((cad) => {
              const cents = toCents(cad);
              const on = topUpCents === cents;
              return (
                <Pressable key={cad} onPress={() => setTopUpCents(on ? null : cents)} style={[styles.chip, { paddingHorizontal: 18, paddingVertical: 10 }, on && styles.chipOn]}>
                  <Text style={{ fontSize: 17, fontWeight: "600", color: on ? "#fff" : colors.text }}>{formatCents(cents)}</Text>
                </Pressable>
              );
            })}
          </View>
          {topUpCents !== null && (
            <PaySteps
              key={topUpCents}
              cents={topUpCents}
              reference={encodePlayerReference({ userId: uid, orgId: orgId!, kind: "topup", itemId: String(topUpCents) })}
              formUrl={org.zeffyFormUrl}
            />
          )}
        </>
      )}

      {seasonsOpen.length > 0 && (
        <>
          <Text style={styles.h2}>Training seasons</Text>
          <Text style={styles.subtitle}>Paid once from your wallet. It books every upcoming class of the season.</Text>
          {seasonsOpen.map((s) => {
            const price = toCents(s.seasonPriceCad!);
            return (
              <Card key={s.id}>
                <View style={styles.row}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 16, fontWeight: "600" }}>{s.title}</Text>
                    <Text style={styles.subtitle}>{s.sport} · {shortDate(s.startsOn)} to {shortDate(s.endsOn!)}</Text>
                  </View>
                  <Text style={{ fontSize: 18, fontWeight: "700" }}>{formatCents(price)}</Text>
                </View>
                {balance < price && <Text style={styles.subtitle}>Top up {formatCents(price - balance)} more to enrol.</Text>}
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  {people.map((person) => {
                    const enrolled = enrolledIn(s.id, person.id);
                    const key = `${s.id}_${person.id ?? "me"}`;
                    return (
                      <Pressable
                        key={key}
                        disabled={enrolled || balance < price || busy !== null}
                        onPress={() => paySeason(s, person)}
                        style={[styles.chip, (enrolled || balance < price) && { opacity: 0.6 }]}
                      >
                        <Text style={{ color: colors.text }}>
                          {busy === key ? "Enrolling…" : enrolled ? `${person.name} · enrolled` : `Enrol ${person.name}`}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </Card>
            );
          })}
        </>
      )}

      <Text style={styles.h2}>History</Text>
      {history.length === 0 && <Text style={styles.subtitle}>Nothing yet.</Text>}
      {history.map((e) => (
        <View key={e.id} style={[styles.row, { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: "#e3e5e8" }]}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 15 }}>{REASON_LABEL[e.reason] ?? e.reason}</Text>
            <Text style={styles.label}>{shortDate(e.createdAt)}{e.note ? ` · ${e.note}` : ""}</Text>
          </View>
          <Text style={{ fontSize: 16, fontWeight: "600", color: e.amountCents > 0 ? "#1a6b37" : colors.text }}>
            {e.amountCents > 0 ? "+" : ""}{formatCents(e.amountCents)}
          </Text>
        </View>
      ))}
    </ScrollView>
  );
}

/**
 * Zeffy can't pre-fill a form answer from a link, so the player copies their
 * reference and pastes it into the form's "Player reference" question.
 */
function PaySteps({ cents, reference, formUrl }: { cents: number; reference: string; formUrl: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    await Clipboard.setStringAsync(reference);
    setCopied(true);
  }

  async function copyAndOpen() {
    await copy();
    try {
      await Linking.openURL(formUrl);
    } catch {
      Alert.alert("Could not open Zeffy", "Your reference is copied. Open the organization's payment page in your browser.");
    }
  }

  return (
    <View style={[styles.card, { backgroundColor: "#f0f5ff", borderColor: "#c9dafc", gap: 10 }]}>
      <Text style={{ fontWeight: "600" }}>Top up {formatCents(cents)}</Text>
      <Text style={styles.subtitle}>1. Copy your player reference. It tells us whose wallet to top up.</Text>
      <View style={[styles.row, { backgroundColor: "#fff", borderRadius: 8, borderWidth: 1, borderColor: colors.border, padding: 10 }]}>
        <Text selectable style={{ flex: 1, fontFamily: "monospace", fontSize: 13 }}>{reference}</Text>
        <Pressable onPress={copy} accessibilityRole="button">
          <Text style={{ color: colors.primary, fontWeight: "600" }}>{copied ? "Copied" : "Copy"}</Text>
        </Pressable>
      </View>
      <Text style={styles.subtitle}>
        2. On Zeffy, choose the {formatCents(cents)} top-up and paste the reference into the Player reference question. You can set the optional tip to $0.
      </Text>
      <Text style={styles.subtitle}>3. Come back here. The money usually shows up within a minute, and always within 15 minutes.</Text>
      <Button title="Copy reference and open Zeffy" onPress={copyAndOpen} />
    </View>
  );
}
