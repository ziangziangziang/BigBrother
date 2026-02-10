import React, {useEffect, useMemo, useState} from 'react';

type PolicySite = 'reddit' | 'zhihu' | 'generic' | 'bigbrother';
type PolicyPageType = 'listing' | 'post_detail' | 'article_detail' | 'ui' | 'unknown';

interface LlmConfig {
  model: string | null;
  temperature: number;
  topP: number;
  maxTokens: number;
  seed: number | null;
  presencePenalty: number;
  frequencyPenalty: number;
}

interface Candidate {
  _id: string;
  timestamp: string;
  url: string;
  domain: string;
  title?: string;
  scrollY?: number | null;
  site: PolicySite;
  pageType: PolicyPageType;
  gridFsId: string;
  imageUrl: string;
  source: string;
}

interface PolicyVersion {
  _id: string;
  site: PolicySite;
  pageType: PolicyPageType;
  versionLabel: string;
  promptStyle: string;
  promptHints: string[];
  summaryContract: string;
  cropContract: string;
  skip: boolean;
  skipReason: string | null;
  createdAt: string;
  createdBy: string;
  status: 'draft' | 'active' | 'archived';
  llmConfig?: Partial<LlmConfig>;
}

interface EvaluationResult {
  summary: string;
  cropCoords: {x1: number; y1: number; x2: number; y2: number};
  croppedImageDataUrl: string;
  fullImageUrl: string;
}

interface EditorState {
  versionLabel: string;
  promptStyle: string;
  promptHintsText: string;
  summaryContract: string;
  cropContract: string;
  skip: boolean;
  skipReason: string;
  llmModel: string;
  llmTemperature: number;
  llmTopP: number;
  llmMaxTokens: number;
  llmSeed: string;
  llmPresencePenalty: number;
  llmFrequencyPenalty: number;
}

const DEFAULT_LLM_CONFIG: LlmConfig = {
  model: null,
  temperature: 0.1,
  topP: 0.9,
  maxTokens: 500,
  seed: null,
  presencePenalty: 0,
  frequencyPenalty: 0
};

const SITE_OPTIONS: PolicySite[] = ['reddit', 'zhihu', 'generic', 'bigbrother'];
const LLM_PRESETS = [
  {id: 'stable', label: 'Stable Crop', config: {temperature: 0, topP: 0.2}},
  {id: 'balanced', label: 'Balanced', config: {temperature: 0.1, topP: 0.9}},
  {id: 'exploratory', label: 'Exploratory', config: {temperature: 0.4, topP: 1}}
] as const;

const DEFAULT_EDITOR: EditorState = {
  versionLabel: '',
  promptStyle: '',
  promptHintsText: '',
  summaryContract: '',
  cropContract: '',
  skip: false,
  skipReason: '',
  llmModel: '',
  llmTemperature: DEFAULT_LLM_CONFIG.temperature,
  llmTopP: DEFAULT_LLM_CONFIG.topP,
  llmMaxTokens: DEFAULT_LLM_CONFIG.maxTokens,
  llmSeed: '',
  llmPresencePenalty: DEFAULT_LLM_CONFIG.presencePenalty,
  llmFrequencyPenalty: DEFAULT_LLM_CONFIG.frequencyPenalty
};

function candidateLabel(candidate: Candidate): string {
  const time = new Date(candidate.timestamp).toLocaleString();
  const title = candidate.title?.trim() ? candidate.title : candidate.domain;
  return `${time} • ${candidate.site}/${candidate.pageType} • ${title}`;
}

