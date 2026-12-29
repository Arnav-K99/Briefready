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

export function projectBriefContent(document: JSONContent): JSONContent {
  const blocks = document.content ?? [];
  const sectionStarts = blocks.flatMap((block, index) =>
    block.type === 'heading' && block.attrs?.level === 2 ? [index] : [],
  );
  const sections = sectionStarts.map((start, index) => ({
    title: normalizedText(blocks[start]),
    blocks: blocks.slice(start, sectionStarts[index + 1]),
  }));
  const overview = sections.find(({ title }) => title === 'project overview');
  const overviewText = overview?.blocks.slice(1).map(normalizedText).join(' ');
  const content = blocks.slice(0, sectionStarts[0]);
  for (const section of sections) {
    if (omittedSections.has(section.title)) continue;
    if (section.title === 'project objective' && overview &&
        section.blocks.slice(1).map(normalizedText).join(' ') === overviewText) continue;
    content.push(...section.blocks);
  }
  return { ...document, content };
}
