import AsyncStorage from "@react-native-async-storage/async-storage";
import { initializeApp } from "firebase/app";
// Imported from @firebase/auth (not firebase/auth) so TypeScript and Metro pick
// the React Native build, which is the one that has getReactNativePersistence.
import { getReactNativePersistence, initializeAuth } from "@firebase/auth";
import { getFirestore } from "firebase/firestore";
import { getFunctions } from "firebase/functions";

// Fill these from Firebase console > Project settings > Your apps.
// EXPO_PUBLIC_* variables are inlined at build time (see .env.example).
const app = initializeApp({
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY ?? "demo-key",
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID ?? "demo-fsp",
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET,
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
});

// Keeps players signed in between app launches.
export const auth = initializeAuth(app, { persistence: getReactNativePersistence(AsyncStorage) });
export const db = getFirestore(app);
export const functions = getFunctions(app, "northamerica-northeast1");
