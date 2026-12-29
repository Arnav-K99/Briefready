import type { JSONContent } from '@tiptap/react';
import { createElement } from 'react';
import type { ReactNode } from 'react';

export function DocumentContent({ node }: { node: JSONContent }): ReactNode {
  if (node.type === 'text') {
    return (node.marks ?? []).reduce<ReactNode>((content, mark) => {
      if (mark.type === 'bold') return <strong>{content}</strong>;
      if (mark.type === 'italic') return <em>{content}</em>;
      return content;
    }, node.text);
  }
  if (node.type === 'hardBreak') return <br />;
  const children = node.content?.map((child, i) => <DocumentContent key={i} node={child} />);
  switch (node.type) {
    case 'heading': return createElement(node.attrs?.level === 3 ? 'h4' : 'h3', null, children);
    case 'paragraph': return <p>{children}</p>;
    case 'bulletList': return <ul>{children}</ul>;
    case 'orderedList': return <ol start={node.attrs?.start}>{children}</ol>;
    case 'listItem': return <li>{children}</li>;
    case 'doc': return <>{children}</>;
    default: return null;
  }
}

export function documentText(node: JSONContent): string {
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'hardBreak') return '\n';
  const parts = node.content?.map(documentText) ?? [];
  if (node.type === 'bulletList' || node.type === 'orderedList') {
    return parts.map((part, i) => node.type === 'bulletList' ? `• ${part}` : `${(node.attrs?.start ?? 1) + i}. ${part}`).join('\n');
  }
  return parts.join(node.type === 'doc' ? '\n\n' : node.type === 'listItem' ? '\n' : '');
}

const omittedSections = new Set([
  'content responsibilities',
  'deliverables',
  'deadline and milestones',
  'definition of done',
  'unresolved decisions',
]);

function normalizedText(node: JSONContent) {
  return documentText(node).trim().replace(/\s+/g, ' ').toLowerCase();
}

function isChecklistList(block: JSONContent) {
  return block.type === 'bulletList' || block.type === 'orderedList';
}

export function projectBriefContent(document: JSONContent, features: { title: string; kind?: string }[] = []): JSONContent {
  const blocks = document.content ?? [];
  const sectionStarts = blocks.flatMap((block, index) =>
    block.type === 'heading' && block.attrs?.level === 2 ? [index] : [],
  );
  const sections = sectionStarts.map((start, index) => ({
    title: normalizedText(blocks[start]),
    blocks: blocks.slice(start, sectionStarts[index + 1]),
  }));
  if (features.length && !sections.some(section => section.title === 'deliverables checklist')) {
    sections.push({
      title: 'deliverables checklist',
      blocks: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Deliverables Checklist' }] }],
    });
  }
  const overview = sections.find(({ title }) => title === 'project overview');
  const overviewText = overview?.blocks.slice(1).map(normalizedText).join(' ');
  const content = blocks.slice(0, sectionStarts[0]);
  for (const section of sections) {
    if (omittedSections.has(section.title)) continue;
    if (section.title === 'project objective' && overview &&
        section.blocks.slice(1).map(normalizedText).join(' ') === overviewText) continue;
    if (section.title !== 'deliverables checklist') {
      content.push(...section.blocks);
      continue;
    }
    const groupName = (block: JSONContent) => normalizedText(block).replace(/^[12]\.\s*/, '');
    const existing = section.blocks.flatMap(block => isChecklistList(block) ? block.content ?? [] : [])
      .map(normalizedText);
    const missing = features.filter(({ title }) => !existing.some(entry => entry === title.toLowerCase() || entry.startsWith(title.toLowerCase() + " ")));
    const blocks = missing.length
      ? section.blocks.filter(block => normalizedText(block) !== 'no confirmed pages or features yet.')
      : section.blocks;
    for (const [kind, label] of [['page', 'Pages'], ['functional', 'Features']]) {
      const items = missing.filter(item => item.kind === kind);
      if (!items.length) continue;
      const list: JSONContent = {
        type: 'bulletList',
        content: items.map(({ title }) => ({
          type: 'listItem',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: title }] }],
        })),
      };
      const index = blocks.findIndex(block => block.type === 'heading' && groupName(block) === label.toLowerCase());
      if (index < 0) {
        blocks.push({ type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: label }] }, list);
      } else {
        const next = blocks[index + 1];
        if (next && isChecklistList(next)) {
          blocks[index + 1] = { ...next, content: [...(next.content ?? []), ...list.content!] };
        } else {
          blocks.splice(index + 1, 0, list);
        }
      }
    }
    for (const block of blocks) {
      const group = block.type === 'heading' ? groupName(block) : '';
      if (group === 'pages' || group === 'features') {
        const label = group === 'pages' ? '1. Pages' : '2. Features';
        content.push({ ...block, content: [{ type: 'text', text: label }] });
      } else if (block.type === 'orderedList') {
        content.push({ type: 'bulletList', content: block.content });
      } else {
        content.push(block);
      }
    }
  }
  return { ...document, content };
}
