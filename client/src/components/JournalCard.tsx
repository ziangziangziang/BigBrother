import React from 'react';

interface JournalCardProps {
  scrap: {
    _id?: { $oid?: string };
    gridFsId: string;
    userComment: string;
    aiSummary: string;
    timestamp: string;
    url?: string;
    domain?: string;
  };
  index: number;
}

const JournalCard = ({ scrap, index }: JournalCardProps) => {
  const created = new Date(scrap.timestamp);
  const formatted = created.toLocaleString();
  const label = scrap.domain || (scrap.url ? new URL(scrap.url).hostname : 'Memory');

  return (
    <article className="journal-card" style={{'--i': index} as React.CSSProperties}>
      <div className="card-media">
        <img
          src={`/api/image/${scrap.gridFsId}`}
          alt="Webpage screenshot"
          className="card-image"
          loading="lazy"
        />
        <span className="card-stamp">{label}</span>
      </div>
      <div className="card-body">
        {scrap.userComment && (
          <p className="card-note">{scrap.userComment}</p>
        )}
        <p className="card-summary">{scrap.aiSummary}</p>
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
  );
};

export default JournalCard;
