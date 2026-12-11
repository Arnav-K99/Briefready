import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import type { JSONContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { useBeforeUnload, useBlocker } from 'react-router-dom';
import { Bold, Heading2, Italic, List, ListOrdered, Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '../../components/Button';

const extensions = [StarterKit.configure({
  heading: { levels: [2, 3] },
  blockquote: false, code: false, codeBlock: false, horizontalRule: false, strike: false,
  link: false, underline: false, trailingNode: false,
})];

function clean(node: JSONContent): JSONContent {
  const result: JSONContent = { type: node.type };
  if (node.content?.length) result.content = node.content.map(clean);
  if (node.type === 'text') {
    result.text = node.text;
    if (node.marks?.length) result.marks = node.marks.map(({ type }) => ({ type }));
  }
  if (node.type === 'heading') result.attrs = { level: node.attrs?.level };
  if (node.type === 'orderedList') result.attrs = { start: node.attrs?.start ?? 1 };
  return result;
}

export default function BriefEditor({ content, busy, onCancel, onSave }: {
  content: JSONContent; busy: boolean; onCancel: () => void; onSave: (content: JSONContent) => void;
}) {
  const [dirty, setDirty] = useState(false);
  const editor = useEditor({
    extensions, content, autofocus: 'start',
    editorProps: { attributes: { role: 'textbox', 'aria-label': 'Project brief text', 'aria-multiline': 'true' } },
    onUpdate: () => setDirty(true),
  });
  const state = useEditorState({
    editor,
    selector: ({ editor }) => ({
      bold: editor?.isActive('bold'), italic: editor?.isActive('italic'),
      heading: editor?.isActive('heading', { level: 2 }), list: editor?.isActive('bulletList'),
      ordered: editor?.isActive('orderedList'),
    }),
  });
  const blocker = useBlocker(dirty && !busy);
  useBeforeUnload((event) => { if (dirty && !busy) event.preventDefault(); });
  useEffect(() => {
    if (blocker.state === 'blocked') {
      if (window.confirm('Leave without saving your brief edits?')) blocker.proceed();
      else blocker.reset();
    }
  }, [blocker]);
  useEffect(() => { editor?.setEditable(!busy); }, [editor, busy]);
  if (!editor) return <p role="status">Loading editor…</p>;

  return (
    <>
      <div role="group" aria-label="Brief formatting" className="brief-editor-tools brief-screen-only">
        <Button variant="quiet" aria-label="Bold" aria-pressed={state?.bold} disabled={busy} onClick={() => editor.chain().focus().toggleBold().run()}><Bold size={17} aria-hidden="true" /></Button>
        <Button variant="quiet" aria-label="Italic" aria-pressed={state?.italic} disabled={busy} onClick={() => editor.chain().focus().toggleItalic().run()}><Italic size={17} aria-hidden="true" /></Button>
        <Button variant="quiet" aria-label="Section heading" aria-pressed={state?.heading} disabled={busy} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}><Heading2 size={17} aria-hidden="true" /></Button>
        <Button variant="quiet" aria-label="Bulleted list" aria-pressed={state?.list} disabled={busy} onClick={() => editor.chain().focus().toggleBulletList().run()}><List size={17} aria-hidden="true" /></Button>
        <Button variant="quiet" aria-label="Numbered list" aria-pressed={state?.ordered} disabled={busy} onClick={() => editor.chain().focus().toggleOrderedList().run()}><ListOrdered size={17} aria-hidden="true" /></Button>
        <Button variant="quiet" aria-label="Undo edit" disabled={busy} onClick={() => editor.chain().focus().undo().run()}><Undo2 size={17} aria-hidden="true" /></Button>
      </div>
      <EditorContent className="brief-content brief-editor" editor={editor} />
      <div className="spec-actions brief-edit-actions brief-screen-only">
        <Button variant="primary" disabled={busy || !dirty} onClick={() => onSave(clean(editor.getJSON()))}>{busy ? 'Saving…' : 'Save changes'}</Button>
        <Button disabled={busy} onClick={onCancel}>Cancel</Button>
      </div>
    </>
  );
}
