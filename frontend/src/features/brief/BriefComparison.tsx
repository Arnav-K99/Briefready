import type { JSONContent } from '@tiptap/react';
import { useMemo, useState } from 'react';
import type { BriefVersion } from '../../api/briefs';
import { documentText } from './BriefDocument';

type Change = { kind: 'unchanged' | 'removed' | 'added'; text: string };

export function compareBlocks(before: JSONContent, after: JSONContent): Change[] {
  const left = before.content ?? [];
  const right = after.content ?? [];
  const leftKeys = left.map((node) => JSON.stringify(node));
  const rightKeys = right.map((node) => JSON.stringify(node));
  const matches = Array.from({ length: left.length + 1 }, () => new Uint16Array(right.length + 1));
  for (let i = left.length - 1; i >= 0; i--) {
    for (let j = right.length - 1; j >= 0; j--) {
      matches[i][j] = leftKeys[i] === rightKeys[j] ? matches[i + 1][j + 1] + 1
        : Math.max(matches[i + 1][j], matches[i][j + 1]);
    }
  }

  const rows: Change[] = [];
  let i = 0;
  let j = 0;
  while (i < left.length || j < right.length) {
    if (i < left.length && j < right.length && leftKeys[i] === rightKeys[j]) {
      rows.push({ kind: 'unchanged', text: documentText(left[i++]) });
      j++;
    } else if (i < left.length && (j === right.length || matches[i + 1][j] >= matches[i][j + 1])) {
      rows.push({ kind: 'removed', text: documentText(left[i++]) });
    } else {
      rows.push({ kind: 'added', text: documentText(right[j++]) });
    }
  }
  return rows;
}

const labels = { unchanged: 'Unchanged', removed: 'Removed', added: 'Added' };

export function BriefComparison({ from, to }: { from: BriefVersion; to: BriefVersion }) {
  const [showAll, setShowAll] = useState(false);
  const rows = useMemo(() => compareBlocks(from.content, to.content), [from.content, to.content]);
  const hasChanges = rows.some(({ kind }) => kind !== 'unchanged');
  return <section className="brief-diff" aria-label="Version comparison">
    <h4>Changes from version {from.version} to version {to.version}</h4>
    {!hasChanges && <p>No document changes between these versions.</p>}
    {hasChanges && documentText(from.content) === documentText(to.content)
      && <p>The text matches. Only formatting or structure changed.</p>}
    {hasChanges && <label className="brief-show-unchanged">
      <input type="checkbox" checked={showAll} onChange={(event) => setShowAll(event.target.checked)} />
      Show unchanged blocks
    </label>}
    {(hasChanges || showAll) && <ol className="brief-diff-list">
      {rows.map(({ kind, text }, i) => (showAll || kind !== 'unchanged') && (
        <li className={`brief-diff-row brief-diff-row--${kind}`} key={i}>
          <span>{labels[kind]}</span>
          <p>{text || 'Empty block'}</p>
        </li>
      ))}
    </ol>}
  </section>;
}
