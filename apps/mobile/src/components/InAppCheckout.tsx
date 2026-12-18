import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import { ActivityIndicator, Modal, Pressable, SafeAreaView, Text, View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { formatCents } from "@fsp/shared";
import { colors, styles } from "./ui";

/**
 * Zeffy has no API to take a card payment, and no link that pre-fills a form
 * answer. So the org's Zeffy form opens inside the app (never the browser), and
 * a small script fills the "Player reference" answer for the player. If the
 * script can't find the question (Zeffy changed its page), the reference stays
 * on screen with a Copy button as a fallback.
 *
 * The Wallet closes this sheet by itself once the top-up lands in the ledger.
 */
export function InAppCheckout({ visible, cents, reference, formUrl, onClose }: {
  visible: boolean;
  cents: number;
  reference: string;
  formUrl: string;
  onClose: () => void;
}) {
  const [filled, setFilled] = useState(false);
  const [finished, setFinished] = useState(false);
  const [copied, setCopied] = useState(false);

  function onMessage(e: WebViewMessageEvent) {
    try {
      const msg = JSON.parse(e.nativeEvent.data) as { type?: string };
      if (msg.type === "filled") setFilled(true);
      if (msg.type === "finished") setFinished(true);
    } catch {
      // Messages from the Zeffy page itself; not ours.
    }
  }

  async function copy() {
    await Clipboard.setStringAsync(reference);
    setCopied(true);
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: "#fff" }}>
        <View style={[styles.row, { padding: 14, borderBottomWidth: 1, borderBottomColor: colors.border }]}>
          <Text style={{ fontSize: 17, fontWeight: "600" }}>Top up {formatCents(cents)}</Text>
          <Pressable onPress={onClose} accessibilityRole="button" hitSlop={10}>
            <Text style={{ color: colors.primary, fontWeight: "600", fontSize: 16 }}>{finished ? "Done" : "Close"}</Text>
          </Pressable>
        </View>

        <View style={{ padding: 12, gap: 6, backgroundColor: finished ? "#e8f5ec" : "#f0f5ff" }}>
          {finished ? (
            <Text style={{ color: "#1a6b37" }}>Payment sent. Your wallet updates in about a minute, and this closes by itself when it does.</Text>
          ) : (
            <>
              <Text style={styles.subtitle}>
                The {formatCents(cents)} top-up is added to your cart for you. Check out to pay. {filled ? "Your player reference is filled in for you." : "Paste your player reference into the Player reference question."} You can set the optional tip to $0.
              </Text>
              {!filled && (
                <View style={[styles.row, { backgroundColor: "#fff", borderRadius: 8, borderWidth: 1, borderColor: colors.border, padding: 8 }]}>
                  <Text selectable style={{ flex: 1, fontFamily: "monospace", fontSize: 12 }}>{reference}</Text>
                  <Pressable onPress={copy} accessibilityRole="button">
                    <Text style={{ color: colors.primary, fontWeight: "600" }}>{copied ? "Copied" : "Copy"}</Text>
                  </Pressable>
                </View>
              )}
            </>
          )}
        </View>

        {visible && (
          <WebView
            source={{ uri: formUrl }}
            injectedJavaScript={checkoutScript(reference, cents)}
            onMessage={onMessage}
            startInLoadingState
            renderLoading={() => <ActivityIndicator style={{ marginTop: 40 }} color={colors.primary} />}
            // Keep card checks (3-D Secure) and any popups inside this sheet.
            setSupportMultipleWindows={false}
            javaScriptCanOpenWindowsAutomatically={false}
            sharedCookiesEnabled
            style={{ flex: 1 }}
          />
        )}
      </SafeAreaView>
    </Modal>
  );
}

/**
 * Runs inside the Zeffy page. Zeffy shows its questions step by step, so it
 * keeps watching the page and:
 * - hides the other "Wallet top-up $Y" items on a shared form, adds the
 *   chosen one to the cart and stops its quantity going above 1, so only the
 *   amount picked in the app can be chosen (the server still rejects a
 *   mismatched amount as a backup);
 * - fills any empty text box labelled like "Player reference", set the way
 *   React expects so Zeffy sees it.
 */