function toHints(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

function toText(hints: string[]): string {
  return (hints || []).join('\n');
}

function toFullLlmConfig(input?: Partial<LlmConfig>): LlmConfig {
  return {
    model: input?.model?.trim() || null,
    temperature: typeof input?.temperature === 'number' ? input.temperature : DEFAULT_LLM_CONFIG.temperature,
    topP: typeof input?.topP === 'number' ? input.topP : DEFAULT_LLM_CONFIG.topP,
    maxTokens: typeof input?.maxTokens === 'number' ? input.maxTokens : DEFAULT_LLM_CONFIG.maxTokens,
    seed: typeof input?.seed === 'number' ? input.seed : DEFAULT_LLM_CONFIG.seed,
    presencePenalty: typeof input?.presencePenalty === 'number' ? input.presencePenalty : DEFAULT_LLM_CONFIG.presencePenalty,
    frequencyPenalty: typeof input?.frequencyPenalty === 'number' ? input.frequencyPenalty : DEFAULT_LLM_CONFIG.frequencyPenalty
  };
}

function editorFromVersion(version: PolicyVersion): EditorState {
  const llm = toFullLlmConfig(version.llmConfig);
  return {
    versionLabel: version.versionLabel,
    promptStyle: version.promptStyle,
    promptHintsText: toText(version.promptHints),
    summaryContract: version.summaryContract,
    cropContract: version.cropContract,
    skip: version.skip,
    skipReason: version.skipReason || '',
    llmModel: llm.model || '',
    llmTemperature: llm.temperature,
    llmTopP: llm.topP,
    llmMaxTokens: llm.maxTokens,
    llmSeed: llm.seed === null ? '' : String(llm.seed),
    llmPresencePenalty: llm.presencePenalty,
    llmFrequencyPenalty: llm.frequencyPenalty
  };
}

function editorToLlmConfig(editor: EditorState): LlmConfig {
  return {
    model: editor.llmModel.trim() || null,
    temperature: editor.llmTemperature,
    topP: editor.llmTopP,
    maxTokens: editor.llmMaxTokens,
    seed: editor.llmSeed.trim() ? Number(editor.llmSeed) : null,
    presencePenalty: editor.llmPresencePenalty,
    frequencyPenalty: editor.llmFrequencyPenalty
  };
}

const Playground = () => {
  const [loadingCandidates, setLoadingCandidates] = useState(false);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [runningEval, setRunningEval] = useState(false);
  const [creatingVersion, setCreatingVersion] = useState(false);
  const [promoting, setPromoting] = useState(false);
  const [deletingCandidate, setDeletingCandidate] = useState(false);

  const [status, setStatus] = useState('');
  const [statusType, setStatusType] = useState<'ok' | 'error' | 'info'>('info');

  const [siteFilter, setSiteFilter] = useState<PolicySite | ''>('reddit');
  const [domainFilter, setDomainFilter] = useState('');
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [selectedCandidateId, setSelectedCandidateId] = useState('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const [versions, setVersions] = useState<PolicyVersion[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState('');
  const [useInlineOverride, setUseInlineOverride] = useState(false);
  const [editor, setEditor] = useState<EditorState>(DEFAULT_EDITOR);
  const [evaluation, setEvaluation] = useState<EvaluationResult | null>(null);

  const selectedCandidate = useMemo(
    () => candidates.find((candidate) => candidate._id === selectedCandidateId) || null,
    [candidates, selectedCandidateId]
  );

  const selectedVersion = useMemo(
    () => versions.find((version) => version._id === selectedVersionId) || null,
    [versions, selectedVersionId]
  );

  const effectiveRuntime = useMemo(() => {
    if (useInlineOverride) {
      return editorToLlmConfig(editor);
    }
    return toFullLlmConfig(selectedVersion?.llmConfig);
  }, [editor, selectedVersion, useInlineOverride]);

  const setUiStatus = (message: string, type: 'ok' | 'error' | 'info' = 'info') => {
    setStatus(message);
    setStatusType(type);
  };

  const loadCandidates = async () => {
    setLoadingCandidates(true);
    try {
      const params = new URLSearchParams({limit: '100', skip: '0'});
      if (siteFilter) {
        params.set('site', siteFilter);
      }
      if (domainFilter.trim()) {
        params.set('domain', domainFilter.trim());
      }
      const response = await fetch(`/api/playground/candidates?${params.toString()}`);
      if (!response.ok) {
        throw new Error(`Candidate list failed (${response.status})`);
      }
      const payload = (await response.json()) as Candidate[];
      setCandidates(payload);
      if (payload.length === 0) {
        setSelectedCandidateId('');
      } else if (!payload.some((candidate) => candidate._id === selectedCandidateId)) {
        setSelectedCandidateId(payload[0]._id);
      }
    } catch (error: any) {
      setUiStatus(error?.message || 'Failed to load candidates', 'error');
    } finally {
      setLoadingCandidates(false);
    }
  };

  const loadVersions = async (site: PolicySite, pageType: PolicyPageType) => {
    setLoadingVersions(true);
    try {
      const params = new URLSearchParams({site, pageType});
      const response = await fetch(`/api/playground/policies/versions?${params.toString()}`);
      if (!response.ok) {
        throw new Error(`Version list failed (${response.status})`);
      }
      const payload = (await response.json()) as PolicyVersion[];
      setVersions(payload);

      const active = payload.find((version) => version.status === 'active');
      if (active) {
        setSelectedVersionId(active._id);
        setEditor(editorFromVersion(active));
      } else {
        const first = payload[0];
        setSelectedVersionId(first?._id || '');
      }
    } catch (error: any) {
      setUiStatus(error?.message || 'Failed to load policy versions', 'error');
    } finally {
      setLoadingVersions(false);
    }
  };

  useEffect(() => {
    void loadCandidates();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteFilter, domainFilter]);

  useEffect(() => {
    if (!selectedCandidate) {
      return;
    }
    void loadVersions(selectedCandidate.site, selectedCandidate.pageType);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCandidate?._id]);

  const applySelectedVersionToEditor = () => {
    if (!selectedVersion) {
      return;
    }
    setEditor(editorFromVersion(selectedVersion));
    setUiStatus(`Loaded version "${selectedVersion.versionLabel}" into editor.`, 'ok');
  };

  const applyPreset = (preset: typeof LLM_PRESETS[number]) => {
    setEditor((prev) => ({
      ...prev,
      llmTemperature: preset.config.temperature,
      llmTopP: preset.config.topP
    }));
  };

  const runEvaluation = async () => {
    if (!selectedCandidate) {
      setUiStatus('Select a candidate first.', 'error');
      return;
    }
    if (!useInlineOverride && !selectedVersionId) {
      setUiStatus('Select a policy version or enable inline override.', 'error');
      return;
    }

    setRunningEval(true);
    setEvaluation(null);
    try {
      const payload: Record<string, unknown> = {
        candidateId: selectedCandidate._id
      };
      if (useInlineOverride) {
        payload.inlinePromptOverride = {
          promptStyle: editor.promptStyle,
          promptHints: toHints(editor.promptHintsText),
          summaryContract: editor.summaryContract,
          cropContract: editor.cropContract,
          llmConfig: editorToLlmConfig(editor)
        };
      } else {
        payload.policyVersionId = selectedVersionId;
      }

      const response = await fetch('/api/playground/evaluate', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload)
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result?.error || `Evaluate failed (${response.status})`);
      }
      setEvaluation(result as EvaluationResult);
      setUiStatus('Evaluation completed.', 'ok');
    } catch (error: any) {
      setUiStatus(error?.message || 'Evaluation failed.', 'error');
    } finally {
      setRunningEval(false);
    }
  };

  const createDraftVersion = async () => {
    if (!selectedCandidate) {
      setUiStatus('Select a candidate first.', 'error');
      return;
    }
    if (!editor.versionLabel.trim()) {
      setUiStatus('Version label is required.', 'error');
      return;
    }

    setCreatingVersion(true);
    try {
      const response = await fetch('/api/playground/policies/versions', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          site: selectedCandidate.site,
          pageType: selectedCandidate.pageType,
          versionLabel: editor.versionLabel.trim(),
          promptStyle: editor.promptStyle.trim(),
          promptHints: toHints(editor.promptHintsText),
          summaryContract: editor.summaryContract.trim(),
          cropContract: editor.cropContract.trim(),
          skip: editor.skip,
          skipReason: editor.skip ? editor.skipReason.trim() || null : null,
          llmConfig: editorToLlmConfig(editor)
        })
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result?.error || `Create version failed (${response.status})`);
      }

      setUiStatus('Draft version created.', 'ok');
      await loadVersions(selectedCandidate.site, selectedCandidate.pageType);
      if (result?.version?._id) {
        setSelectedVersionId(result.version._id);
      }
    } catch (error: any) {
      setUiStatus(error?.message || 'Failed to create policy version.', 'error');
    } finally {
      setCreatingVersion(false);
    }
  };

  const promoteSelectedVersion = async () => {
    if (!selectedVersionId) {
      setUiStatus('Select a policy version to promote.', 'error');
      return;
    }

    setPromoting(true);
    try {
      const response = await fetch('/api/playground/promote', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({policyVersionId: selectedVersionId})
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result?.error || `Promote failed (${response.status})`);
      }
      setUiStatus('Policy version promoted to active.', 'ok');
      if (selectedCandidate) {
        await loadVersions(selectedCandidate.site, selectedCandidate.pageType);
      }
    } catch (error: any) {
      setUiStatus(error?.message || 'Failed to promote policy version.', 'error');
    } finally {
      setPromoting(false);
    }
  };

  const deleteSelectedCandidate = async () => {
    if (!selectedCandidate) {
      return;
    }
    setDeletingCandidate(true);
    try {
      const response = await fetch(`/api/playground/candidates/${selectedCandidate._id}`, {
        method: 'DELETE'
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result?.error || `Delete failed (${response.status})`);
      }
      setUiStatus(
        `Candidate deleted. Runs removed: ${result.deletedRunsCount || 0}, image deleted: ${result.deletedImage ? 'yes' : 'no'}.`,
        'ok'
      );
      setEvaluation(null);
      setConfirmDeleteOpen(false);
      await loadCandidates();
    } catch (error: any) {
      setUiStatus(error?.message || 'Failed to delete candidate.', 'error');
    } finally {
      setDeletingCandidate(false);
    }
  };

  const previewOverlayStyle = useMemo(() => {
    if (!evaluation?.cropCoords) {
      return {display: 'none'};
    }
    const {x1, y1, x2, y2} = evaluation.cropCoords;
    return {
      left: `${(x1 / 1000) * 100}%`,
      top: `${(y1 / 1000) * 100}%`,
      width: `${((x2 - x1) / 1000) * 100}%`,
      height: `${((y2 - y1) / 1000) * 100}%`
    };
  }, [evaluation]);

  return (
    <div className="playground-shell">
      <header className="playground-header">
        <div>
          <p className="playground-kicker">Prompt Playground</p>
          <h1>Control Lab for Live Capture Rules</h1>
          <p>Tune policy prompts and runtime config, evaluate on real screenshots, then promote to production.</p>
        </div>
        <a href="/ui" className="playground-link">Back to Scrapbook</a>
      </header>

      <section className="playground-grid">
        <article className="playground-card">
          <h2>Candidates</h2>
          <div className="playground-row">
            <label>
              Site
              <select value={siteFilter} onChange={(event) => setSiteFilter(event.target.value as PolicySite)}>
                <option value="">All</option>
                {SITE_OPTIONS.map((site) => (
                  <option key={site} value={site}>{site}</option>
                ))}
              </select>
            </label>
            <label>
              Domain
              <input
                value={domainFilter}
                onChange={(event) => setDomainFilter(event.target.value)}
                placeholder="e.g. reddit.com"
              />
            </label>
          </div>

          <button className="playground-button" onClick={loadCandidates} disabled={loadingCandidates}>
            {loadingCandidates ? 'Loading...' : 'Refresh Candidates'}
          </button>

          <label>
            Candidate
            <select
              value={selectedCandidateId}
              onChange={(event) => setSelectedCandidateId(event.target.value)}
              size={8}
            >
              {candidates.map((candidate) => (
                <option key={candidate._id} value={candidate._id}>
                  {candidateLabel(candidate)}
                </option>
              ))}
            </select>
          </label>

          <div className="playground-row compact">
            <button
              className="playground-button danger"
              onClick={() => setConfirmDeleteOpen(true)}
              disabled={!selectedCandidate}
            >
              Delete Candidate
            </button>
          </div>
        </article>

        <article className="playground-card">
          <h2>Policy Versions</h2>
          <button
            className="playground-button secondary"
            onClick={() => selectedCandidate && loadVersions(selectedCandidate.site, selectedCandidate.pageType)}
            disabled={!selectedCandidate || loadingVersions}
          >
            {loadingVersions ? 'Loading...' : 'Refresh Versions'}
          </button>

          <label>
            Version
            <select
              value={selectedVersionId}
              onChange={(event) => setSelectedVersionId(event.target.value)}
            >
              <option value="">Select version</option>
              {versions.map((version) => (
                <option key={version._id} value={version._id}>
                  [{version.status}] {version.versionLabel}
                </option>
              ))}
            </select>
          </label>

          <div className="playground-row compact">
            <button className="playground-button secondary" onClick={applySelectedVersionToEditor} disabled={!selectedVersion}>
              Load Into Editor
            </button>
            <button className="playground-button" onClick={promoteSelectedVersion} disabled={!selectedVersionId || promoting}>
              {promoting ? 'Promoting...' : 'Promote Selected'}
            </button>
          </div>

          {selectedVersion && (
            <p className="playground-meta">
              Created {new Date(selectedVersion.createdAt).toLocaleString()} by {selectedVersion.createdBy}
            </p>
          )}

          <div className="runtime-readout">
            <h3>Effective Runtime</h3>
            <p>
              model={effectiveRuntime.model || '(auto)'} · temp={effectiveRuntime.temperature.toFixed(2)} · top_p={effectiveRuntime.topP.toFixed(2)}
            </p>
            <p>
              max_tokens={effectiveRuntime.maxTokens} · seed={effectiveRuntime.seed ?? 'null'} · p={effectiveRuntime.presencePenalty.toFixed(2)} · f={effectiveRuntime.frequencyPenalty.toFixed(2)}
            </p>
          </div>
        </article>

        <article className="playground-card playground-card--wide">
          <h2>Prompt + Runtime Editor</h2>
          <div className="playground-row">
            <label>
              Version label
              <input
                value={editor.versionLabel}
                onChange={(event) => setEditor((prev) => ({...prev, versionLabel: event.target.value}))}
                placeholder="reddit-post-v2"
              />
            </label>
            <label>
              Skip
              <select
                value={editor.skip ? 'yes' : 'no'}
                onChange={(event) => setEditor((prev) => ({...prev, skip: event.target.value === 'yes'}))}
              >
                <option value="no">Capture</option>
                <option value="yes">Skip</option>
              </select>
            </label>
          </div>
          {editor.skip && (
            <label>
              Skip reason
              <input
                value={editor.skipReason}
                onChange={(event) => setEditor((prev) => ({...prev, skipReason: event.target.value}))}
                placeholder="reddit_listing_page"
              />
            </label>
          )}
          <label>
            Prompt style
            <textarea
              rows={2}
              value={editor.promptStyle}
              onChange={(event) => setEditor((prev) => ({...prev, promptStyle: event.target.value}))}
            />
          </label>
          <label>
            Prompt hints (one per line)
            <textarea
              rows={5}
              value={editor.promptHintsText}
              onChange={(event) => setEditor((prev) => ({...prev, promptHintsText: event.target.value}))}
            />
          </label>
          <label>
            Summary contract
            <textarea
              rows={3}
              value={editor.summaryContract}
              onChange={(event) => setEditor((prev) => ({...prev, summaryContract: event.target.value}))}
            />
          </label>
          <label>
            Crop contract
            <textarea
              rows={3}
              value={editor.cropContract}
              onChange={(event) => setEditor((prev) => ({...prev, cropContract: event.target.value}))}
            />
          </label>

          <section className="runtime-lab">
            <h3>LLM Runtime</h3>
            <div className="runtime-presets">
              {LLM_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="preset-chip"
                  onClick={() => applyPreset(preset)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div className="playground-row">
              <label>
                Model override
                <input
                  value={editor.llmModel}
                  onChange={(event) => setEditor((prev) => ({...prev, llmModel: event.target.value}))}
                  placeholder="leave empty for auto-discovery"
                />
              </label>
              <label>
                Max tokens
                <input
                  type="number"
                  min={1}
                  max={4096}
                  value={editor.llmMaxTokens}
                  onChange={(event) =>
                    setEditor((prev) => ({...prev, llmMaxTokens: Number(event.target.value) || DEFAULT_LLM_CONFIG.maxTokens}))
                  }
                />
              </label>
            </div>
            <div className="playground-row">
              <label>
                Temperature ({editor.llmTemperature.toFixed(2)})
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.01}
                  value={editor.llmTemperature}
                  onChange={(event) => setEditor((prev) => ({...prev, llmTemperature: Number(event.target.value)}))}
                />
              </label>
              <label>
                Top-p ({editor.llmTopP.toFixed(2)})
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={editor.llmTopP}
                  onChange={(event) => setEditor((prev) => ({...prev, llmTopP: Number(event.target.value)}))}
                />
              </label>
            </div>
            <div className="playground-row">
              <label>
                Seed (optional)
                <input
                  value={editor.llmSeed}
                  onChange={(event) => setEditor((prev) => ({...prev, llmSeed: event.target.value}))}
                  placeholder="e.g. 42"
                />
              </label>
              <label>
                Presence penalty
                <input
                  type="number"
                  min={-2}
                  max={2}
                  step={0.01}
                  value={editor.llmPresencePenalty}
                  onChange={(event) => setEditor((prev) => ({...prev, llmPresencePenalty: Number(event.target.value) || 0}))}
                />
              </label>
            </div>
            <div className="playground-row">
              <label>
                Frequency penalty
                <input
                  type="number"
                  min={-2}
                  max={2}
                  step={0.01}
                  value={editor.llmFrequencyPenalty}
                  onChange={(event) => setEditor((prev) => ({...prev, llmFrequencyPenalty: Number(event.target.value) || 0}))}
                />
              </label>
            </div>
          </section>

          <div className="playground-row compact">
            <label className="playground-inline-toggle">
              <input
                type="checkbox"
                checked={useInlineOverride}
                onChange={(event) => setUseInlineOverride(event.target.checked)}
              />
              Run with inline override
            </label>
            <button className="playground-button secondary" onClick={createDraftVersion} disabled={!selectedCandidate || creatingVersion}>
              {creatingVersion ? 'Saving...' : 'Save Draft Version'}
            </button>
            <button className="playground-button" onClick={runEvaluation} disabled={!selectedCandidate || runningEval}>
              {runningEval ? 'Evaluating...' : 'Evaluate'}
            </button>
          </div>
        </article>
      </section>

      <section className="playground-results">
        <article className="playground-card">
          <h2>Result Summary</h2>
          <p className="playground-summary">{evaluation?.summary || 'Run evaluation to preview summary output.'}</p>
          {evaluation?.cropCoords && (
            <p className="playground-meta">
              Crop: [{evaluation.cropCoords.x1}, {evaluation.cropCoords.y1}, {evaluation.cropCoords.x2}, {evaluation.cropCoords.y2}]
            </p>
          )}
        </article>

        <article className="playground-card">
          <h2>Crop Preview</h2>
          {selectedCandidate ? (
            <div className="playground-image-wrap">
              <img
                src={evaluation?.fullImageUrl || selectedCandidate.imageUrl}
                alt="Playground candidate"
              />
              <div className="playground-overlay" style={previewOverlayStyle} />
            </div>
          ) : (
            <p className="playground-meta">Select a candidate to preview.</p>
          )}

          {evaluation?.croppedImageDataUrl && (
            <div className="playground-crop-result">
              <p className="playground-meta">Cropped result</p>
              <img src={evaluation.croppedImageDataUrl} alt="Cropped result" />
            </div>
          )}
        </article>
      </section>

      {status && (
        <p className={`playground-status ${statusType}`}>{status}</p>
      )}

      {confirmDeleteOpen && selectedCandidate && (
        <div className="modal-backdrop" role="presentation">
          <div className="modal-card" role="dialog" aria-modal="true" aria-label="Delete candidate confirmation">
            <h3>Delete Candidate</h3>
            <p>
              This will permanently delete the candidate image, linked playground runs, and candidate metadata.
            </p>
            <p className="playground-meta">
              {candidateLabel(selectedCandidate)}
            </p>
            <div className="modal-actions">
              <button className="playground-button secondary" onClick={() => setConfirmDeleteOpen(false)} disabled={deletingCandidate}>
                Cancel
              </button>
              <button className="playground-button danger" onClick={deleteSelectedCandidate} disabled={deletingCandidate}>
                {deletingCandidate ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Playground;
