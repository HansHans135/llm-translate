
"use client";

import { useState, useRef, useEffect } from "react";
import { ArrowLeftRight, ArrowRight, Languages, Loader2 } from "lucide-react";
import styles from "./page.module.css";

interface Segment {
  source: string;
  target: string;
}

interface TextRange {
  start: number;
  end: number;
  index: number;
  text: string;
}

export default function Home() {
  const [inputText, setInputText] = useState("");
  const [targetLang, setTargetLang] = useState("Traditional Chinese");
  const [segments, setSegments] = useState<Segment[]>([]);
  const [ranges, setRanges] = useState<TextRange[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const highlightLayerRef = useRef<HTMLDivElement>(null);

  // Recalculate ranges when segments update
  useEffect(() => {
    // Only calculate if input hasn't drastically changed (simple length check or strict match)
    if (segments.length > 0 && inputText) {
      const newRanges: TextRange[] = [];
      let searchPos = 0;

      segments.forEach((seg, idx) => {
        // Find strict match from last position
        const foundIdx = inputText.indexOf(seg.source, searchPos);
        if (foundIdx !== -1) {
          newRanges.push({
            start: foundIdx,
            end: foundIdx + seg.source.length,
            index: idx,
            text: seg.source
          });
          searchPos = foundIdx + seg.source.length;
        }
      });
      setRanges(newRanges);
    } else if (segments.length === 0) {
      setRanges([]);
    }
  }, [segments, inputText]);

  const handleTranslate = async () => {
    if (!inputText.trim()) return;

    setLoading(true);
    setError(null);
    setSegments([]); // Clear previous
    setRanges([]);   // Clear previous

    try {
      const response = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: inputText, targetLanguage: targetLang }),
      });

      if (!response.ok) {
        // Try to read error as json
        let errMessage = "Failed to translate";
        try {
          const data = await response.json();
          if (data.error) errMessage = data.error;
        } catch (e) { }
        throw new Error(errMessage);
      }

      if (!response.body) throw new Error("No response body");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      // We use a local variable to accumulate because react state updates are async
      // but we want to render progressively.
      const accumulatedSegments: Segment[] = [];

      while (true) {
        const { done, value } = await reader.read();

        // Before processing, append new chunk to buffer
        if (value) {
          buffer += decoder.decode(value, { stream: true });
        }

        // Process buffer lines
        const lines = buffer.split("\n");
        // Keep the last line if it's incomplete (doesn't likely end with newline/valid char)
        // Actually for NDJSON, valid lines end with \n. But split gives us potentially empty last token if string ends with \n.
        // If string is '...}', split gives ['...}', '']
        // If string is '...} \n {', split gives ['...}', ' {']

        // We'll pop the last element as the "incomplete" buffer unless the buffer ended perfectly with \n
        // But we can simpler just try to parse every line. If it fails, keep it in buffer.

        buffer = ""; // clear buffer to rebuild it from leftovers

        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          if (!line.trim()) continue; // skip empty lines

          try {
            const seg = JSON.parse(line);
            if (seg.source && seg.target) {
              accumulatedSegments.push(seg);
            }
          } catch (e) {
            // If this is the last chunk, it might be incomplete JSON. Save back to buffer.
            // If it's a middle chunk, it might be just garbage or split across chunks.
            // Since we rely on standard NDJSON, usually lines are complete. 
            // However, TCP packets can split anywhere.
            if (i === lines.length - 1 && !done) {
              buffer = line;
            } else {
              console.warn("Skipping invalid JSON line:", line);
            }
          }
        }

        // Update state with new batch
        setSegments([...accumulatedSegments]);

        if (done) break;
      }

    } catch (err: any) {
      console.error(err);
      setError(err.message || "An error occurred");
    } finally {
      setLoading(false);
    }
  };

  const handleScroll = () => {
    if (textareaRef.current && highlightLayerRef.current) {
      highlightLayerRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  };

  const renderOverlay = () => {
    // We must render exactly what inputText is, but wrapped in spans
    if (!inputText) return null;

    const nodes = [];
    let currentPos = 0;

    // Sort ranges just in case, though they should be sequential
    const sortedRanges = [...ranges].sort((a, b) => a.start - b.start);

    sortedRanges.forEach((range, i) => {
      // Add plain text before range
      if (range.start > currentPos) {
        nodes.push(
          <span key={`text-pre-${i}`}>{inputText.substring(currentPos, range.start)}</span>
        );
      }

      // Add highlighted segment
      const isHovered = hoveredIdx === range.index;
      nodes.push(
        <span
          key={`seg-${range.index}`}
          style={{
            backgroundColor: isHovered ? 'rgba(59, 130, 246, 0.2)' : 'transparent',
            transition: 'background-color 0.1s ease',
            borderRadius: '2px',
          }}
        >
          {inputText.substring(range.start, range.end)}
        </span>
      );
      currentPos = range.end;
    });

    // Add remaining text
    if (currentPos < inputText.length) {
      nodes.push(<span key="text-end">{inputText.substring(currentPos)}</span>);
    }

    // A trick to ensure trailing newline renders in the overlay div:
    if (inputText.endsWith('\n')) {
      nodes.push(<span key="force-break">{'\n'}</span>);
    }

    return (
      <div
        className={styles.highlightLayer}
        ref={highlightLayerRef}
        aria-hidden="true"
      >
        {nodes}
      </div>
    );
  };

  const languages = [
    "Traditional Chinese", "English", "Japanese", "Korean", "Spanish", "French", "German", "Vietnamese", "Thai"
  ];

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <div className={styles.title}>
          <Languages className={styles.icon} size={24} />
          <span>Translate</span>
        </div>

        <div className={styles.controls}>
          <div className={styles.selectWrapper}>
            <select
              value={targetLang}
              onChange={(e) => setTargetLang(e.target.value)}
              className={styles.select}
            >
              {languages.map((lang) => (
                <option key={lang} value={lang}>{lang}</option>
              ))}
            </select>
          </div>
          <button
            onClick={handleTranslate}
            disabled={loading || !inputText.trim()}
            className={styles.primaryButton}
          >
            {loading ? <Loader2 className="animate-spin" size={18} /> :
              <div className="flex items-center gap-2">
                <span>Translate</span>
                <ArrowRight size={16} />
              </div>
            }
          </button>
        </div>
      </header>

      <main className={styles.mainGrid}>
        {/* Source Panel */}
        <div className={styles.panel}>
          <div className={styles.panelHeader}>
            <span className={styles.panelLabel}>Source</span>
            <span className={styles.charCount}>{inputText.length} chars</span>
          </div>

          <div className={styles.textareaWrapper}>
            {/* Overlay renderer */}
            {renderOverlay()}

            <textarea
              ref={textareaRef}
              value={inputText}
              onChange={(e) => {
                setInputText(e.target.value);
                // Only clear segments if not currently loading/translating?
                // Actually if user changes text, translation is stale.
                if (!loading) {
                  setSegments([]);
                  setRanges([]);
                }
              }}
              onScroll={handleScroll}
              placeholder="Type or paste text..."
              className={styles.textarea}
              spellCheck={false}
            />
          </div>
        </div>

        {/* Target Panel */}
        <div className={styles.panel}>
          <div className={styles.panelHeader}>
            <span className={styles.panelLabel}>Translation ({targetLang})</span>
          </div>

          <div className={`${styles.outputArea} group`}>
            {error ? (
              <div className={styles.errorState}><p>{error}</p></div>
            ) : (segments.length > 0 || loading) ? (
              <div style={{ whiteSpace: 'pre-wrap' }}>
                {segments.map((seg, idx) => (
                  <span
                    key={idx}
                    className={styles.segment}
                    style={{
                      backgroundColor: hoveredIdx === idx ? 'var(--highlight-bg)' : 'transparent',
                      color: hoveredIdx === idx ? 'var(--highlight-text)' : 'inherit',
                      display: 'inline' // default
                    }}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                  >
                    {seg.target}
                  </span>
                ))}
                {loading && (
                  <span className="inline-block ml-1 align-bottom animate-pulse w-2 h-5 bg-blue-500/50 rounded-sm" />
                )}
              </div>
            ) : (
              <div className={styles.emptyState}><p>Translation will appear here</p></div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