function checkoutScript(reference: string, cents: number): string {
  return `
(function () {
  var REF = ${JSON.stringify(reference)};
  var CENTS = ${JSON.stringify(cents)};
  var TOPUP = /top[\\s-]*up\\D{0,6}\\$\\s*(\\d[\\d,]*(?:\\.\\d{1,2})?)/i;
  // Distinct top-up amounts (in cents) named in a piece of text. Zeffy repeats
  // an item's name in its description, so count amounts, not mentions.
  var amountsIn = function (t) {
    var re = new RegExp(TOPUP.source, "gi"), m, seen = {};
    while ((m = re.exec(t))) seen[Math.round(parseFloat(m[1].replace(/,/g, "")) * 100)] = 1;
    return Object.keys(seen).map(Number);
  };
  // Widen to the item's whole card (title, stepper and Add to cart): the
  // largest ancestor that still names only this one amount.
  var cardOf = function (el) {
    var card = el;
    while (card.parentElement && card.parentElement !== document.body && amountsIn(card.parentElement.textContent || "").length === 1) card = card.parentElement;
    return card;
  };
  var preselected = false;
  var preselect = function (card) {
    if (preselected) return;
    var buttons = [].slice.call(card.querySelectorAll("button, [role=button]"));
    var add = buttons.filter(function (b) { return /add to cart/i.test(b.textContent || ""); })[0];
    var steppers = buttons.filter(function (b) { return b !== add && (b.textContent || "").trim().length <= 1; });
    var plus = steppers.filter(function (b) { return /\\+|increase|increment|plus|add/i.test((b.textContent || "") + " " + (b.getAttribute("aria-label") || "")); })[0] || steppers[1];
    if (!plus || !add) return;
    preselected = true;
    plus.click();
    setTimeout(function () {
      add.click();
      // One top-up per payment: stop the quantity from going above 1.
      plus.style.pointerEvents = "none";
      plus.style.opacity = "0.3";
      plus.setAttribute("disabled", "true");
    }, 400);
  };
  var hideOtherAmounts = function () {
    var all = document.querySelectorAll("body *");
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (el.children.length > 2) continue;
      var found = amountsIn(el.textContent || "");
      if (found.length !== 1) continue;
      var card = cardOf(el);
      if (found[0] === CENTS) preselect(card);
      else if (card.style.display !== "none") card.style.display = "none";
    }
  };
  var post = function (type) { window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({ type: type })); };
  var labelOf = function (el) {
    var parts = [el.getAttribute("aria-label"), el.getAttribute("placeholder"), el.getAttribute("name")];
    if (el.id) { var l = document.querySelector('label[for="' + el.id + '"]'); if (l) parts.push(l.textContent); }
    var by = el.getAttribute("aria-labelledby");
    if (by) by.split(" ").forEach(function (id) { var n = document.getElementById(id); if (n) parts.push(n.textContent); });
    var p = el.parentElement;
    for (var i = 0; i < 4 && p; i++, p = p.parentElement) {
      var t = (p.textContent || "").trim();
      if (t && t.length < 200) { parts.push(t); break; }
    }
    return parts.filter(Boolean).join(" ");
  };
  var setValue = function (el) {
    var proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, REF);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
  };
  var tick = function () {
    try { hideOtherAmounts(); } catch (e) {}
    var boxes = document.querySelectorAll('input[type="text"], input:not([type]), textarea');
    for (var i = 0; i < boxes.length; i++) {
      var el = boxes[i];
      if (/player\\s*ref|reference/i.test(labelOf(el))) {
        if (el.value !== REF && (!el.value || el.dataset.fspFilled === "1")) {
          setValue(el);
          el.dataset.fspFilled = "1";
        }
        if (el.value === REF) post("filled");
      }
    }
    if (/thank you for your (payment|purchase|order)|payment (is )?(confirmed|successful)/i.test(document.body ? document.body.innerText : "")) post("finished");
  };
  setInterval(tick, 800);
  new MutationObserver(tick).observe(document.documentElement, { childList: true, subtree: true });
  tick();
})();
true;
`;
}
