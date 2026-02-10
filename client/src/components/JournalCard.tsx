import React, {useEffect, useState} from 'react';

type CategoryKey = 'development' | 'social' | 'communication' | 'media' | 'research' | 'deals';

const CATEGORY_LABELS: Record<CategoryKey, string> = {
  development: 'Development',
  social: 'Social',
  communication: 'Comms',
  media: 'Media',
  research: 'Research',
  deals: 'Deals'
};

const CATEGORY_ORDER: CategoryKey[] = ['development', 'research', 'communication', 'social', 'deals', 'media'];

interface JournalCardProps {
  scrap: {
    _id?: {$oid?: string} | string;
    gridFsId: string;
    userComment: string;
    aiSummary: string;
    timestamp: string;
    url?: string;
    domain?: string;
  };
  index: number;
  category?: CategoryKey;
  onCategoryChange?: (category: CategoryKey) => void;
}

const NOTE_PREVIEW_CHARS = 220;
const SUMMARY_PREVIEW_CHARS = 320;

function getPreviewText(text: string, maxChars: number): string {
  if (text.length <= maxChars) {
    return text;
  }
  const candidate = text.slice(0, maxChars);
  const boundary = candidate.lastIndexOf(' ');
  if (boundary > maxChars * 0.6) {
    return `${candidate.slice(0, boundary)}...`;
  }
  return `${candidate}...`;
}

const JournalCard = ({scrap, index, category, onCategoryChange}: JournalCardProps) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isSummaryExpanded, setIsSummaryExpanded] = useState(false);
  const [isNoteExpanded, setIsNoteExpanded] = useState(false);
  const created = new Date(scrap.timestamp);
  const formatted = created.toLocaleString();
  const label = scrap.domain || (scrap.url ? new URL(scrap.url).hostname : 'Memory');
  const imageUrl = `/api/image/${scrap.gridFsId}`;
  const noteText = scrap.userComment || '';
  const summaryText = scrap.aiSummary || '';
  const hasLongNote = noteText.length > NOTE_PREVIEW_CHARS;
  const hasLongSummary = summaryText.length > SUMMARY_PREVIEW_CHARS;
  const visibleNote = hasLongNote && !isNoteExpanded ? getPreviewText(noteText, NOTE_PREVIEW_CHARS) : noteText;
  const visibleSummary =
    hasLongSummary && !isSummaryExpanded ? getPreviewText(summaryText, SUMMARY_PREVIEW_CHARS) : summaryText;

  useEffect(() => {
    if (!isExpanded) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsExpanded(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isExpanded]);

  return (
    <>
      <article className="journal-card" style={{'--i': index} as React.CSSProperties}>
        <div className="card-media">
          <button
            type="button"
            className="card-image-button"
            aria-label="Expand screenshot"
            onClick={() => setIsExpanded(true)}
          >
            <img src={imageUrl} alt="Webpage screenshot" className="card-image" loading="lazy" />
            <span className="card-image-hint">Click to expand</span>
          </button>
          <span className="card-stamp">{label}</span>
        </div>
        <div className="card-body">
          {scrap.userComment && (
            <div className="card-text-block">
              <p className="card-note">{visibleNote}</p>
              {hasLongNote && (
                <button
                  type="button"
                  className="card-expand"
                  onClick={() => setIsNoteExpanded((current) => !current)}
                >
                  {isNoteExpanded ? 'Show less' : 'Show more'}
                </button>
              )}
            </div>
          )}
          <div className="card-text-block">
            <p className="card-summary">{visibleSummary}</p>
            {hasLongSummary && (
              <button
                type="button"
                className="card-expand"
                onClick={() => setIsSummaryExpanded((current) => !current)}
              >
                {isSummaryExpanded ? 'Show less' : 'Show more'}
              </button>
            )}
          </div>
          {category && onCategoryChange && (
            <div className="card-category-panel" role="group" aria-label="Override category">
              {CATEGORY_ORDER.map((option) => (
                <button
                  key={`${scrap.gridFsId}-${option}`}
                  type="button"
                  className={`card-category-chip ${category === option ? 'is-active' : ''}`}
                  onClick={() => onCategoryChange(option)}
                >
                  {CATEGORY_LABELS[option]}
                </button>
              ))}
            </div>
          )}
          <div className="card-footer">
            <span>{formatted}</span>
            {scrap.url && (
              <a href={scrap.url} target="_blank" rel="noreferrer">
                Open source
              </a>
            )}
          </div>
        </div>
      </article>

      {isExpanded && (
        <div
          className="image-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="Expanded screenshot"
          onClick={() => setIsExpanded(false)}
        >
          <div className="image-lightbox__content" onClick={(event) => event.stopPropagation()}>
            <button
              type="button"
              className="image-lightbox__close"
              onClick={() => setIsExpanded(false)}
              aria-label="Close expanded screenshot"
            >
              Close
            </button>
            <img src={imageUrl} alt="Expanded webpage screenshot" className="image-lightbox__image" />
          </div>
        </div>
      )}
    </>
  );
};

export default JournalCard;
