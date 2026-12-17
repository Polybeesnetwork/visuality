import { useState, type FormEvent } from 'react';
import { isHttpUrl, MAX_URL, type MoodItem, type Source } from './model';
import { parseTags } from './search';

export type DetailsProps = {
  item: MoodItem;
  /** Board items: the title of the board the card opens. */
  boardTitle?: string;
  onSaveSource: (source: Source | undefined, tags: string[]) => void;
  onRenameBoard: (title: string) => void;
  onOpenBoard: () => void;
  /** Images only: opens the reference view. */
  onFocus?: () => void;
};

/** Source fields, tags, and (for board cards) the board's name. Values save on submit, so a half-typed URL never reaches storage. */
export function DetailsPanel({ item, boardTitle, onSaveSource, onRenameBoard, onOpenBoard, onFocus }: DetailsProps) {
  if (item.type === 'board') {
    return <BoardDetails title={boardTitle ?? ''} onRename={onRenameBoard} onOpen={onOpenBoard} />;
  }
  return (
    <>
      {item.type === 'image' && onFocus && (
        <button type="button" className="focus-open" onClick={onFocus}>
          Reference view (F)
        </button>
      )}
      <SourceDetails item={item} onSave={onSaveSource} />
    </>
  );
}

function SourceDetails({ item, onSave }: { item: MoodItem; onSave: DetailsProps['onSaveSource'] }) {
  const source = item.source ?? {};
  const [url, setUrl] = useState(source.url ?? '');
  const [author, setAuthor] = useState(source.author ?? '');
  const [date, setDate] = useState(source.date ?? '');
  const [note, setNote] = useState(source.note ?? '');
  const [tags, setTags] = useState((item.content.tags ?? []).join(', '));
  const [error, setError] = useState('');

  const submit = (event: FormEvent) => {
    event.preventDefault();
    try {
      const next: Source = {};
      if (url.trim()) {
        if (url.trim().length > MAX_URL) throw new Error('The source URL is too long');
        next.url = url.trim();
      }
      if (author.trim()) next.author = author.trim();
      if (date.trim()) next.date = date.trim();
      if (note.trim()) next.note = note.trim();
      const parsed = parseTags(tags);
      setError('');
      onSave(Object.keys(next).length ? next : undefined, parsed);
    } catch (problem) {
      setError((problem as Error).message);
    }
  };

  // Show a link only for http(s). Anything else stays plain text, so a javascript: or data: URL is never clickable.
  const savedUrl = item.source?.url;
  return (
    <form className="details-form" onSubmit={submit} aria-label="Source details">
      <strong>Source</strong>
      <label>
        Source URL
        <input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://" />
      </label>
      <label>
        Author
        <input value={author} onChange={(event) => setAuthor(event.target.value)} />
      </label>
      <label>
        Date
        <input value={date} onChange={(event) => setDate(event.target.value)} placeholder="e.g. 2026-03-14" />
      </label>
      <label>
        Note
        <input value={note} onChange={(event) => setNote(event.target.value)} />
      </label>
      <label>
        Tags
        <input value={tags} onChange={(event) => setTags(event.target.value)} placeholder="comma, separated" />
      </label>
      {error && <p className="details-error" role="alert">{error}</p>}
      <button type="submit">Save details</button>
      {savedUrl &&
        (isHttpUrl(savedUrl) ? (
          <a className="link-card" href={savedUrl} target="_blank" rel="noopener noreferrer">
            Open source ↗ <span>{new URL(savedUrl).hostname}</span>
          </a>
        ) : (
          <p className="plain-source">Not a web link, shown as text only: {savedUrl}</p>
        ))}
      <p className="meta">Added {new Date(item.createdAt).toLocaleDateString()}</p>
    </form>
  );
}

function BoardDetails({ title, onRename, onOpen }: { title: string; onRename: (title: string) => void; onOpen: () => void }) {
  const [name, setName] = useState(title);
  return (
    <form
      className="details-form"
      aria-label="Board details"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim()) onRename(name.trim());
      }}
    >
      <strong>Board</strong>
      <label>
        Name
        <input value={name} maxLength={200} onChange={(event) => setName(event.target.value)} />
      </label>
      <button type="submit">Rename</button>
      <button type="button" onClick={onOpen}>Open board</button>
    </form>
  );
}
