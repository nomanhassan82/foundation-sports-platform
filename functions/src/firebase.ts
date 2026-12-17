import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";

initializeApp();

export const db = getFirestore();
export const messaging = getMessaging();
export const REGION = "northamerica-northeast1"; // Montréal, the closest Canadian region with Cloud Functions

export const nowIso = () => new Date().toISOString();
