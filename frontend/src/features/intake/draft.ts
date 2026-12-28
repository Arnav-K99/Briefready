import { create } from 'zustand';

export const requestLimit = 20_000;
export const documentLimit = 3;
export const documentByteLimit = 64 * 1024;

export const samples = [
  {
    name: 'Neighbourhood Market',
    buttonLabel: 'Neighbourhood Market',
    text: 'I want a simple, welcoming website for our neighbourhood market. Visitors should be able to browse local vendors, see their products and get in touch with them. The site should work well on phones and be ready before the summer campaign. We do not want it to go offline, even during busy periods.',
  },
  {
    name: 'Vendor directory conflict',
    buttonLabel: 'Vendor directory',
    text: 'Build a public vendor directory for our neighbourhood market. Every visitor must see each vendor’s personal phone number on the public profile. Personal phone numbers must remain private and must never appear on the public profile.',
  },
] as const;

export type Sample = typeof samples[number];

export interface SourceDocument {
  id: string;
  name: string;
  size: number;
  text: string;
}

export const useDraft = create<{
  request: string;
  sample: Sample | null;
  documents: SourceDocument[];
  setRequest: (request: string) => void;
  loadSample: (sample: Sample) => void;
  useSampleAsDraft: () => void;
  addDocuments: (documents: SourceDocument[]) => void;
  removeDocument: (id: string) => void;
  clear: () => void;
}>((set) => ({
  request: '',
  sample: null,
  documents: [],
  setRequest: (request) => set({ request, sample: null }),
  loadSample: (sample) => set({ request: sample.text, sample, documents: [] }),
  useSampleAsDraft: () => set({ sample: null }),
  addDocuments: (documents) => set((state) => ({
    documents: [...state.documents, ...documents],
    sample: documents.length ? null : state.sample,
  })),
  removeDocument: (id) => set((state) => ({ documents: state.documents.filter((document) => document.id !== id) })),
  clear: () => set({ request: '', sample: null, documents: [] }),
}));

export async function readDocuments(files: File[], existing: SourceDocument[]) {
  const documents: SourceDocument[] = [];
  const errors: string[] = [];
  const ids = new Set(existing.map((document) => document.id));

  for (const file of files) {
    const id = JSON.stringify([file.name, file.size, file.lastModified]);
    if (ids.has(id)) {
      errors.push(`${file.name} is already attached.`);
    } else if (existing.length + documents.length >= documentLimit) {
      errors.push(`Attach up to ${documentLimit} documents at a time.`);
      break;
    } else if (!file.name.toLowerCase().endsWith('.txt') || file.size > documentByteLimit) {
      errors.push(`${file.name} needs to be a .txt file of 64 KB or less.`);
    } else {
      try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
        if (!text.trim() || text.includes('\0')) {
          errors.push(`${file.name} needs to contain plain text.`);
          continue;
        }
        documents.push({ id, name: file.name, size: file.size, text });
        ids.add(id);
      } catch {
        errors.push(`Save ${file.name} as UTF-8 plain text and try again.`);
      }
    }
  }

  return { documents, errors };
}
