import { useState } from 'react';
import { ArrowDownToLine, Music2, X } from 'lucide-react';
import type { DiscoveredTrack, InspectLinkResponse } from '../types/audio';

interface TrackPickerDrawerProps {
  inspection: InspectLinkResponse;
  formatLabel: string;
  onQueueSelected: (tracks: DiscoveredTrack[], parent: InspectLinkResponse) => void;
  onClose: () => void;
}

export function TrackPickerDrawer({
  inspection,
  formatLabel,
  onQueueSelected,
  onClose,
}: TrackPickerDrawerProps) {
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(inspection.candidates.slice(0, 5).map((c) => c.url)),
  );
  const [artError, setArtError] = useState(false);

  const toggle = (url: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(url)) next.delete(url);
      else next.add(url);
      return next;
    });
  };

  const selectAll = () => setSelected(new Set(inspection.candidates.map((c) => c.url)));
  const clearAll = () => setSelected(new Set());

  const handleConfirm = () => {
    const chosen = inspection.candidates.filter((c) => selected.has(c.url));
    if (chosen.length === 0) return;
    onQueueSelected(chosen, inspection);
  };

  return (
    <div
      className="mt-4 rounded-lg border border-[#DDE1E6] bg-[#FAFBFB] p-4"
      role="region"
      aria-label={`Select tracks from ${inspection.title}`}
    >
      <div className="flex items-start justify-between gap-3 border-b border-[#DDE1E6] pb-3">
        <div className="flex items-start gap-3 min-w-0">
          {inspection.artworkUrl && !artError ? (
            <img
              src={inspection.artworkUrl}
              alt=""
              referrerPolicy="no-referrer"
              onError={() => setArtError(true)}
              className="h-11 w-11 shrink-0 rounded object-cover border border-[#DDE1E6]"
            />
          ) : (
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded border border-[#DDE1E6] bg-white text-[#5A6472]">
              <Music2 className="h-4 w-4" aria-hidden="true" />
            </div>
          )}

          <div className="min-w-0">
            <h3 className="truncate text-[14px] font-semibold text-[#14171C]">{inspection.title}</h3>
            <p className="text-[12px] text-[#5A6472]">
              {[inspection.artist, inspection.platform, `${inspection.candidates.length} tracks found`]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close track selector"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-[#5A6472] hover:bg-[#EAECEF] hover:text-[#14171C] cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-2.5 flex items-center justify-between text-[12px]">
        <span className="text-[#5A6472] tabular-nums">
          {selected.size} of {inspection.candidates.length} selected
        </span>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={selectAll}
            className="font-medium text-[#14171C] hover:text-[#C73A12] cursor-pointer"
          >
            Select all
          </button>
          <button
            type="button"
            onClick={clearAll}
            className="font-medium text-[#5A6472] hover:text-[#14171C] cursor-pointer"
          >
            Clear
          </button>
        </div>
      </div>

      <ul className="mt-2 max-h-[260px] divide-y divide-[#E7EAEE] overflow-y-auto rounded-md border border-[#DDE1E6] bg-white">
        {inspection.candidates.map((track) => {
          const isChecked = selected.has(track.url);
          return (
            <li key={track.url}>
              <label className="flex items-start gap-3 px-3 py-2.5 cursor-pointer hover:bg-[#FAFBFB]">
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={() => toggle(track.url)}
                  className="mt-0.5 h-4 w-4 accent-[#C73A12] cursor-pointer shrink-0"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-[#14171C]">
                    {track.title || track.url}
                  </span>
                  <span className="block truncate font-mono text-[11px] text-[#5A6472] tabular-nums">
                    {[track.artist, track.durationLabel, track.sourceNote].filter(Boolean).join(' · ')}
                  </span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>

      <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          className="h-9 rounded-md border border-[#C7CDD6] bg-white px-3.5 text-[12px] font-medium text-[#14171C] hover:bg-[#F5F6F7] cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={selected.size === 0}
          onClick={handleConfirm}
          className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#C73A12] px-4 text-[12px] font-medium text-white hover:bg-[#A82F0D] disabled:opacity-50 cursor-pointer"
        >
          <ArrowDownToLine className="h-3.5 w-3.5" aria-hidden="true" />
          <span>
            Queue Selected ({selected.size}) as {formatLabel}
          </span>
        </button>
      </div>
    </div>
  );
}
