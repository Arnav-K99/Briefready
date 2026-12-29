import { localWorkspaceUser, sharedWorkspace } from '../../api/workspace';
import { initializeApp } from 'firebase/app';
import { browserLocalPersistence, connectAuthEmulator, indexedDBLocalPersistence, initializeAuth as createAuth } from 'firebase/auth';

const env = import.meta.env;
const emulatorUrl = env.VITE_FIREBASE_AUTH_EMULATOR_URL;
const projectId = env.VITE_FIREBASE_PROJECT_ID;
const apiKey = env.VITE_FIREBASE_API_KEY;
const authDomain = env.VITE_FIREBASE_AUTH_DOMAIN;

function initializeAuth() {
  if (!projectId || !apiKey || (!authDomain && !emulatorUrl)) return null;
  if (emulatorUrl && (
    !projectId.startsWith('demo-') || !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(emulatorUrl)
  )) {
    throw new Error('Use a demo Firebase project and a loopback URL for the Auth Emulator.');
  }
  if (projectId.startsWith('demo-') && !emulatorUrl) {
    throw new Error('Set the Auth Emulator URL for the demo Firebase project.');
  }
  const auth = createAuth(initializeApp({ projectId, apiKey, authDomain }), {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence],
  });
  if (emulatorUrl) connectAuthEmulator(auth, emulatorUrl, { disableWarnings: true });
  return auth;
}

export const firebaseAuth = sharedWorkspace ? null : initializeAuth();

export function isCurrentWorkspace(uid: string) {
  return sharedWorkspace ? uid === localWorkspaceUser.uid : firebaseAuth?.currentUser?.uid === uid;
}
