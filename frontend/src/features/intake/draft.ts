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
    name: 'Cedar & Clay',
    buttonLabel: 'Cedar & Clay',
    text: `We need a US online shop for handmade mugs, bowls and planters. Customers buy as guests in USD. The studio owner manages products, stock and orders.

Homepage and catalog
Show featured pottery. Let shoppers browse by category, search by name and filter to in-stock items. Product pages show photos, dimensions, care instructions, prices and stock by glaze and size. Shoppers must select a variant before adding it to the cart.

Cart and checkout
Let shoppers change quantities and remove items. Validate stock and calculate the total before checkout. Collect an email and US shipping address. Show shipping and applicable tax before redirecting to Stripe Checkout. Shipping costs $8 and is free for merchandise subtotals of $75 or more.

Orders and shipping
Only after Stripe confirms payment, create one paid order, deduct stock and email a receipt with the order number and items. Keep the cart for failed payments. The owner signs in to publish or unpublish products, adjust stock and mark orders shipped. Email tracking details once the owner adds a tracking number to a paid order.

Acceptance checks
Block sold-out variants. Duplicate payment notifications must produce one order and one stock deduction. A $75 subtotal qualifies for free shipping. Mobile checkout must offer the same fields and totals as desktop.

Open decision
We still need to choose a shipping carrier. Tracking numbers will be entered manually at launch.`,
  },
  {
    name: 'Oakbridge Tutoring',
    buttonLabel: 'Oakbridge Tutoring',
    text: `We run after-school maths and science classes for grades 6–10. Parents need to find classes, enrol children and view sessions. Tutors need rosters and the coordinator needs scheduling and reporting tools. Tuition payments happen outside the site.

Class directory
Filter by subject, grade and day. Show the tutor, venue, weekly time, term dates and available seats. The coordinator must assign a tutor, schedule and capacity before publishing a class.

Parent accounts and enrolment
Parents sign in by email and manage only their own children's profiles, each with a name and grade. An account and student profile are required to enrol or join a waitlist. Confirm enrolment and email the schedule when a seat is available. When full, offer a waitlist. A cancellation frees a seat and triggers a 24-hour offer to the first family waiting. If it expires, offer the seat to the next family.

Parent dashboard
Show upcoming sessions, enrolments and waitlist offers. Let parents cancel enrolments and accept offers. Show cancelled sessions and email affected families.

Attendance and reports
Confirmed enrolments populate session rosters. Tutors mark students present, absent or late for assigned classes only. The coordinator exports enrolments and recorded attendance as CSV.

Acceptance checks
A class with eight seats must never confirm a ninth student. Prevent duplicate enrolments for the same child and class. Tutors must be unable to access other tutors' rosters.

Open decision
The centre still needs to agree how long to retain attendance records. The coordinator needs a configurable policy once agreed.`,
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
