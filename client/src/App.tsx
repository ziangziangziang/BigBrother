import React, { useState, useEffect } from 'react';
import InfiniteScroll from 'react-infinite-scroll-component';
import JournalCard from './components/JournalCard';

interface Scrap {
  _id?: { $oid?: string };
  gridFsId: string;
  userComment: string;
  aiSummary: string;
  timestamp: string;
  url?: string;
  domain?: string;
}

const App = () => {
  const [scraps, setScraps] = useState<Scrap[]>([]);
  const [hasMore, setHasMore] = useState(true);
  const [health, setHealth] = useState<{status: 'ok' | 'degraded'; modelId?: string | null} | null>(null);

  const fetchData = async () => {
    try {
      const res = await fetch('/api/scraps?limit=20&skip=' + scraps.length);
      const newScraps: Scrap[] = await res.json();
      if (newScraps.length > 0) {
        setScraps(prev => [...prev, ...newScraps]);
      } else {
        setHasMore(false);
      }
    } catch (error) {
      console.error('Failed to fetch scraps:', error);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  useEffect(() => {
    const loadHealth = async () => {
      try {
        const res = await fetch('/api/health');
        const data = await res.json();
        setHealth({
          status: data.status || 'degraded',
          modelId: data.model?.modelId || null
        });
      } catch (error) {
        setHealth({status: 'degraded', modelId: null});
      }
    };

    loadHealth();
    const interval = window.setInterval(loadHealth, 20000);
    return () => window.clearInterval(interval);
  }, []);

  return (
    <div className="app-shell">
      <header className="hero">
        <div className="hero-copy">
          <span className="hero-kicker">Local Knowledge Ledger</span>
          <h1 className="hero-title">BigBrother Memory Scrapbook</h1>
          <p className="hero-subtitle">
            A private, air-gapped timeline of what mattered most. Each capture is curated by
            your model, then arranged into a tactile scrapbook you can scan in seconds.
          </p>
        </div>
        <div className="hero-meta">
          <div className="meta-card">
            <span className="meta-label">Scraps captured</span>
            <span className="meta-value">{scraps.length}</span>
          </div>
          <div className="meta-card">
            <span className="meta-label">Capture cadence</span>
            <span className="meta-value">5 min</span>
          </div>
          <div className="meta-card">
            <span className="meta-label">Inference</span>
            <span className="meta-value">Local</span>
          </div>
          <div className="meta-card meta-health">
            <span className="meta-label">Health</span>
            <span className={`meta-value meta-health__value ${health?.status === 'ok' ? 'ok' : 'degraded'}`}>
              {health?.status === 'ok' ? 'Online' : 'Degraded'}
            </span>
            {health?.modelId && (
              <span className="meta-sub">{health.modelId}</span>
            )}
          </div>
        </div>
      </header>

      <InfiniteScroll
        dataLength={scraps.length}
        next={fetchData}
        hasMore={hasMore}
        loader={<div className="scroll-status">Loading more memories...</div>}
        endMessage={<div className="scroll-status">You have reached the first page of your archive.</div>}
        style={{ overflow: 'hidden' }}
      >
        <div className="scrap-grid">
          {scraps.map((scrap, index) => (
            <JournalCard
              key={scrap._id?.$oid || scrap.gridFsId}
              scrap={scrap}
              index={index}
            />
          ))}
        </div>
      </InfiniteScroll>
    </div>
  );
};

export default App;
