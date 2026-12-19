import { playlistSource } from '../engines/managementEngine';
import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Download,
  HeartHandshake,
  Image as ImageIcon,
  ListPlus,
  MessageSquareQuote,
  Sparkles,
} from 'lucide-react';
import { useSoundcheck } from '../store/SoundcheckContext';
import {
  exportSvgTo2xPngBlob,
  getAspectDimensions,
  renderShareSvg,
  type ShareAspectId,
  type ShareTemplateId,
  type ShareThemeId,
} from '../engines/shareRenderer';
import { computeTasteCompatibility, decodeTasteCode, encodeTasteCode } from '../utils/tasteCode';
import { downloadBlob, downloadTextFile, formatMinutesHuman } from '../utils/format';

export const SharePage: React.FC = () => {
  const { uxMode, dataMode, liveAnalyticsScope, navigate, dateRange, contentFilter, analytics, persona, profile, library, requestMutation, pushToast } = useSoundcheck();

  // Audio Persona & Receipts state
  const sourceTracks = playlistSource(library);
  const [showReceipts, setShowReceipts] = useState(true);
  const [showCritique, setShowCritique] = useState(false);

  // Artifact Studio state
  const [template, setTemplate] = useState<ShareTemplateId>('receipt');
  const [shareTheme, setShareTheme] = useState<ShareThemeId>('paper');
  const [aspect, setAspect] = useState<ShareAspectId>('4:5');
  const [gridSize, setGridSize] = useState<3 | 4 | 5>(3);
  const [exportingPng, setExportingPng] = useState(false);
  const [copyingImage, setCopyingImage] = useState(false);
  const [copiedImage, setCopiedImage] = useState(false);

  // 6-Slide Mini-Wrapped Story Deck state
  const [slideIdx, setSlideIdx] = useState(0);
  const [slideDir, setSlideDir] = useState<'next' | 'prev'>('next');

  // Zero-server Taste Code Compatibility state
  const myTasteCode = useMemo(() => encodeTasteCode(persona.tasteCodePayload), [persona]);
  const [friendCodeInput, setFriendCodeInput] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

  const svgMarkup = useMemo(
    () =>
      renderShareSvg(analytics, persona, {
        template,
        theme: shareTheme,
        aspect,
        gridSize,
        displayName: profile.displayName.replace(/\s*\(Demo Tape\)/, ''),
      }),
    [analytics, persona, template, shareTheme, aspect, gridSize, profile.displayName],
  );

  const decodedFriend = useMemo(() => decodeTasteCode(friendCodeInput), [friendCodeInput]);
  const compatibility = useMemo(() => {
    if (!decodedFriend) return null;
    return computeTasteCompatibility(persona.tasteCodePayload, decodedFriend);
  }, [persona.tasteCodePayload, decodedFriend]);

  const storySlides = useMemo(
    () => [
      {
        kicker: 'Slide 01 / 06 · Tape Volume',
        headline: analytics.liveEstimate ? `About ${formatMinutesHuman(analytics.totalMinutes)} in the current sample.` : `${formatMinutesHuman(analytics.totalMinutes)} logged across ${analytics.totalStreams.toLocaleString()} plays.`,
        detail: analytics.liveEstimate ? 'Estimated from recent track lengths and episode progress.' : `Music claimed ${analytics.musicSharePct}% of your deck while Podcasts held ${analytics.podcastSharePct}%. Longest unbroken streak: ${analytics.streaks.longestDays} days.`,
      },
      {
        kicker: 'Slide 02 / 06 · Anchor Artist',
        headline: analytics.topArtists[0]?.name ?? 'No artist ranking available',
        detail: analytics.liveEstimate && analytics.topArtists.length ? 'From your Spotify rankings.' : analytics.topArtists[0] ? `${formatMinutesHuman(analytics.topArtists[0].minutes)} across ${analytics.topArtists[0].streams} plays.` : 'Try a wider date range or include music in Analytics.',
      },
      {
        kicker: 'Slide 03 / 06 · Podcast Companion',
        headline: analytics.topShows[0]?.name ?? 'No podcast plays in this selection',
        detail: analytics.liveEstimate ? 'Estimated from available episode progress.' : analytics.topShows[0] ? `${formatMinutesHuman(analytics.podcastMinutes)} across ${analytics.uniqueShows} shows.` : 'Include podcasts in Analytics or import your listening history.',
      },
      {
        kicker: 'Slide 04 / 06 · Diurnal Clock',
        headline: analytics.chronotype.label,
        detail: analytics.chronotype.summary,
      },
      {
        kicker: 'Slide 05 / 06 · Crate Depth & Era',
        headline: `${analytics.obscurityIndex}% beyond your top five artists`,
        detail: `Estimated sound profile · Warmth ${analytics.sonicRadar.warmth}, Depth ${analytics.sonicRadar.depth}, Eclecticism ${analytics.sonicRadar.eclecticism}.`,
      },
      {
        kicker: 'Slide 06 / 06 · Your Audio Persona',
        headline: persona.archetype,
        detail: persona.tagline,
      },
    ],
    [analytics, persona],
  );

  const handleDownloadSvg = () => {
    downloadTextFile(`soundcheck-${template}-${shareTheme}.svg`, svgMarkup, 'image/svg+xml;charset=utf-8');
    pushToast('Downloaded crisp vector SVG.');
  };

  const handleDownload2xPng = async () => {
    setExportingPng(true);
    try {
      const { width, height } = getAspectDimensions(aspect);
      const blob = await exportSvgTo2xPngBlob(svgMarkup, width, height);
      downloadBlob(`soundcheck-${template}-${shareTheme}-2x.png`, blob);
      pushToast('Saved the high-resolution PNG.');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'PNG export failed.');
    } finally {
      setExportingPng(false);
    }
  };

  const handleCopyImageToClipboard = async () => {
    setCopyingImage(true);
    try {
      const { width, height } = getAspectDimensions(aspect);
      const blob = await exportSvgTo2xPngBlob(svgMarkup, width, height);
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        setCopiedImage(true);
        setTimeout(() => setCopiedImage(false), 2200);
        pushToast('Copied 2x PNG artifact to clipboard.');
      } else {
        downloadBlob(`soundcheck-${template}-${shareTheme}-2x.png`, blob);
        pushToast('Clipboard image API unavailable here — downloaded 2x PNG instead.');
      }
    } catch {
      pushToast('Clipboard blocked by browser — use Export 2x PNG instead.');
    } finally {
      setCopyingImage(false);
    }
  };

  const goPrevSlide = () => {
    setSlideDir('prev');
    setSlideIdx((i) => (i === 0 ? storySlides.length - 1 : i - 1));
  };

  const goNextSlide = () => {
    setSlideDir('next');
    setSlideIdx((i) => (i + 1) % storySlides.length);
  };

  const handleCopyTasteCode = async () => {
    try {
      await navigator.clipboard.writeText(myTasteCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
      pushToast('Taste Code copied — zero server needed.');
    } catch {
      pushToast('Select and copy your Taste Code from the field.');
    }
  };

  const blendCandidates = useMemo(
    () => sourceTracks.filter(t => t.isAvailable && !t.isLocal),
    [sourceTracks],
  );

  const handleBuildBlendPlaylist = () => {
    if (!decodedFriend || !compatibility || blendCandidates.length === 0) return;
    const sharedSet = new Set(compatibility.sharedArtists.map((a) => a.toLowerCase()));
    const genreSet = new Set(compatibility.sharedGenres.map((g) => g.toLowerCase()));
    const directMatches = blendCandidates
      .filter(
        (t) =>
          t.artistNames.some((a) => sharedSet.has(a.toLowerCase())) ||
          t.genres.some((g) => genreSet.has(g.toLowerCase())),
      )
      .slice(0, 20);
    const usedFallback = directMatches.length === 0;
    const matchedTracks = usedFallback ? blendCandidates.slice(0, 12) : directMatches;

    const blendName = `Soundcheck Blend: ${persona.tasteCodePayload.name} × ${decodedFriend.name}`;
    requestMutation(
      {
        title: `Create Blend Playlist (${compatibility.overallScore}% Match)`,
        summary: usedFallback
          ? `No direct artist/genre overlap — starting ${blendName} with ${matchedTracks.length} signature cuts from your library.`
          : `Curate ${matchedTracks.length} shared-taste tracks for ${blendName}.`,
        targetName: blendName,
        warnings: usedFallback
          ? ['No shared artist or genre matched. The preview uses tracks from your library instead.']
          : [],
        actionType: 'create_blend',
        diffs: matchedTracks.map((t) => ({
          op: 'add',
          label: `${t.name} — ${t.artistNames[0]}`,
          detail: `${t.genres.join(', ') || 'Liked track'}`,
          uri: t.uri,
        })),
      },
      async (backend) => {
        const pl = await backend.createPlaylist({
          name: blendName,
          description: `${compatibility.overallScore}% Taste Compatibility Blend generated in Soundcheck.`,
        });
        await backend.addPlaylistItems(pl.id, matchedTracks.map((t) => t.uri));
      },
    );
  };

  const currentSlide = storySlides[slideIdx]!;
  if (!analytics.totalStreams) {
    return (
      <section className="card stack-md" data-testid="share-empty">
        <h1 className="page-title">Share Studio</h1>
        <p>{analytics.liveEstimate ? 'No recent music or episode progress in this selection. Check your filters or refresh Spotify on Home.'
          : 'No plays in this selection. Choose another period in Analytics or import listening history to create a card.'}</p>
        <div className="row-wrap">
          <button className="btn btn-primary" onClick={() => navigate('/analytics')}>Change filters</button>
          {analytics.liveEstimate ? <button className="btn" onClick={() => navigate('/')}>Back to Home</button>
            : <button className="btn" onClick={() => navigate('/data')}>Import history</button>}
        </div>
      </section>
    );
  }

  return (
    <div className="stack-lg">
      <header className="page-header">
        <div>
          <h1 className="page-title">Share Studio</h1>
          {uxMode === 'guided' ? (
            <p className="page-subtitle" data-testid="guided-hint">Choose a design and download your card, or compare favorite artists and shows with a friend.</p>
          ) : (
            <div className="power-tools" data-testid="power-tools">
              <strong>Power</strong>
              <button type="button" className="btn btn-sm" onClick={() => { void handleDownload2xPng() }}>{'Download PNG'}</button>
              <button type="button" className="btn btn-sm" onClick={() => { handleDownloadSvg() }}>{'Save SVG'}</button>
              <button type="button" className="btn btn-sm" onClick={() => { document.getElementById('story')?.focus() }}>{'Story deck'}</button>
            </div>
          )}
        </div>
      </header>

      <button className="range-link" style={{ alignSelf: 'flex-start' }} onClick={() => navigate('/analytics')}>
        {dataMode === 'live' && liveAnalyticsScope === 'live_api' ? 'Spotify estimates' : dataMode === 'sample' ? 'Practice library' : 'Imported plays'} · {analytics.liveEstimate ? 'Recent sample' : ({ '30d': '30 days', '6m': '6 months', '1y': '1 year', all: 'All time' })[dateRange]} · {contentFilter === 'all' ? 'Music and podcasts' : contentFilter}
        <ArrowRight size={15} />
      </button>
      {/* Audio Persona & Stats */}
      <section className="card stack-md" aria-labelledby="persona-heading">
        <div className="row-between" style={{ flexWrap: 'wrap' }}>
          <div>
            <h2 id="persona-heading" className="page-title" style={{ fontSize: '1.65rem' }}>
              {persona.archetype}
            </h2>
            <p className="page-subtitle" style={{ marginTop: 4 }}>{persona.tagline}</p>
          </div>
          <div className="row-wrap">
            <button
              type="button"
              className={`btn btn-sm ${showReceipts ? 'btn-ink' : ''}`}
              aria-pressed={showReceipts}
              onClick={() => setShowReceipts((v) => !v)}
              data-testid="toggle-receipts-btn"
            >
              {showReceipts ? 'Hide stats' : 'Show stats'}
            </button>
            <button
              type="button"
              className={`btn btn-sm ${showCritique ? 'btn-primary' : ''}`}
              aria-pressed={showCritique}
              onClick={() => setShowCritique((v) => !v)}
              data-testid="toggle-critique-btn"
            >
              <MessageSquareQuote size={14} />
              Read liner notes
            </button>
          </div>
        </div>

        <div className="row-wrap">
          {persona.dnaTraits.map((trait) => (
            <span key={trait} className="badge badge-brass">{trait}</span>
          ))}
        </div>

        {showCritique && (
          <div className="callout callout-warn" data-testid="friendly-critique-box">
            <Sparkles size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <p className="text-sm">{persona.friendlyCritique}</p>
          </div>
        )}

        {showReceipts && (
          <div className="grid-3" data-testid="receipts-grid">
            {persona.receipts.map((r) => (
              <div key={r.label} className="card card-compact stack-sm" style={{ background: 'var(--bg-canvas)' }}>
                <span className="section-label">{r.label}</span>
                <strong style={{ fontSize: '1.05rem' }}>{r.value}</strong>
                <span className="text-xs muted">{r.note}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Design your card (5 Templates x 4 Themes x 3 Aspect Ratios) */}
      <section className="grid-sidebar" aria-labelledby="artifact-studio-heading">
        <div className="card stack-md">
          <div>
            <div className="section-label">Print Press · 2x PNG &amp; SVG</div>
            <h2 id="artifact-studio-heading" className="card-title" style={{ marginTop: 4 }}>
              Design your card
            </h2>
          </div>

          <div className="field">
            <span className="field-label">1. Template (5)</span>
            <div className="stack-sm">
              {(
                [
                  ['receipt', 'Thermal Receipt'],
                  ['iceberg', '6-Tier Iceberg'],
                  ['vinyl', 'Vinyl Liner Notes'],
                  ['grid', 'Cover Grid (3×3 / 4×4 / 5×5)'],
                  ['festival', 'Festival Poster'],
                ] as [ShareTemplateId, string][]
              ).map(([id, lbl]) => (
                <button
                  key={id}
                  type="button"
                  className={`btn btn-sm ${template === id ? 'btn-primary' : ''}`}
                  aria-pressed={template === id}
                  style={{ justifyContent: 'flex-start' }}
                  onClick={() => setTemplate(id)}
                  data-testid={`share-tpl-${id}`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          {template === 'grid' && (
            <div className="field">
              <span className="field-label">Grid Density</span>
              <div className="tabs">
                {([3, 4, 5] as const).map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={`tab-btn ${gridSize === n ? 'active' : ''}`}
                    onClick={() => setGridSize(n)}
                  >
                    {n}×{n}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="field">
            <span className="field-label">2. Paper / Press Theme (4)</span>
            <div className="row-wrap">
              {(
                [
                  ['paper', 'Liner Paper'],
                  ['tape', 'Studio Tape'],
                  ['thermal', 'Thermal'],
                  ['cobalt', 'Cobalt Press'],
                ] as [ShareThemeId, string][]
              ).map(([id, lbl]) => (
                <button
                  key={id}
                  type="button"
                  className={`btn btn-sm ${shareTheme === id ? 'btn-ink' : ''}`}
                  aria-pressed={shareTheme === id}
                  onClick={() => setShareTheme(id)}
                  data-testid={`share-theme-${id}`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <span className="field-label">3. Aspect Ratio (3)</span>
            <div className="tabs">
              {(['4:5', '9:16', '1:1'] as ShareAspectId[]).map((ar) => (
                <button
                  key={ar}
                  type="button"
                  className={`tab-btn ${aspect === ar ? 'active' : ''}`}
                  onClick={() => setAspect(ar)}
                >
                  {ar}
                </button>
              ))}
            </div>
          </div>

          <div className="stack-sm">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void handleDownload2xPng()}
              disabled={exportingPng}
              data-testid="export-png-btn"
            >
              <Download size={15} />
              {exportingPng ? 'Rendering 2x PNG…' : 'Export 2x PNG'}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => void handleCopyImageToClipboard()}
              disabled={copyingImage}
              data-testid="copy-image-btn"
            >
              {copiedImage ? <Check size={15} /> : <ImageIcon size={15} />}
              {copyingImage ? 'Copying PNG…' : copiedImage ? 'Copied Image!' : 'Copy Image to Clipboard'}
            </button>
            <button type="button" className="btn" onClick={handleDownloadSvg} data-testid="export-svg-btn">
              <Download size={15} />
              Download Crisp SVG
            </button>
          </div>
        </div>

        <div className="share-stage">
          <div
            className="share-svg-wrap"
            data-testid="share-preview-svg"
            dangerouslySetInnerHTML={{ __html: svgMarkup }}
          />
        </div>
      </section>

      {/* 6-Slide Interactive Mini-Wrapped Story Deck + Zero-Server Taste Code Compatibility */}
      <section className="grid-2">
        <div className="card stack-md">
          <div className="row-between">
            <div>
              <div className="section-label">Interactive Deck · ← / → Keys Supported</div>
              <h2 className="card-title">6-Slide Mini-Wrapped Story</h2>
            </div>
            <span className="font-mono text-xs muted">
              {slideIdx + 1} / {storySlides.length}
            </span>
          </div>

          <div
            id="story" className="story-card"
            data-testid="story-deck-card"
            tabIndex={0}
            role="region"
            aria-label="6-Slide Mini-Wrapped Story Deck. Use Left and Right arrow keys to change slides."
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') {
                e.preventDefault();
                goNextSlide();
              } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                goPrevSlide();
              }
            }}
          >
            <div className="story-dots">
              {storySlides.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  className={`story-dot ${i === slideIdx ? 'active' : ''}`}
                  onClick={() => {
                    setSlideDir(i >= slideIdx ? 'next' : 'prev');
                    setSlideIdx(i);
                  }}
                  aria-label={`Go to slide ${i + 1}`}
                />
              ))}
            </div>

            <div key={slideIdx} className={`stack-sm story-slide-body dir-${slideDir}`}>
              <span className="section-label" style={{ color: 'var(--accent-music)' }}>
                {currentSlide.kicker}
              </span>
              <h3 className="page-title" style={{ fontSize: '2.1rem' }}>
                {currentSlide.headline}
              </h3>
              <p className="text-sm muted">{currentSlide.detail}</p>
            </div>

            <div className="row-between">
              <button
                type="button"
                className="btn btn-sm"
                onClick={goPrevSlide}
                data-testid="story-prev-btn"
              >
                <ArrowLeft size={14} />
                Prev
              </button>
              <span className="font-mono text-xs muted">← / → keys</span>
              <button
                type="button"
                className="btn btn-sm btn-ink"
                onClick={goNextSlide}
                data-testid="story-next-btn"
              >
                Next Slide
                <ArrowRight size={14} />
              </button>
            </div>
          </div>
        </div>

        <div className="card stack-md">
          <div>
            <div className="section-label">Taste comparison</div>
            <h2 className="card-title">Compare your taste with a friend</h2>
          </div>

          <div className="field">
            <span className="field-label">Your Taste Code includes your display name, top artists, shows and genres. Share it with a friend to compare.</span>
            <div className="row">
              <input
                type="text"
                readOnly
                value={myTasteCode}
                className="input font-mono text-xs"
                aria-label="Your Soundcheck Taste Code"
                data-testid="my-taste-code"
              />
              <button type="button" className="btn btn-sm" onClick={() => void handleCopyTasteCode()}>
                {copiedCode ? <Check size={14} /> : <Copy size={14} />}
                {copiedCode ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="friend-taste-code">
              Compare with Friend’s Taste Code
            </label>
            <input
              id="friend-taste-code" spellCheck={false} autoComplete="off"
              type="text"
              className="input font-mono text-xs"
              value={friendCodeInput}
              onChange={(e) => setFriendCodeInput(e.target.value)}
              placeholder="Paste SC1-… Taste Code"
            />
          </div>

          {compatibility && decodedFriend ? (
            <div className="card card-compact stack-sm" style={{ background: 'var(--bg-canvas)' }} data-testid="compatibility-result">
              <div className="row-between">
                <div className="row">
                  <HeartHandshake size={18} style={{ color: 'var(--accent-music)' }} />
                  <strong>{decodedFriend.name}</strong>
                </div>
                <span className="badge badge-ok" style={{ fontSize: '0.85rem' }}>
                  {compatibility.overallScore}% Match
                </span>
              </div>
              <p className="text-xs muted">{compatibility.verdict}</p>
              <div className="row-wrap">
                <span className="badge">Sonic Alignment {compatibility.sonicAlignment}%</span>
                {compatibility.sharedArtists.slice(0, 4).map((a) => (
                  <span key={a} className="badge badge-music">{a}</span>
                ))}
                {compatibility.sharedShows.slice(0, 2).map((s) => (
                  <span key={s} className="badge badge-podcast">{s}</span>
                ))}
              </div>
              <div>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={blendCandidates.length === 0}
                  onClick={handleBuildBlendPlaylist}
                  data-testid="create-blend-btn"
                >
                  <ListPlus size={14} />
                  1-Click Build Blend Playlist
                </button>
              </div>
            </div>
          ) : friendCodeInput && (
            <div className="callout callout-warn row-between row-wrap">
              <span className="text-xs">Invalid Taste Code format. Must start with <code>SC1-</code>.</span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setFriendCodeInput('')}
                data-testid="reset-friend-code-btn"
              >
                Clear code
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
