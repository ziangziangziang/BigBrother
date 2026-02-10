import React, { useEffect, useMemo, useState } from 'react';
import InfiniteScroll from 'react-infinite-scroll-component';
import JournalCard from './components/JournalCard';

interface Scrap {
  _id?: { $oid?: string } | string;
  gridFsId: string;
  userComment: string;
  aiSummary: string;
  timestamp: string;
  url?: string;
  domain?: string;
}

type ViewMode = 'timeline' | 'grouped';
type CategoryKey = 'development' | 'social' | 'communication' | 'media' | 'research' | 'deals';

type DayTimelineGroup = {
  dayKey: string;
  items: Scrap[];
};

type DayCategoryGroup = {
  dayKey: string;
  items: Scrap[];
  groups: Record<CategoryKey, Scrap[]>;
};

const CATEGORY_LABELS: Record<CategoryKey, string> = {
  development: 'Development',
  social: 'Social',
  communication: 'Communication',
  media: 'Media',
  research: 'Research',
  deals: 'Deals'
};

const CATEGORY_ORDER: CategoryKey[] = ['development', 'research', 'communication', 'social', 'deals', 'media'];
const OVERRIDE_STORAGE_KEY = 'bb-category-overrides-v1';
const PAGE_SIZE = 20;

function getDayKey(timestamp: string): string {
  const d = new Date(timestamp);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getDayLabel(dayKey: string): string {
  const [y, m, d] = dayKey.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric'
  });
}

function getTimeLabel(timestamp: string): string {
  return new Date(timestamp).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});
}

function getTodayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function scrapKey(scrap: Scrap): string {
  if (typeof scrap._id === 'string') {
    return scrap._id;
  }
  return scrap._id?.$oid || scrap.gridFsId;
}

function inferCategory(scrap: Scrap): CategoryKey {
  const domain = (scrap.domain || '').toLowerCase();
  const url = (scrap.url || '').toLowerCase();
  const text = `${scrap.userComment || ''} ${scrap.aiSummary || ''}`.toLowerCase();

  if (
    domain.includes('localhost') ||
    domain.includes('127.0.0.1') ||
    domain.includes('github') ||
    domain.includes('stackoverflow') ||
    url.includes('/docs/')
  ) {
    return 'development';
  }
  if (domain.includes('mail.') || domain.includes('slack') || domain.includes('teams') || domain.includes('discord')) {
    return 'communication';
  }
  if (
    domain.includes('reddit') ||
    domain.includes('x.com') ||
    domain.includes('twitter') ||
    domain.includes('linkedin') ||
    domain.includes('facebook')
  ) {
    return 'social';
  }
  if (domain.includes('youtube') || domain.includes('spotify') || domain.includes('netflix') || domain.includes('bilibili')) {
    return 'media';
  }
  if (/\b(coupon|deal|free|discount)\b/.test(text)) {
    return 'deals';
  }
  return 'research';
}

function groupByDayTimeline(scraps: Scrap[]): DayTimelineGroup[] {
  const map = new Map<string, Scrap[]>();
  scraps.forEach((scrap) => {
    const key = getDayKey(scrap.timestamp);
    const arr = map.get(key) || [];
    arr.push(scrap);
    map.set(key, arr);
  });

  return Array.from(map.entries())
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([dayKey, items]) => ({
      dayKey,
      items: [...items].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    }));
}

function emptyCategoryGroups(): Record<CategoryKey, Scrap[]> {
  return {
    development: [],
    social: [],
    communication: [],
    media: [],
    research: [],
    deals: []
  };
}

function groupByDayCategory(scraps: Scrap[], resolveCategory: (scrap: Scrap) => CategoryKey): DayCategoryGroup[] {
  const map = new Map<string, DayCategoryGroup>();

  scraps.forEach((scrap) => {
    const dayKey = getDayKey(scrap.timestamp);
    const existing = map.get(dayKey) || {dayKey, items: [], groups: emptyCategoryGroups()};
    const category = resolveCategory(scrap);
    existing.items.push(scrap);
    existing.groups[category].push(scrap);
    map.set(dayKey, existing);
  });

  return Array.from(map.values())
    .sort((a, b) => (a.dayKey < b.dayKey ? 1 : -1))
    .map((day) => ({
      ...day,
      items: [...day.items].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()),
      groups: Object.fromEntries(
        CATEGORY_ORDER.map((category) => [
          category,
          [...day.groups[category]].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
        ])
      ) as Record<CategoryKey, Scrap[]>
    }));
}

