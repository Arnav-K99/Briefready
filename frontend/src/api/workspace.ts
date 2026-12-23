const storageKey = 'briefready.workspace.v1';

export const browserWorkspace = {
  uid: 'browser',
  getToken() {
    let token = localStorage.getItem(storageKey);
    if (!token) {
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      token = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
      localStorage.setItem(storageKey, token);
    }
    return token;
  },
};

export type Workspace = typeof browserWorkspace;
