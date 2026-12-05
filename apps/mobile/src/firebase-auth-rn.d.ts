// @firebase/auth ships getReactNativePersistence only in its React Native build
// (resolved by Metro through the "react-native" export condition), but its
// package "types" entry points at the web typings. This declares it for TypeScript.
import type { Persistence } from "@firebase/auth";

declare module "@firebase/auth" {
  export function getReactNativePersistence(storage: {
    getItem(key: string): Promise<string | null>;
    setItem(key: string, value: string): Promise<void>;
    removeItem(key: string): Promise<void>;
  }): Persistence;
}