function buildCategoryCounts(items: Scrap[], resolveCategory: (scrap: Scrap) => CategoryKey): Record<CategoryKey, number> {
  const counts = {
    development: 0,
    social: 0,
    communication: 0,
    media: 0,
    research: 0,
    deals: 0
  };
  items.forEach((item) => {
    counts[resolveCategory(item)] += 1;
  });
  return counts;
}

const App = () => {
  const [scraps, setScraps] = useState<Scrap[]>([]);
  const [hasMore, setHasMore] = useState(true);
  const [health, setHealth] = useState<{status: 'ok' | 'degraded'; modelId?: string | null} | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('timeline');
  const [categoryOverrides, setCategoryOverrides] = useState<Record<string, CategoryKey>>({});
  const [selectedDate, setSelectedDate] = useState(() => getTodayKey());

  const fetchData = async (offset = scraps.length, append = true) => {
    try {
      const params = new URLSearchParams({
        limit: String(PAGE_SIZE),
        skip: String(offset)
      });
      if (selectedDate) {
        params.set('date', selectedDate);
        params.set('tzOffsetMinutes', String(new Date().getTimezoneOffset()));
      }

      const res = await fetch(`/api/scraps?${params.toString()}`);
      if (!res.ok) {
        throw new Error(`Failed to load scraps (${res.status})`);
      }
      const newScraps: Scrap[] = await res.json();
      if (append && newScraps.length > 0) {
        setScraps((prev) => [...prev, ...newScraps]);
      } else if (!append) {
        setScraps(newScraps);
      } else {
        setHasMore(false);
      }
      setHasMore(newScraps.length === PAGE_SIZE);
    } catch (error) {
      console.error('Failed to fetch scraps:', error);
      if (!append) {
        setScraps([]);
      }
      setHasMore(false);
    }
  };

  useEffect(() => {
    setHasMore(true);
    void fetchData(0, false);
  }, [selectedDate]);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(OVERRIDE_STORAGE_KEY);
      if (!raw) {
        return;
      }
      const parsed = JSON.parse(raw) as Record<string, CategoryKey>;
      if (parsed && typeof parsed === 'object') {
        setCategoryOverrides(parsed);
      }
    } catch {
      setCategoryOverrides({});
    }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(OVERRIDE_STORAGE_KEY, JSON.stringify(categoryOverrides));
    } catch {
      // Ignore storage write failures in restricted contexts.
    }
  }, [categoryOverrides]);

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

  const resolveCategory = (scrap: Scrap): CategoryKey => {
    const key = scrapKey(scrap);
    return categoryOverrides[key] || inferCategory(scrap);
  };

  const selectedDateLabel = selectedDate ? getDayLabel(selectedDate) : 'All days';

  const timelineDays = useMemo(() => groupByDayTimeline(scraps), [scraps]);
  const groupedDays = useMemo(() => groupByDayCategory(scraps, resolveCategory), [scraps, categoryOverrides]);

  const updateCategoryOverride = (scrap: Scrap, category: CategoryKey) => {
    const key = scrapKey(scrap);
    setCategoryOverrides((prev) => ({
      ...prev,
      [key]: category
    }));
  };

  const renderDayComposition = (items: Scrap[]) => {
    const counts = buildCategoryCounts(items, resolveCategory);
    const total = items.length;
    if (total === 0) {
      return null;
    }

    const stats = CATEGORY_ORDER
      .filter((category) => counts[category] > 0)
      .map((category) => ({
        category,
        count: counts[category],
        percent: (counts[category] / total) * 100
      }));

    return (
      <div className="day-composition">
        <div className="day-composition__track" aria-label="Daily category distribution">
          {stats.map((stat) => (
            <span
              key={stat.category}
              className={`day-composition__slice day-composition__slice--${stat.category}`}
              style={{width: `${stat.percent}%`}}
              title={`${CATEGORY_LABELS[stat.category]}: ${stat.count}`}
            />
          ))}
        </div>
        <div className="day-composition__legend">
          {stats.map((stat) => (
            <span key={`${stat.category}-legend`} className="day-composition__legend-item">
              <i className={`day-composition__swatch day-composition__swatch--${stat.category}`} />
              {CATEGORY_LABELS[stat.category]} {stat.count}
            </span>
          ))}
        </div>
      </div>
    );
  };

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
            <span className="meta-label">View mode</span>
            <span className="meta-value">{viewMode === 'timeline' ? 'Timeline' : 'Daily groups'}</span>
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

      <div className="control-rail">
        <div
          className="view-slider"
          role="tablist"
          aria-label="Select memory visualization"
          data-mode={viewMode}
        >
          <span className="view-slider__thumb" aria-hidden="true" />
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'timeline'}
            className="view-slider__btn"
            onClick={() => setViewMode('timeline')}
          >
            Daily Timeline
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'grouped'}
            className="view-slider__btn"
            onClick={() => setViewMode('grouped')}
          >
            Daily Group View
          </button>
        </div>
        <div className="date-filter">
          <span className="date-filter__label">Filter by day</span>
          <div className="date-filter__controls">
            <button
              type="button"
              className={`date-filter__chip ${selectedDate === getTodayKey() ? 'is-active' : ''}`}
              onClick={() => setSelectedDate(getTodayKey())}
            >
              Today
            </button>
            <input
              className="date-filter__input"
              type="date"
              aria-label="Select a date"
              value={selectedDate}
              onChange={(event) => setSelectedDate(event.target.value)}
            />
            <button
              type="button"
              className="date-filter__chip"
              onClick={() => setSelectedDate('')}
              disabled={!selectedDate}
            >
              Clear
            </button>
          </div>
          <a className="date-filter__link" href="/ui/playground">Open Prompt Playground</a>
        </div>
      </div>
      <p className="control-rail__context">Showing: {selectedDateLabel}</p>

      <InfiniteScroll
        dataLength={scraps.length}
        next={() => fetchData(scraps.length, true)}
        hasMore={hasMore}
        loader={<div className="scroll-status">Loading more memories...</div>}
        endMessage={<div className="scroll-status">You have reached the first page of your archive.</div>}
        style={{ overflow: 'hidden' }}
      >
        {viewMode === 'timeline' ? (
          <div className="timeline-days">
            {timelineDays.map((day) => (
              <section key={day.dayKey} className="day-block">
                <header className="day-header">
                  <h2>{getDayLabel(day.dayKey)}</h2>
                  <span>{day.items.length} captures</span>
                </header>
                {renderDayComposition(day.items)}
                <ol className="timeline-list">
                  {day.items.map((scrap, index) => (
                    <li key={scrapKey(scrap)} className="timeline-entry">
                      <div className="timeline-rail">
                        <span className="timeline-time">{getTimeLabel(scrap.timestamp)}</span>
                        <span className="timeline-dot" />
                      </div>
                      <JournalCard
                        scrap={scrap}
                        index={index}
                        category={resolveCategory(scrap)}
                        onCategoryChange={(category) => updateCategoryOverride(scrap, category)}
                      />
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </div>
        ) : (
          <div className="group-days">
            {groupedDays.map((day) => (
              <section key={day.dayKey} className="day-block">
                <header className="day-header">
                  <h2>{getDayLabel(day.dayKey)}</h2>
                  <span>{day.items.length} captures</span>
                </header>
                {renderDayComposition(day.items)}
                <div className="category-grid">
                  {CATEGORY_ORDER.filter((category) => day.groups[category].length > 0).map((category) => (
                    <article key={`${day.dayKey}-${category}`} className="category-column">
                      <div className="category-column__head">
                        <h3>{CATEGORY_LABELS[category]}</h3>
                        <span>{day.groups[category].length}</span>
                      </div>
                      <div className="category-list">
                        {day.groups[category].map((scrap, index) => (
                          <JournalCard
                            key={scrapKey(scrap)}
                            scrap={scrap}
                            index={index}
                            category={resolveCategory(scrap)}
                            onCategoryChange={(nextCategory) => updateCategoryOverride(scrap, nextCategory)}
                          />
                        ))}
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </InfiniteScroll>
    </div>
  );
};

export default App;
